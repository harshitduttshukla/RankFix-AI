import { randomBytes } from 'node:crypto';
import type { BillingInterval, PaymentOrder, PaymentOrderPurpose, PaymentStatus, Prisma, Subscription } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import type { Db } from '../../repositories/types.js';
import { AppError, notFound } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { activePrice, FREE_PLAN_ID, loadCatalog, loadPlan, type CatalogPlan } from './catalog.js';
import { BILLING_MESSAGES, billingStatus } from './config.js';
import { currentSubscription, getEntitlements, resolveBillingOrganization } from './entitlements.js';
import { addDays, addInterval } from './periods.js';
import { paymentProvider } from './provider/index.js';
import { ProviderError, type PaymentProvider, type ProviderPayment, type ProviderSubscription } from './provider/types.js';
import { reconcileSubscription } from './subscription-reconcile.js';
import { usageSummary } from './usage.js';

/*
 * Billing lifecycle. Rules that hold everywhere in this file:
 *  - Prices and currency come from PlanPrice on the server; the client only names a plan and an interval.
 *  - Paid access is granted only after the provider confirms a captured payment whose amount and currency match.
 *    A checkout "success" in the browser, or a subscription authorization alone, grants nothing.
 *  - Every grant is idempotent (row lock + provider payment id unique), so verify, webhook and reconciliation can
 *    all report the same payment and it counts once.
 */

const ORDER_REUSE_MINUTES = 15; // a repeated click returns the same open order
const ORDER_EXPIRY_HOURS = 24;
const AUTO_TOTAL_COUNT: Record<BillingInterval, number> = { MONTH: 120, YEAR: 10 }; // 10 years: Razorpay's documented ceiling

type Tx = Prisma.TransactionClient;

export function billingAudit(db: Db, entry: { actorUserId?: string | null; organizationId?: string | null; action: string; entityType: string; entityId: string; before?: unknown; after?: unknown }) {
  return db.billingAuditLog.create({
    data: {
      actorUserId: entry.actorUserId ?? null,
      organizationId: entry.organizationId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      before: (entry.before ?? undefined) as Prisma.InputJsonValue | undefined,
      after: (entry.after ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

const fmtDate = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : 'the end of the period');
const maxDate = (a: Date, b: Date | null | undefined) => (b && b > a ? b : a);

function providerFailure(err: unknown): never {
  if (err instanceof AppError) throw err;
  if (err instanceof ProviderError) {
    logger.warn({ status: err.status, code: err.providerCode, msg: err.message }, 'Payment provider request failed');
    throw new AppError('PAYMENT_PROVIDER_ERROR', 'The payment provider could not complete the request. Please try again.');
  }
  throw err;
}

async function assertMember(userId: string, organizationId: string) {
  const m = await prisma.membership.findUnique({ where: { userId_organizationId: { userId, organizationId } } });
  // Not a member: 404, so ids from other organizations aren't confirmable.
  if (!m) throw notFound('Payment');
  return m;
}

async function receiptNumber(tx: Tx, at: Date) {
  const day = at.toISOString().slice(0, 10).replace(/-/g, '');
  for (;;) {
    const n = `RF-${day}-${randomBytes(4).toString('hex').toUpperCase()}`;
    if (!(await tx.payment.findUnique({ where: { receiptNumber: n } }))) return n;
  }
}

function sellablePlan(plan: CatalogPlan | null): CatalogPlan {
  if (!plan || plan.isFree || !plan.isActive || !plan.isPublic) throw new AppError('VALIDATION_ERROR', 'This plan is not available to buy');
  return plan;
}

function priceFor(plan: CatalogPlan, interval: BillingInterval) {
  const price = activePrice(plan, interval);
  if (!price) throw new AppError('VALIDATION_ERROR', `${plan.name} is not sold ${interval === 'YEAR' ? 'yearly' : 'monthly'}`);
  return price;
}

/** What buying `plan` for `interval` means for the organization's current subscription. */
async function purchaseIntent(organizationId: string, plan: CatalogPlan, interval: BillingInterval, now = new Date()): Promise<{ purpose: PaymentOrderPurpose; current: Subscription | null }> {
  const current = await currentSubscription(organizationId, prisma, now);
  if (!current) return { purpose: 'NEW', current: null };
  const currentPlan = await loadPlan(current.planId);
  const rank = currentPlan?.sortOrder ?? 0;
  if (plan.sortOrder > rank) return { purpose: 'UPGRADE', current };
  if (current.source === 'PROMO') {
    throw new AppError('CONFLICT', `You have a complimentary ${currentPlan?.name ?? current.planId} plan until ${fmtDate(current.currentPeriodEnd)}. You can buy a higher plan, or this plan after it ends.`);
  }
  if (plan.id === current.planId) {
    if (current.renewalMode === 'AUTO' && !current.cancelAtPeriodEnd) throw new AppError('CONFLICT', 'Your plan renews automatically; there is nothing to renew by hand.');
    // At most one period paid ahead.
    if (current.currentPeriodEnd && current.currentPeriodEnd > addInterval(now, interval)) {
      throw new AppError('CONFLICT', `You have already paid through ${fmtDate(current.currentPeriodEnd)}. You can renew closer to that date.`);
    }
    return { purpose: 'RENEWAL', current };
  }
  throw new AppError('CONFLICT', `Downgrades start when your current period ends on ${fmtDate(current.currentPeriodEnd)}. Schedule the change in billing settings, then buy ${plan.name} after that date.`, { action: 'schedule_downgrade' });
}

function describe(planName: string, interval: BillingInterval, auto: boolean) {
  return `RankFix ${planName}, ${interval === 'YEAR' ? '1 year' : '1 month'}${auto ? ', renews automatically' : ', renew by hand'}`;
}

function orderCheckout(order: PaymentOrder, plan: CatalogPlan, provider: PaymentProvider, email: string) {
  return {
    kind: 'order' as const,
    keyId: provider.publicKey,
    orderId: order.providerOrderId,
    amountMinor: order.amountMinor,
    currency: order.currency,
    planId: plan.id,
    planName: plan.name,
    interval: order.interval,
    purpose: order.purpose,
    autoRenew: false,
    description: describe(plan.name, order.interval, false),
    prefill: { email },
  };
}

// ───────────────────────── Fulfilment (shared by verify, webhook and reconciliation) ─────────────────────────

/** Ends every other subscription row that still holds the one-per-organization slot. Returns provider ids to cancel. */
async function vacateCurrentSlot(tx: Tx, organizationId: string, keepId: string | null, now: Date, reason: string) {
  const others = await tx.subscription.findMany({ where: { organizationId, status: { in: ['ACTIVE', 'PAST_DUE'] }, ...(keepId ? { id: { not: keepId } } : {}) } });
  const cancelAtProvider: string[] = [];
  for (const o of others) {
    const granting = (o.status === 'ACTIVE' && (!o.currentPeriodEnd || o.currentPeriodEnd > now)) || (o.status === 'PAST_DUE' && o.graceUntil && o.graceUntil > now);
    await tx.subscription.update({
      where: { id: o.id },
      data: granting ? { status: 'CANCELLED', endedAt: now, endedReason: reason } : { status: 'EXPIRED', endedAt: o.currentPeriodEnd ?? now, endedReason: 'period_ended' },
    });
    if (o.renewalMode === 'AUTO' && o.providerSubscriptionId && !o.cancelAtPeriodEnd) cancelAtProvider.push(o.providerSubscriptionId);
  }
  return cancelAtProvider;
}

/** Provider states in which no further charge can happen. */
const STOPPED_AT_PROVIDER = new Set(['cancelled', 'completed', 'expired']);

/**
 * Asks Razorpay to stop a subscription's renewal and checks the answer. Razorpay documents that with
 * cancel_at_cycle_end the status "changes to `cancelled` only at the end of the current billing cycle", so for a
 * cycle-end cancel any non-error answer is accepted (in Test Mode it stays `active` with its next charge date); the
 * answer must be for the subscription we asked about. An immediate cancel must come back cancelled. Razorpay's
 * documented "not cancellable in cancelled/expired status" and "final cycle" refusals are confirmed with a read-only
 * fetch and then treated as success, because no further charge can happen; any other failure is thrown, so nothing is
 * reported as stopped when it is not.
 */
export async function stopProviderRenewal(providerSubscriptionId: string, atCycleEnd: boolean, context: { subscriptionId: string; reason: string }) {
  const provider = paymentProvider();
  const log = { subscriptionId: context.subscriptionId, providerSubscriptionId, atCycleEnd, reason: context.reason };
  try {
    const res = await provider.cancelSubscription(providerSubscriptionId, atCycleEnd);
    if (res.id !== providerSubscriptionId) {
      logger.error({ ...log, answeredFor: res.id }, 'Razorpay answered a cancellation for a different subscription');
      throw new AppError('PAYMENT_PROVIDER_ERROR', 'The payment provider could not confirm the cancellation. Please try again.');
    }
    if (!atCycleEnd && !STOPPED_AT_PROVIDER.has(res.status)) {
      logger.error({ ...log, providerStatus: res.status }, 'Razorpay did not cancel the subscription');
      throw new AppError('PAYMENT_PROVIDER_ERROR', 'The payment provider could not confirm the cancellation. Please try again.');
    }
    logger.info({ ...log, providerStatus: res.status, currentEnd: res.currentEnd }, 'Subscription renewal stopped at Razorpay');
    return { providerStatus: res.status, alreadyStopped: false };
  } catch (err) {
    if (!(err instanceof ProviderError) || !/not cancellable in (cancelled|expired|completed) status|final cycle/i.test(err.message)) {
      if (err instanceof ProviderError) logger.warn({ ...log, status: err.status, code: err.providerCode, msg: err.message }, 'Razorpay refused the cancellation');
      return providerFailure(err);
    }
    // Razorpay says there is nothing left to cancel: confirm it before relying on it.
    const current = await provider.fetchSubscription(providerSubscriptionId).catch((e) => providerFailure(e));
    const noMoreCharges = STOPPED_AT_PROVIDER.has(current.status) || current.remainingCount === 0;
    if (current.id !== providerSubscriptionId || !noMoreCharges) {
      logger.warn({ ...log, providerStatus: current.status, remainingCount: current.remainingCount, msg: err.message }, 'Razorpay refused the cancellation and the subscription can still renew');
      return providerFailure(err);
    }
    logger.info({ ...log, providerStatus: current.status, remainingCount: current.remainingCount }, 'Subscription already stopped at Razorpay');
    return { providerStatus: current.status, alreadyStopped: true };
  }
}

/**
 * After an upgrade or replacement, stops the old subscription at Razorpay. A failure is logged and left for the
 * maintenance job, which retries until Razorpay confirms the old subscription can no longer charge.
 */
async function cancelAtProviderQuietly(ids: string[]) {
  const provider = paymentProvider();
  for (const id of ids) {
    const row = await prisma.subscription.findUnique({ where: { providerSubscriptionId: id }, select: { id: true, provider: true, mode: true } });
    if (row && (row.provider !== provider.name || row.mode !== provider.mode)) {
      // Made in the other payment mode (another Razorpay key): this server cannot reach it, so it never tries.
      logger.warn({ subscriptionId: row.id, mode: row.mode, serverMode: provider.mode }, 'Replaced subscription belongs to the other payment mode; not cancelled from this server');
      continue;
    }
    try {
      const r = await stopProviderRenewal(id, false, { subscriptionId: row?.id ?? 'unknown', reason: 'replaced' });
      if (row) await prisma.subscription.update({ where: { id: row.id }, data: { providerStatus: r.providerStatus } });
    } catch (err) {
      logger.error({ subscriptionId: row?.id, providerSubscriptionId: id, err: err instanceof Error ? err.message : String(err) }, 'Could not cancel a replaced subscription at the provider; the maintenance job will retry');
    }
  }
}

/**
 * Maintenance: automatic-renewal subscriptions that a new purchase replaced (vacateCurrentSlot ends them as upgraded,
 * replaced, or period_ended when their period had already lapsed) and that Razorpay may still charge, because the
 * immediate cancel failed at the time. Only this server's provider and payment mode; a row is retried for 30 days after
 * it was last changed; bounded, oldest first, paced, and stops at a rate limit.
 */
export async function retryReplacedSubscriptionCancellations(now = new Date(), opts: { limit?: number; pauseMs?: number } = {}) {
  const provider = paymentProvider();
  const rows = await prisma.subscription.findMany({
    where: {
      // AUTO + not cancelling + one of these reasons only comes from vacateCurrentSlot: customer cancellations set
      // cancelAtPeriodEnd, and lapsed renewals end as renewal_failed.
      status: { in: ['CANCELLED', 'EXPIRED'] }, endedReason: { in: ['upgraded', 'replaced', 'period_ended'] }, renewalMode: 'AUTO', cancelAtPeriodEnd: false,
      provider: provider.name, mode: provider.mode, providerSubscriptionId: { not: null },
      updatedAt: { gt: new Date(now.getTime() - 30 * 86_400_000), lt: new Date(now.getTime() - 5 * 60_000) },
      OR: [{ providerStatus: null }, { providerStatus: { notIn: [...STOPPED_AT_PROVIDER] } }],
    },
    orderBy: { updatedAt: 'asc' },
    take: opts.limit ?? 25,
  });
  let stopped = 0;
  for (const [i, row] of rows.entries()) {
    if (i) await new Promise((r) => setTimeout(r, opts.pauseMs ?? 250));
    try {
      const current = await provider.fetchSubscription(row.providerSubscriptionId!);
      const r = STOPPED_AT_PROVIDER.has(current.status) ? { providerStatus: current.status } : await stopProviderRenewal(row.providerSubscriptionId!, false, { subscriptionId: row.id, reason: 'replaced_retry' });
      await prisma.subscription.update({ where: { id: row.id }, data: { providerStatus: r.providerStatus } });
      stopped++;
    } catch (err) {
      logger.warn({ subscriptionId: row.id, err: err instanceof Error ? err.message : String(err) }, 'Retrying the cancellation of a replaced subscription failed');
      if (err instanceof ProviderError && err.status === 429) break;
    }
  }
  return stopped;
}

const paymentStatusOf = (p: ProviderPayment): PaymentStatus =>
  p.status === 'captured' ? (p.amountRefundedMinor > 0 ? 'PARTIALLY_REFUNDED' : 'CAPTURED') : p.status === 'refunded' ? 'REFUNDED' : p.status === 'authorized' ? 'AUTHORIZED' : 'FAILED';

/** Grants (or extends) access for a captured one-time payment. Idempotent per order. */
export async function fulfillOrder(orderId: string, payment: ProviderPayment, actorUserId: string | null = null) {
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "PaymentOrder" WHERE "id" = ${orderId} FOR UPDATE`;
    const order = await tx.paymentOrder.findUniqueOrThrow({ where: { id: orderId } });
    if (order.status === 'PAID') return { status: 'active' as const, subscriptionId: order.subscriptionId, alreadyProcessed: true, cancel: [] as string[] };

    const now = new Date();
    // Serialize grants per organization (a webhook and the browser may confirm two orders at once).
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`billing:sub:${order.organizationId}`}, 0))`;
    const current = await currentSubscription(order.organizationId, tx, now);
    let sub: Subscription;
    let periodStart: Date;
    let periodEnd: Date;
    let cancel: string[] = [];

    if (order.purpose === 'RENEWAL' && current && current.planId === order.planId && current.source === 'PURCHASE') {
      periodStart = maxDate(now, current.currentPeriodEnd);
      periodEnd = addInterval(periodStart, order.interval);
      sub = await tx.subscription.update({
        where: { id: current.id },
        data: { status: 'ACTIVE', priceId: order.priceId, interval: order.interval, amountMinor: order.amountMinor, currency: order.currency, currentPeriodEnd: periodEnd, graceUntil: null, cancelAtPeriodEnd: false, cancelledAt: null, scheduledPlanId: null },
      });
    } else {
      // New purchase, upgrade, or a renewal whose period already lapsed: a fresh period from now.
      cancel = await vacateCurrentSlot(tx, order.organizationId, null, now, order.purpose === 'UPGRADE' ? 'upgraded' : 'replaced');
      periodStart = now;
      periodEnd = addInterval(now, order.interval);
      sub = await tx.subscription.create({
        data: {
          organizationId: order.organizationId, planId: order.planId, priceId: order.priceId, interval: order.interval, status: 'ACTIVE', renewalMode: 'MANUAL', source: 'PURCHASE',
          provider: order.provider, mode: order.mode, amountMinor: order.amountMinor, currency: order.currency, currentPeriodStart: periodStart, currentPeriodEnd: periodEnd, createdById: order.userId,
        },
      });
    }

    const existing = await tx.payment.findUnique({ where: { provider_providerPaymentId: { provider: order.provider, providerPaymentId: payment.id } } });
    await tx.payment.upsert({
      where: { provider_providerPaymentId: { provider: order.provider, providerPaymentId: payment.id } },
      create: {
        organizationId: order.organizationId, subscriptionId: sub.id, orderId: order.id, provider: order.provider, mode: order.mode, providerPaymentId: payment.id,
        amountMinor: payment.amountMinor, currency: payment.currency, status: paymentStatusOf(payment), method: payment.method, amountRefundedMinor: payment.amountRefundedMinor,
        periodStart, periodEnd, receiptNumber: await receiptNumber(tx, now), capturedAt: now,
      },
      update: { subscriptionId: sub.id, orderId: order.id, status: paymentStatusOf(payment), periodStart, periodEnd, failureReason: null, capturedAt: existing?.capturedAt ?? now, receiptNumber: existing?.receiptNumber ?? (await receiptNumber(tx, now)) },
    });
    await tx.paymentOrder.update({ where: { id: order.id }, data: { status: 'PAID', paidAt: now, subscriptionId: sub.id } });
    await billingAudit(tx, {
      actorUserId, organizationId: order.organizationId, action: order.purpose === 'RENEWAL' ? 'subscription.renewed' : order.purpose === 'UPGRADE' ? 'subscription.upgraded' : 'subscription.started',
      entityType: 'Subscription', entityId: sub.id, before: current ? { planId: current.planId, currentPeriodEnd: current.currentPeriodEnd } : null,
      after: { planId: sub.planId, interval: sub.interval, currentPeriodEnd: periodEnd, orderId: order.id, paymentId: payment.id, amountMinor: order.amountMinor },
    });
    return { status: 'active' as const, subscriptionId: sub.id, alreadyProcessed: false, cancel };
  });
  if (result.cancel.length) await cancelAtProviderQuietly(result.cancel);
  return { status: result.status, subscriptionId: result.subscriptionId, alreadyProcessed: result.alreadyProcessed };
}

async function recordFailedPayment(order: PaymentOrder, payment: ProviderPayment) {
  const existing = await prisma.payment.findUnique({ where: { provider_providerPaymentId: { provider: order.provider, providerPaymentId: payment.id } } });
  if (existing && existing.status !== 'FAILED' && existing.status !== 'AUTHORIZED') return; // a later success wins over an older failure
  await prisma.payment.upsert({
    where: { provider_providerPaymentId: { provider: order.provider, providerPaymentId: payment.id } },
    create: { organizationId: order.organizationId, orderId: order.id, provider: order.provider, mode: order.mode, providerPaymentId: payment.id, amountMinor: payment.amountMinor, currency: payment.currency, status: 'FAILED', method: payment.method, failureReason: payment.errorDescription?.slice(0, 300) ?? 'Payment failed' },
    update: { status: 'FAILED', failureReason: payment.errorDescription?.slice(0, 300) ?? 'Payment failed' },
  });
}

/**
 * Validates a provider payment against the order it claims to pay, captures it if only authorized, and grants access
 * once captured. Amount, currency and order id must match exactly.
 */
export async function settleOrderPayment(order: PaymentOrder, payment: ProviderPayment, provider: PaymentProvider, actorUserId: string | null = null) {
  if (payment.orderId !== order.providerOrderId || payment.amountMinor !== order.amountMinor || payment.currency !== order.currency) {
    await billingAudit(prisma, { actorUserId, organizationId: order.organizationId, action: 'payment.mismatch', entityType: 'PaymentOrder', entityId: order.id, after: { paymentId: payment.id, paymentOrderId: payment.orderId, amountMinor: payment.amountMinor, currency: payment.currency } });
    throw new AppError('PAYMENT_VERIFICATION_FAILED', 'The payment does not match this order.');
  }
  let p = payment;
  if (p.status === 'authorized') {
    try {
      p = await provider.capturePayment(p.id, order.amountMinor, order.currency);
    } catch (err) {
      providerFailure(err);
    }
  }
  if (p.status === 'failed') {
    await recordFailedPayment(order, p);
    return { status: 'failed' as const, message: p.errorDescription ?? 'The payment failed. No money was taken; you can try again.' };
  }
  if (p.status !== 'captured' && p.status !== 'refunded') return { status: 'pending' as const };
  return fulfillOrder(order.id, p, actorUserId);
}

/** Applies one successful automatic-renewal charge (or the first charge of a new auto-renew subscription). */
export async function applySubscriptionCharge(providerSubscriptionId: string, payment: ProviderPayment, providerSub: ProviderSubscription | null, eventAt: Date) {
  const result = await prisma.$transaction(async (tx) => {
    const row = await tx.subscription.findUnique({ where: { providerSubscriptionId } });
    if (!row) return { status: 'unknown' as const, cancel: [] as string[] };
    await tx.$queryRaw`SELECT "id" FROM "Subscription" WHERE "id" = ${row.id} FOR UPDATE`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`billing:sub:${row.organizationId}`}, 0))`;
    const sub = await tx.subscription.findUniqueOrThrow({ where: { id: row.id } });
    const now = new Date();

    if (payment.status !== 'captured' || payment.amountMinor !== sub.amountMinor || payment.currency !== sub.currency) {
      await billingAudit(tx, { organizationId: sub.organizationId, action: 'payment.mismatch', entityType: 'Subscription', entityId: sub.id, after: { paymentId: payment.id, status: payment.status, amountMinor: payment.amountMinor, currency: payment.currency } });
      return { status: 'mismatch' as const, cancel: [] };
    }
    const existing = await tx.payment.findUnique({ where: { provider_providerPaymentId: { provider: sub.provider ?? 'razorpay', providerPaymentId: payment.id } } });
    if (existing?.periodEnd && existing.subscriptionId === sub.id) return { status: 'active' as const, alreadyProcessed: true, cancel: [] };
    if (existing && (existing.organizationId !== sub.organizationId || (existing.subscriptionId && existing.subscriptionId !== sub.id))) {
      // One payment buys one period of one subscription: never move it to another subscription or organization.
      await billingAudit(tx, { organizationId: sub.organizationId, action: 'payment.mismatch', entityType: 'Subscription', entityId: sub.id, after: { paymentId: payment.id, reason: 'payment_recorded_elsewhere' } });
      return { status: 'mismatch' as const, cancel: [] };
    }

    const start = providerSub?.currentStart ?? maxDate(now, sub.currentPeriodEnd);
    const end = providerSub?.currentEnd ?? addInterval(start, sub.interval ?? 'MONTH');
    const newEnd = maxDate(end, sub.currentPeriodEnd); // never moves backwards (out-of-order events)
    let cancel: string[] = [];

    if (sub.status === 'CANCELLED') {
      // Replaced by an upgrade or ended after a refund, and still charged: record it for a manual refund review.
      await billingAudit(tx, { organizationId: sub.organizationId, action: 'payment.after_cancel', entityType: 'Subscription', entityId: sub.id, after: { paymentId: payment.id, amountMinor: payment.amountMinor } });
    } else {
      cancel = await vacateCurrentSlot(tx, sub.organizationId, sub.id, now, sub.status === 'INCOMPLETE' ? 'upgraded' : 'replaced');
      await tx.subscription.update({
        where: { id: sub.id },
        data: {
          status: 'ACTIVE', currentPeriodStart: newEnd === end ? start : sub.currentPeriodStart, currentPeriodEnd: newEnd, graceUntil: null,
          providerStatus: providerSub?.status ?? sub.providerStatus, providerEventAt: maxDate(eventAt, sub.providerEventAt), endedAt: null, endedReason: null,
        },
      });
    }
    await tx.payment.upsert({
      where: { provider_providerPaymentId: { provider: sub.provider ?? 'razorpay', providerPaymentId: payment.id } },
      create: {
        organizationId: sub.organizationId, subscriptionId: sub.id, provider: sub.provider ?? 'razorpay', mode: sub.mode ?? 'TEST', providerPaymentId: payment.id, amountMinor: payment.amountMinor, currency: payment.currency,
        status: paymentStatusOf(payment), method: payment.method, periodStart: start, periodEnd: end, receiptNumber: await receiptNumber(tx, now), capturedAt: now,
      },
      update: { subscriptionId: sub.id, status: paymentStatusOf(payment), periodStart: start, periodEnd: end, receiptNumber: existing?.receiptNumber ?? (await receiptNumber(tx, now)) },
    });
    if (sub.status !== 'CANCELLED') {
      await billingAudit(tx, { organizationId: sub.organizationId, action: sub.status === 'INCOMPLETE' ? 'subscription.started' : 'subscription.renewed', entityType: 'Subscription', entityId: sub.id, before: { status: sub.status, currentPeriodEnd: sub.currentPeriodEnd }, after: { status: 'ACTIVE', currentPeriodEnd: newEnd, paymentId: payment.id } });
    }
    return { status: 'active' as const, cancel };
  });
  if (result.cancel.length) await cancelAtProviderQuietly(result.cancel);
  return result.status;
}

// ───────────────────────── Customer actions ─────────────────────────

export interface CheckoutInput {
  organizationId?: string;
  planId: string;
  interval: BillingInterval;
}

export const billingService = {
  plans: () => import('./catalog.js').then((m) => m.publicCatalog()),

  /** One-time payment for one period: a new plan, an upgrade (starts now), or a manual renewal (extends the period). */
  async createOrder(user: { id: string; email: string }, input: CheckoutInput) {
    const provider = paymentProvider();
    const org = await resolveBillingOrganization(user.id, input.organizationId);
    const plan = sellablePlan(await loadPlan(input.planId));
    const price = priceFor(plan, input.interval);
    const { purpose } = await purchaseIntent(org.organizationId, plan, input.interval);

    const reuse = await prisma.paymentOrder.findFirst({
      where: { organizationId: org.organizationId, priceId: price.id, purpose, status: 'CREATED', mode: provider.mode, createdAt: { gt: new Date(Date.now() - ORDER_REUSE_MINUTES * 60_000) } },
      orderBy: { createdAt: 'desc' },
    });
    if (reuse) return orderCheckout(reuse, plan, provider, user.email);

    const receipt = `rf_${randomBytes(12).toString('hex')}`; // ≤ 40 chars, unique
    let providerOrder: { id: string };
    try {
      providerOrder = await provider.createOrder({
        amountMinor: price.amountMinor,
        currency: price.currency,
        receipt,
        notes: { organization_id: org.organizationId, plan_id: plan.id, price_id: price.id, purpose },
      });
    } catch (err) {
      providerFailure(err);
    }
    const order = await prisma.paymentOrder.create({
      data: {
        organizationId: org.organizationId, userId: user.id, purpose, planId: plan.id, priceId: price.id, interval: input.interval, amountMinor: price.amountMinor, currency: price.currency,
        provider: provider.name, mode: provider.mode, providerOrderId: providerOrder.id, receipt, expiresAt: new Date(Date.now() + ORDER_EXPIRY_HOURS * 3_600_000),
      },
    });
    await billingAudit(prisma, { actorUserId: user.id, organizationId: org.organizationId, action: 'order.created', entityType: 'PaymentOrder', entityId: order.id, after: { planId: plan.id, interval: input.interval, purpose, amountMinor: price.amountMinor } });
    return orderCheckout(order, plan, provider, user.email);
  },

  /** Automatic renewal through the provider's subscriptions. Grants nothing until the first charge is confirmed. */
  async createSubscription(user: { id: string; email: string }, input: CheckoutInput) {
    const status = billingStatus();
    if (status.enabled && !status.autoRenewEnabled) throw new AppError('BILLING_DISABLED', 'Automatic renewal is not available yet. Pay for one period instead; you can renew when it ends.');
    const provider = paymentProvider();
    const org = await resolveBillingOrganization(user.id, input.organizationId);
    const plan = sellablePlan(await loadPlan(input.planId));
    const price = priceFor(plan, input.interval);
    const { purpose } = await purchaseIntent(org.organizationId, plan, input.interval);
    if (purpose === 'RENEWAL') throw new AppError('CONFLICT', `You are already on ${plan.name}. You can switch to automatic renewal when the current period ends.`);

    const ref = await prisma.planPriceProviderRef.findUnique({ where: { priceId_provider_mode: { priceId: price.id, provider: provider.name, mode: provider.mode } } });
    if (!ref) throw new AppError('BILLING_DISABLED', 'Automatic renewal is not set up for this plan yet. Pay for one period instead.');

    const reuse = await prisma.subscription.findFirst({
      where: { organizationId: org.organizationId, priceId: price.id, status: 'INCOMPLETE', mode: provider.mode, createdAt: { gt: new Date(Date.now() - ORDER_REUSE_MINUTES * 60_000) } },
      orderBy: { createdAt: 'desc' },
    });
    let sub = reuse;
    if (!sub) {
      let ps: ProviderSubscription;
      try {
        ps = await provider.createSubscription({ providerPlanId: ref.providerPlanId, totalCount: AUTO_TOTAL_COUNT[input.interval], notes: { organization_id: org.organizationId, plan_id: plan.id, price_id: price.id } });
      } catch (err) {
        providerFailure(err);
      }
      sub = await prisma.subscription.create({
        data: {
          organizationId: org.organizationId, planId: plan.id, priceId: price.id, interval: input.interval, status: 'INCOMPLETE', renewalMode: 'AUTO', source: 'PURCHASE',
          provider: provider.name, mode: provider.mode, providerSubscriptionId: ps.id, providerStatus: ps.status, amountMinor: price.amountMinor, currency: price.currency, createdById: user.id,
        },
      });
      await billingAudit(prisma, { actorUserId: user.id, organizationId: org.organizationId, action: 'subscription.checkout_started', entityType: 'Subscription', entityId: sub.id, after: { planId: plan.id, interval: input.interval, purpose } });
    }
    return {
      kind: 'subscription' as const,
      keyId: provider.publicKey,
      subscriptionId: sub.providerSubscriptionId!,
      amountMinor: price.amountMinor,
      currency: price.currency,
      planId: plan.id,
      planName: plan.name,
      interval: input.interval,
      purpose,
      autoRenew: true,
      description: describe(plan.name, input.interval, true),
      prefill: { email: user.email },
    };
  },

  async verifyPayment(userId: string, input: { razorpay_payment_id: string; razorpay_signature: string; razorpay_order_id?: string; razorpay_subscription_id?: string }) {
    const provider = paymentProvider();
    if (input.razorpay_order_id) {
      const order = await prisma.paymentOrder.findUnique({ where: { providerOrderId: input.razorpay_order_id } });
      if (!order) throw notFound('Payment');
      await assertMember(userId, order.organizationId);
      if (order.mode !== provider.mode || !provider.verifyOrderSignature(order.providerOrderId, input.razorpay_payment_id, input.razorpay_signature)) {
        await billingAudit(prisma, { actorUserId: userId, organizationId: order.organizationId, action: 'payment.signature_invalid', entityType: 'PaymentOrder', entityId: order.id });
        throw new AppError('PAYMENT_VERIFICATION_FAILED', 'We could not verify this payment.');
      }
      let payment: ProviderPayment;
      try {
        payment = await provider.fetchPayment(input.razorpay_payment_id);
      } catch (err) {
        providerFailure(err);
      }
      return settleOrderPayment(order, payment, provider, userId);
    }
    if (input.razorpay_subscription_id) {
      const sub = await prisma.subscription.findUnique({ where: { providerSubscriptionId: input.razorpay_subscription_id } });
      if (!sub) throw notFound('Payment');
      await assertMember(userId, sub.organizationId);
      const modeOk = sub.mode === provider.mode;
      if (!modeOk || !provider.verifySubscriptionSignature(sub.providerSubscriptionId!, input.razorpay_payment_id, input.razorpay_signature)) {
        return subscriptionSignatureFailed(userId, sub, input, provider, modeOk);
      }
      let payment: ProviderPayment;
      let providerSub: ProviderSubscription;
      try {
        [payment, providerSub] = await Promise.all([provider.fetchPayment(input.razorpay_payment_id), provider.fetchSubscription(sub.providerSubscriptionId!)]);
      } catch (err) {
        providerFailure(err);
      }
      // Authorization alone is not a purchase: only a captured charge of the full price activates the plan.
      if (payment.status !== 'captured' || payment.amountMinor !== sub.amountMinor || payment.currency !== sub.currency) return { status: 'pending' as const };
      const status = await applySubscriptionCharge(sub.providerSubscriptionId!, payment, providerSub, new Date());
      return status === 'active' ? { status: 'active' as const, subscriptionId: sub.id } : { status: 'pending' as const };
    }
    throw new AppError('VALIDATION_ERROR', 'Missing order or subscription id');
  },

  /**
   * Stops renewal; access continues until the paid period ends. Immediate termination is an admin action. Razorpay is
   * asked first and the change is recorded only once it confirms, under a per-subscription lock, so a double click or
   * a retry makes one request and an error is never shown as a successful cancellation.
   */
  async cancel(userId: string, organizationId?: string) {
    const org = await resolveBillingOrganization(userId, organizationId);
    const found = await currentSubscription(org.organizationId);
    if (!found) throw new AppError('NOT_FOUND', 'There is no paid plan to cancel');
    if (found.source === 'PROMO') throw new AppError('CONFLICT', 'A complimentary plan ends on its own date');
    await scheduleEndOfPeriod(found.id, userId, null);
    return this.subscription(userId, org.organizationId);
  },

  /** Undo a scheduled cancellation or downgrade. Only for manual renewal (a cancelled provider mandate can't restart). */
  async resume(userId: string, organizationId?: string) {
    const org = await resolveBillingOrganization(userId, organizationId);
    const sub = await currentSubscription(org.organizationId);
    if (!sub || !sub.cancelAtPeriodEnd) throw new AppError('CONFLICT', 'Nothing is scheduled to change');
    if (sub.renewalMode === 'AUTO') throw new AppError('CONFLICT', `Automatic renewal can't be restarted once cancelled. Your plan stays active until ${fmtDate(sub.currentPeriodEnd)}; you can subscribe again after that.`);
    await prisma.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: false, cancelledAt: null, scheduledPlanId: null } });
    await billingAudit(prisma, { actorUserId: userId, organizationId: org.organizationId, action: 'subscription.resumed', entityType: 'Subscription', entityId: sub.id });
    return this.subscription(userId, org.organizationId);
  },

  /** Schedules a downgrade for the end of the paid period. Upgrades go through checkout (they start immediately). */
  async changePlan(userId: string, input: { organizationId?: string; planId: string }) {
    const org = await resolveBillingOrganization(userId, input.organizationId);
    const sub = await currentSubscription(org.organizationId);
    if (!sub) throw new AppError('CONFLICT', 'You are on the Free plan. Choose a plan to buy instead.');
    const [currentPlan, target] = await Promise.all([loadPlan(sub.planId), loadPlan(input.planId)]);
    if (!target || !target.isActive) throw new AppError('VALIDATION_ERROR', 'Unknown plan');
    if (target.sortOrder > (currentPlan?.sortOrder ?? 0)) throw new AppError('CONFLICT', 'Upgrades start immediately: buy the higher plan from checkout.', { action: 'checkout' });
    if (target.id === sub.planId) return this.resume(userId, org.organizationId);
    if (sub.source === 'PROMO') throw new AppError('CONFLICT', 'A complimentary plan ends on its own date');
    await scheduleEndOfPeriod(sub.id, userId, target.id);
    return this.subscription(userId, org.organizationId);
  },

  async subscription(userId: string, organizationId?: string) {
    const org = await resolveBillingOrganization(userId, organizationId, 'VIEWER');
    const ent = await getEntitlements(org.organizationId);
    const status = billingStatus();
    const sub = ent.subscription;
    const [catalog, scheduled] = await Promise.all([loadCatalog(), sub?.scheduledPlanId ? loadPlan(sub.scheduledPlanId) : null]);
    const plan = catalog.find((p) => p.id === ent.plan.id);
    return {
      organization: { id: org.organizationId, name: org.organizationName, role: org.role },
      billing: { ...status, message: status.reason ? BILLING_MESSAGES[status.reason] : null },
      plan: { id: ent.plan.id, name: ent.plan.name, isFree: ent.plan.isFree, rank: plan?.sortOrder ?? 0 },
      subscription: sub
        ? {
            id: sub.id, status: sub.status, source: sub.source, renewalMode: sub.renewalMode, interval: sub.interval, amountMinor: sub.amountMinor, currency: sub.currency,
            currentPeriodStart: sub.currentPeriodStart, currentPeriodEnd: sub.currentPeriodEnd, graceUntil: sub.graceUntil, cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
            scheduledPlan: scheduled ? { id: scheduled.id, name: scheduled.name } : sub.cancelAtPeriodEnd ? { id: FREE_PLAN_ID, name: 'Free' } : null,
            renewableFrom: sub.renewalMode === 'MANUAL' && sub.source === 'PURCHASE' && sub.currentPeriodEnd && sub.interval ? addInterval(sub.currentPeriodEnd, sub.interval, -1) : null,
          }
        : null,
      // AI stays out of customer views until it is actually usable.
      aiAvailable: Boolean(ent.features.ai_requests?.usable),
      features: Object.values(ent.features).filter((f) => !f.isAi || f.usable).map((f) => ({ key: f.key, name: f.name, kind: f.kind, unit: f.unit, usable: f.usable, limit: f.limit, resetInterval: f.resetInterval })),
    };
  },

  async usage(userId: string, organizationId?: string) {
    const org = await resolveBillingOrganization(userId, organizationId, 'VIEWER');
    const ent = await getEntitlements(org.organizationId);
    const summary = await usageSummary(ent);
    return { ...summary, items: summary.items.filter((i) => !i.isAi || i.usable) };
  },

  async payments(userId: string, organizationId?: string) {
    const org = await resolveBillingOrganization(userId, organizationId, 'ADMIN');
    const rows = await prisma.payment.findMany({
      where: { organizationId: org.organizationId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { subscription: { select: { planId: true, interval: true, renewalMode: true } }, order: { select: { planId: true, interval: true, purpose: true } } },
    });
    const plans = Object.fromEntries((await prisma.plan.findMany({ select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    return {
      items: rows.map((p) => {
        const planId = p.order?.planId ?? p.subscription?.planId ?? null;
        return {
          id: p.id, createdAt: p.createdAt, amountMinor: p.amountMinor, currency: p.currency, status: p.status, method: p.method, amountRefundedMinor: p.amountRefundedMinor,
          receiptNumber: p.receiptNumber, periodStart: p.periodStart, periodEnd: p.periodEnd, failureReason: p.failureReason, mode: p.mode,
          planName: planId ? plans[planId] ?? planId : null, interval: p.order?.interval ?? p.subscription?.interval ?? null,
        };
      }),
    };
  },

  /** Printable payment receipt. Not a GST tax invoice unless the operator has configured a GSTIN. */
  async receipt(userId: string, paymentId: string) {
    const payment = await prisma.payment.findUnique({ where: { id: paymentId }, include: { order: true, subscription: true, organization: { select: { name: true } } } });
    if (!payment) throw notFound('Receipt');
    await assertMember(userId, payment.organizationId);
    if (!payment.receiptNumber || (payment.status !== 'CAPTURED' && payment.status !== 'REFUNDED' && payment.status !== 'PARTIALLY_REFUNDED')) throw notFound('Receipt');
    const planId = payment.order?.planId ?? payment.subscription?.planId;
    const plan = planId ? await prisma.plan.findUnique({ where: { id: planId }, select: { name: true } }) : null;
    return {
      receiptNumber: payment.receiptNumber,
      issuedAt: payment.capturedAt ?? payment.createdAt,
      billedTo: payment.organization.name,
      seller: {
        name: env.BILLING_SELLER_NAME ?? null,
        email: env.BILLING_SUPPORT_EMAIL ?? null,
        address: env.BILLING_SELLER_ADDRESS ?? null,
        gstin: env.BILLING_GSTIN ?? null,
      },
      isTaxInvoice: false,
      description: plan ? `RankFix ${plan.name} plan${payment.order?.interval ?? payment.subscription?.interval ? `, ${(payment.order?.interval ?? payment.subscription?.interval) === 'YEAR' ? 'yearly' : 'monthly'}` : ''}` : 'RankFix subscription',
      periodStart: payment.periodStart,
      periodEnd: payment.periodEnd,
      amountMinor: payment.amountMinor,
      amountRefundedMinor: payment.amountRefundedMinor,
      currency: payment.currency,
      status: payment.status,
      paymentReference: payment.providerPaymentId,
      mode: payment.mode,
    };
  },
};

/**
 * The checkout signature for a subscription did not verify. The browser's claim is rejected and recorded (with the
 * reason, never the signature). Razorpay is then asked directly, with our credentials and the subscription id we
 * stored, whether this subscription has a captured charge; the plan activates only on that evidence, through the same
 * checks the maintenance job uses. Nothing the browser sent is used to grant anything.
 */
async function subscriptionSignatureFailed(
  userId: string,
  sub: Subscription,
  input: { razorpay_payment_id: string; razorpay_signature: string },
  provider: PaymentProvider,
  modeOk: boolean,
): Promise<{ status: 'active'; subscriptionId: string }> {
  let diagnosis: Record<string, unknown> = { paymentId: input.razorpay_payment_id, reason: modeOk ? 'signature_mismatch' : 'mode_mismatch' };
  let outcome: Awaited<ReturnType<typeof reconcileSubscription>> | null = null;
  if (modeOk) {
    try {
      outcome = await reconcileSubscription(sub, provider, { actorUserId: userId, auditRefusal: true });
      const inv = outcome.plan.invoices.find((i) => i.paymentId === input.razorpay_payment_id);
      diagnosis = {
        ...diagnosis,
        paymentOnThisSubscription: Boolean(inv),
        // Which inputs, if any, the signature was made from: tells a secret problem from a formula problem. All false
        // means Razorpay signed with a key secret this server does not have (for example after the secret was rotated).
        ...provider.diagnoseSubscriptionSignature?.(sub.providerSubscriptionId!, input.razorpay_payment_id, input.razorpay_signature, inv?.orderId ?? null),
        reconciled: outcome.status,
      };
    } catch (err) {
      diagnosis = { ...diagnosis, reconcileError: err instanceof Error ? err.message.slice(0, 200) : String(err) };
    }
  }
  await billingAudit(prisma, { actorUserId: userId, organizationId: sub.organizationId, action: 'payment.signature_invalid', entityType: 'Subscription', entityId: sub.id, after: diagnosis as Prisma.InputJsonValue });
  logger.warn({ subscriptionId: sub.id, ...diagnosis }, 'Subscription checkout signature did not verify');
  if (outcome?.status === 'active') return { status: 'active', subscriptionId: sub.id };
  throw new AppError('PAYMENT_VERIFICATION_FAILED', 'We could not verify this payment.');
}

/**
 * Cancellation at the end of the paid period (scheduledPlanId set: a downgrade). For automatic renewal Razorpay must
 * confirm first; the row is locked for the whole step so concurrent requests make a single provider call, and a
 * request for something already scheduled changes nothing.
 */
async function scheduleEndOfPeriod(subscriptionId: string, actorUserId: string, scheduledPlanId: string | null) {
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`billing:cancel:${subscriptionId}`}, 0))`;
      const sub = await tx.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
      if (sub.status !== 'ACTIVE' && sub.status !== 'PAST_DUE') throw new AppError('CONFLICT', 'This plan is no longer active');
      if (sub.renewalMode === 'AUTO' && sub.providerSubscriptionId && (sub.provider !== paymentProvider().name || sub.mode !== paymentProvider().mode)) {
        // Never call one payment mode's Razorpay account about another mode's subscription.
        throw new AppError('CONFLICT', 'This plan was bought in a different payment mode and cannot be changed from here.');
      }
      const alreadyCancelling = sub.cancelAtPeriodEnd;
      if (alreadyCancelling && (scheduledPlanId === null || sub.scheduledPlanId === scheduledPlanId)) return; // nothing new to schedule
      let provider: { providerStatus: string; alreadyStopped: boolean } | null = null;
      if (sub.renewalMode === 'AUTO' && sub.providerSubscriptionId && !alreadyCancelling) {
        provider = await stopProviderRenewal(sub.providerSubscriptionId, true, { subscriptionId: sub.id, reason: scheduledPlanId ? 'downgrade' : 'customer_cancel' });
      }
      await tx.subscription.update({
        where: { id: sub.id },
        data: { cancelAtPeriodEnd: true, cancelledAt: sub.cancelledAt ?? new Date(), ...(scheduledPlanId ? { scheduledPlanId } : {}), ...(provider ? { providerStatus: provider.providerStatus } : {}) },
      });
      await billingAudit(tx, scheduledPlanId
        ? { actorUserId, organizationId: sub.organizationId, action: 'subscription.downgrade_scheduled', entityType: 'Subscription', entityId: sub.id, before: { planId: sub.planId }, after: { scheduledPlanId, effectiveAt: sub.currentPeriodEnd, providerStatus: provider?.providerStatus ?? null } }
        : { actorUserId, organizationId: sub.organizationId, action: 'subscription.cancel_at_period_end', entityType: 'Subscription', entityId: sub.id, after: { currentPeriodEnd: sub.currentPeriodEnd, providerSubscriptionId: sub.providerSubscriptionId, providerStatus: provider?.providerStatus ?? null, alreadyStoppedAtProvider: provider?.alreadyStopped ?? null } });
    },
    { timeout: 30_000, maxWait: 15_000 },
  );
}

/** Grace end for a failed automatic renewal: never shortens an existing grace. */
export const graceFrom = (sub: Pick<Subscription, 'currentPeriodEnd' | 'graceUntil'>, now = new Date()) =>
  maxDate(addDays(sub.currentPeriodEnd ?? now, env.BILLING_GRACE_DAYS), sub.graceUntil);
