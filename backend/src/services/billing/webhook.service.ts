import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { applySubscriptionCharge, billingAudit, graceFrom, settleOrderPayment } from './billing.service.js';
import { webhookProvider } from './provider/index.js';
import { parseRazorpayWebhook } from './provider/razorpay.provider.js';
import type { PaymentProvider, ProviderRefund, ProviderWebhookEvent } from './provider/types.js';

type Outcome = 'PROCESSED' | 'IGNORED';
const MAX_ATTEMPTS = 6;

/**
 * Entry point for provider webhooks. The signature is checked over the exact raw body before anything is parsed.
 * Each event id is stored once; a redelivery of a processed event is acknowledged without being applied again.
 */
export async function receiveWebhook(rawBody: Buffer, signature: string | undefined, eventIdHeader: string | undefined, meta: { contentType?: string; contentEncoding?: string; log?: Pick<typeof logger, 'warn'> } = {}) {
  const provider = webhookProvider();
  if (!provider) throw new AppError('BILLING_DISABLED', 'Payments are not configured'); // 503: the provider retries later
  if (!Buffer.isBuffer(rawBody) || !provider.verifyWebhookSignature(rawBody, signature)) {
    // Why it failed, without the secret, the full signature or the payload. ageSeconds tells a retry of an event sent
    // before a secret change (Razorpay signs it with the old secret) from a new event; bodySha256 can be compared with
    // the payload shown in the Razorpay Dashboard to tell a changed body from a different secret.
    const diagnosis = provider.diagnoseWebhookSignature?.(rawBody, signature);
    (meta.log ?? logger).warn({ eventId: eventIdHeader, contentType: meta.contentType, contentEncoding: meta.contentEncoding, ...diagnosis }, 'Rejected webhook with an invalid signature');
    throw new AppError('PAYMENT_VERIFICATION_FAILED', 'Invalid signature');
  }
  let ev: ProviderWebhookEvent;
  try {
    ev = provider.parseWebhook(rawBody, eventIdHeader);
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Unrecognised webhook body');
  }

  const where = { provider_eventId: { provider: provider.name, eventId: ev.id } };
  let row;
  try {
    row = await prisma.webhookEvent.upsert({ where, create: { provider: provider.name, eventId: ev.id, eventType: ev.type, payload: ev.redacted as Prisma.InputJsonValue }, update: {} });
  } catch (err) {
    // Two deliveries of the same event stored it at the same moment (the upsert is a read then an insert).
    if ((err as { code?: string }).code !== 'P2002') throw err;
    row = await prisma.webhookEvent.findUniqueOrThrow({ where });
  }
  if (row.status === 'PROCESSED' || row.status === 'IGNORED') return { duplicate: true, status: row.status };
  try {
    return await processStoredEvent(row.id, ev, provider);
  } catch (err) {
    // A genuine event we refuse to apply (amount or currency mismatch, unknown order, …) will never succeed on a
    // redelivery. It is stored as FAILED with the reason (Admin → Webhooks) and acknowledged, so Razorpay does not keep
    // retrying it and eventually disable the webhook. Nothing was granted. Server errors still answer 5xx and are retried.
    if (err instanceof AppError && err.status < 500) return { duplicate: false, status: 'FAILED' as const, error: err.code };
    throw err;
  }
}

async function processStoredEvent(rowId: string, ev: ProviderWebhookEvent, provider: PaymentProvider) {
  // One delivery at a time per event: Razorpay can send the same event again while the first is still being applied
  // (and the retry job may pick it up too). The lock is held by this transaction's connection until it ends; a second
  // delivery that cannot take it is answered as a duplicate. If the first then fails, the event is stored FAILED and the
  // maintenance job retries it.
  const run = await prisma.$transaction(
    async (tx) => {
      const [lock] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtextextended(${`billing:webhook:${rowId}`}, 0)) AS ok`;
      if (!lock?.ok) return { duplicate: true as const };
      const claimed = await prisma.webhookEvent.updateMany({ where: { id: rowId, status: { in: ['RECEIVED', 'FAILED'] } }, data: { attempts: { increment: 1 }, status: 'RECEIVED' } });
      if (!claimed.count) return { duplicate: true as const };
      try {
        const outcome = await applyEvent(ev, provider);
        await prisma.webhookEvent.update({ where: { id: rowId }, data: { status: outcome, processedAt: new Date(), error: null } });
        return { duplicate: false as const, status: outcome };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await prisma.webhookEvent.update({ where: { id: rowId }, data: { status: 'FAILED', error: message.slice(0, 500) } });
        logger.error({ eventId: ev.id, type: ev.type, err: message }, 'Webhook processing failed');
        return { duplicate: false as const, error: err };
      }
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
  if ('error' in run) throw run.error;
  return run;
}

/** Retries stored events that failed (the maintenance job calls this). */
export async function retryFailedWebhooks(limit = 50) {
  const provider = webhookProvider();
  if (!provider) return 0;
  const rows = await prisma.webhookEvent.findMany({ where: { status: 'FAILED', attempts: { lt: MAX_ATTEMPTS }, receivedAt: { lt: new Date(Date.now() - 60_000) } }, orderBy: { receivedAt: 'asc' }, take: limit });
  let n = 0;
  for (const row of rows) {
    try {
      // The stored payload is redacted, but every field the handlers read is kept.
      const ev = parseRazorpayWebhook(Buffer.from(JSON.stringify(row.payload)), row.eventId);
      await processStoredEvent(row.id, ev, provider);
      n++;
    } catch {
      /* recorded on the row */
    }
  }
  return n;
}

async function applyEvent(ev: ProviderWebhookEvent, provider: PaymentProvider): Promise<Outcome> {
  switch (ev.type) {
    case 'payment.authorized':
    case 'payment.captured':
    case 'order.paid': {
      if (!ev.payment || !ev.orderId) return 'IGNORED'; // subscription charges arrive as subscription.charged
      const order = await prisma.paymentOrder.findUnique({ where: { providerOrderId: ev.orderId } });
      if (!order) return 'IGNORED';
      const payment = ev.payment.orderId ? ev.payment : { ...ev.payment, orderId: ev.orderId };
      const res = await settleOrderPayment(order, payment, provider);
      return res.status === 'pending' ? 'IGNORED' : 'PROCESSED';
    }
    case 'payment.failed': {
      if (!ev.payment?.orderId) return 'IGNORED';
      const order = await prisma.paymentOrder.findUnique({ where: { providerOrderId: ev.payment.orderId } });
      if (!order) return 'IGNORED';
      await settleOrderPayment(order, ev.payment, provider);
      return 'PROCESSED';
    }
    case 'subscription.charged':
    case 'subscription.activated': {
      if (!ev.subscription) return 'IGNORED';
      if (ev.payment && ev.payment.status === 'captured') {
        const status = await applySubscriptionCharge(ev.subscription.id, ev.payment, ev.subscription, ev.createdAt);
        return status === 'unknown' ? 'IGNORED' : 'PROCESSED';
      }
      return recordProviderStatus(ev);
    }
    case 'subscription.authenticated':
    case 'subscription.updated':
    case 'subscription.paused':
    case 'subscription.resumed':
      // Authorization is not a purchase; these only record the provider state.
      return recordProviderStatus(ev);
    case 'subscription.pending':
    case 'subscription.halted': {
      if (!ev.subscription) return 'IGNORED';
      const sub = await prisma.subscription.findUnique({ where: { providerSubscriptionId: ev.subscription.id } });
      if (!sub) return 'IGNORED';
      if (sub.providerEventAt && ev.createdAt < sub.providerEventAt) return 'IGNORED'; // older than what we applied
      if (sub.status !== 'ACTIVE' && sub.status !== 'PAST_DUE') return recordProviderStatus(ev);
      // Renewal charge failed: access continues through the grace period while the provider retries.
      await prisma.subscription.update({ where: { id: sub.id }, data: { status: 'PAST_DUE', graceUntil: graceFrom(sub), providerStatus: ev.subscription.status, providerEventAt: ev.createdAt } });
      await billingAudit(prisma, { organizationId: sub.organizationId, action: `subscription.${ev.type.split('.')[1]}`, entityType: 'Subscription', entityId: sub.id, after: { graceUntil: graceFrom(sub) } });
      return 'PROCESSED';
    }
    case 'subscription.cancelled':
    case 'subscription.completed': {
      if (!ev.subscription) return 'IGNORED';
      const sub = await prisma.subscription.findUnique({ where: { providerSubscriptionId: ev.subscription.id } });
      if (!sub) return 'IGNORED';
      if (sub.status === 'INCOMPLETE') {
        const now = new Date();
        // A period end is required once a purchase is no longer incomplete (Subscription_paid_has_price); it grants nothing.
        await prisma.subscription.update({ where: { id: sub.id }, data: { status: 'EXPIRED', endedAt: now, currentPeriodEnd: sub.currentPeriodEnd ?? now, endedReason: 'cancelled_before_payment', providerStatus: ev.subscription.status } });
        return 'PROCESSED';
      }
      // No more charges. The period already paid for is honoured; the maintenance job expires it at the end.
      await prisma.subscription.update({
        where: { id: sub.id },
        data: { cancelAtPeriodEnd: true, cancelledAt: sub.cancelledAt ?? new Date(), providerStatus: ev.subscription.status, providerEventAt: sub.providerEventAt && sub.providerEventAt > ev.createdAt ? sub.providerEventAt : ev.createdAt },
      });
      await billingAudit(prisma, { organizationId: sub.organizationId, action: `subscription.provider_${ev.type.split('.')[1]}`, entityType: 'Subscription', entityId: sub.id });
      return 'PROCESSED';
    }
    case 'refund.created':
    case 'refund.processed':
    case 'refund.failed':
      return ev.refund ? applyRefund(ev.refund) : 'IGNORED';
    default:
      return 'IGNORED';
  }
}

async function recordProviderStatus(ev: ProviderWebhookEvent): Promise<Outcome> {
  if (!ev.subscription) return 'IGNORED';
  const { count } = await prisma.subscription.updateMany({
    where: { providerSubscriptionId: ev.subscription.id, OR: [{ providerEventAt: null }, { providerEventAt: { lte: ev.createdAt } }] },
    data: { providerStatus: ev.subscription.status, providerEventAt: ev.createdAt },
  });
  return count ? 'PROCESSED' : 'IGNORED';
}

/** Records a refund. A full refund ends the access that payment bought (BILLING_REFUND_REVOKES_ACCESS). Never issues refunds. */
export async function applyRefund(refund: ProviderRefund): Promise<Outcome> {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({ where: { providerPaymentId: refund.paymentId } });
    if (!payment) return 'IGNORED';
    await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${payment.id} FOR UPDATE`;
    const incoming = refund.status === 'processed' ? 'PROCESSED' : refund.status === 'failed' ? 'FAILED' : 'PENDING';
    // Refund events can arrive out of order: a late refund.created must not undo a refund already processed or failed.
    const prior = await tx.refund.findUnique({ where: { provider_providerRefundId: { provider: payment.provider, providerRefundId: refund.id } } });
    const status = prior && prior.status !== 'PENDING' && incoming === 'PENDING' ? prior.status : incoming;
    await tx.refund.upsert({
      where: { provider_providerRefundId: { provider: payment.provider, providerRefundId: refund.id } },
      create: { organizationId: payment.organizationId, paymentId: payment.id, provider: payment.provider, providerRefundId: refund.id, amountMinor: refund.amountMinor, currency: refund.currency, status, processedAt: status === 'PROCESSED' ? new Date() : null },
      update: { status, processedAt: status === 'PROCESSED' ? new Date() : undefined },
    });
    const processed = await tx.refund.aggregate({ where: { paymentId: payment.id, status: 'PROCESSED' }, _sum: { amountMinor: true } });
    const refunded = Math.min(processed._sum.amountMinor ?? 0, payment.amountMinor);
    const full = refunded >= payment.amountMinor && payment.amountMinor > 0;
    const unrefunded = payment.status === 'REFUNDED' || payment.status === 'PARTIALLY_REFUNDED' ? 'CAPTURED' : payment.status;
    await tx.payment.update({ where: { id: payment.id }, data: { amountRefundedMinor: refunded, status: refunded === 0 ? unrefunded : full ? 'REFUNDED' : 'PARTIALLY_REFUNDED' } });
    await billingAudit(tx, { organizationId: payment.organizationId, action: `refund.${refund.status}`, entityType: 'Payment', entityId: payment.id, after: { refundId: refund.id, amountMinor: refund.amountMinor, refundedTotal: refunded } });

    if (full && env.BILLING_REFUND_REVOKES_ACCESS && payment.subscriptionId) {
      const sub = await tx.subscription.findUnique({ where: { id: payment.subscriptionId } });
      const now = new Date();
      if (sub && (sub.status === 'ACTIVE' || sub.status === 'PAST_DUE') && payment.periodEnd && sub.currentPeriodEnd && payment.periodEnd.getTime() >= sub.currentPeriodEnd.getTime()) {
        if (payment.periodStart && payment.periodStart > now && payment.periodStart > (sub.currentPeriodStart ?? now)) {
          // A prepaid future period was refunded: roll the end back to where that period would have started.
          await tx.subscription.update({ where: { id: sub.id }, data: { currentPeriodEnd: payment.periodStart } });
        } else {
          await tx.subscription.update({ where: { id: sub.id }, data: { status: 'CANCELLED', endedAt: now, endedReason: 'refunded', cancelAtPeriodEnd: true } });
        }
        await billingAudit(tx, { organizationId: sub.organizationId, action: 'subscription.refund_revoked', entityType: 'Subscription', entityId: sub.id, before: { currentPeriodEnd: sub.currentPeriodEnd } });
      }
    }
    return 'PROCESSED';
  });
}
