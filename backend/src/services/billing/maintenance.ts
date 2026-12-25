import { prisma } from '../../config/database.js';
import { logger } from '../../utils/logger.js';
import { billingAudit, graceFrom, retryReplacedSubscriptionCancellations, settleOrderPayment } from './billing.service.js';
import { billingStatus } from './config.js';
import { paymentProvider } from './provider/index.js';
import { reconcileSubscriptions } from './subscription-reconcile.js';
import { retryFailedWebhooks } from './webhook.service.js';

/*
 * Periodic billing upkeep (the billing worker runs it every few minutes). Access is already evaluated lazily from the
 * stored period, so this job only tidies state, reconciles payments whose confirmation never arrived, and retries
 * failed webhooks. Safe to run repeatedly and concurrently with webhooks.
 *
 * Automatic-renewal subscriptions are reconciled with the provider BEFORE they are marked past due, expired or
 * abandoned, so a charge whose checkout confirmation and webhook were both lost still activates or renews the plan.
 */
export async function runBillingMaintenance(now = new Date(), opts: { reconcilePauseMs?: number } = {}) {
  const report = { expired: 0, pastDue: 0, graceEnded: 0, abandoned: 0, reconciled: 0, subscriptionsChecked: 0, subscriptionsReconciled: 0, subscriptionReconcileFailures: 0, replacedCancelled: 0, ordersExpired: 0, webhooksRetried: 0 };
  const provider = billingStatus().enabled ? paymentProvider() : null;

  // Paid period over, nothing renews it (manual renewal, cancelled, or a promo grant).
  const ending = await prisma.subscription.findMany({
    where: { status: 'ACTIVE', currentPeriodEnd: { lt: now }, OR: [{ renewalMode: 'MANUAL' }, { cancelAtPeriodEnd: true }, { source: 'PROMO' }] },
    take: 500,
  });
  for (const s of ending) {
    const { count } = await prisma.subscription.updateMany({ where: { id: s.id, status: 'ACTIVE' }, data: { status: 'EXPIRED', endedAt: s.currentPeriodEnd, endedReason: s.scheduledPlanId ? 'downgraded' : 'period_ended' } });
    if (count) {
      report.expired++;
      await billingAudit(prisma, { organizationId: s.organizationId, action: 'subscription.expired', entityType: 'Subscription', entityId: s.id, after: { scheduledPlanId: s.scheduledPlanId } });
    }
  }

  // Charges Razorpay collected that never reached us (checkout closed early, webhook rejected or lost).
  let checkedUnpaid: string[] = [];
  if (provider) {
    const r = await reconcileSubscriptions(provider, now, { pauseMs: opts.reconcilePauseMs });
    report.subscriptionsChecked = r.checked;
    report.subscriptionsReconciled = r.reconciled;
    report.subscriptionReconcileFailures = r.failed;
    checkedUnpaid = r.checkedUnpaid;
  }

  // Automatic renewal due but no charge seen yet: keep access during the grace period.
  const overdue = await prisma.subscription.findMany({ where: { status: 'ACTIVE', renewalMode: 'AUTO', cancelAtPeriodEnd: false, source: 'PURCHASE', currentPeriodEnd: { lt: now } }, take: 500 });
  for (const s of overdue) {
    const { count } = await prisma.subscription.updateMany({ where: { id: s.id, status: 'ACTIVE' }, data: { status: 'PAST_DUE', graceUntil: graceFrom(s, now) } });
    report.pastDue += count;
  }

  const lapsed = await prisma.subscription.findMany({ where: { status: 'PAST_DUE', OR: [{ graceUntil: null }, { graceUntil: { lt: now } }] }, take: 500 });
  for (const s of lapsed) {
    const { count } = await prisma.subscription.updateMany({ where: { id: s.id, status: 'PAST_DUE' }, data: { status: 'EXPIRED', endedAt: now, endedReason: 'renewal_failed' } });
    if (count) {
      report.graceEnded++;
      await billingAudit(prisma, { organizationId: s.organizationId, action: 'subscription.expired_after_grace', entityType: 'Subscription', entityId: s.id });
    }
  }

  // A checkout this provider could have charged is abandoned only once the provider confirmed it unpaid (above).
  const abandoned = await prisma.subscription.updateMany({
    where: {
      status: 'INCOMPLETE',
      createdAt: { lt: new Date(now.getTime() - 24 * 3_600_000) },
      ...(provider
        ? { OR: [{ providerSubscriptionId: null }, { provider: null }, { mode: null }, { provider: { not: provider.name } }, { mode: { not: provider.mode } }, { id: { in: checkedUnpaid } }] }
        : {}),
    },
    // currentPeriodEnd = when it ended: required for a non-incomplete purchase (Subscription_paid_has_price). It grants
    // nothing, since only ACTIVE and PAST_DUE subscriptions grant access.
    data: { status: 'EXPIRED', endedAt: now, endedReason: 'checkout_abandoned', currentPeriodEnd: now },
  });
  report.abandoned = abandoned.count;

  if (provider) {
    // Orders whose payment confirmation never reached us (browser closed, webhook lost).
    const open = await prisma.paymentOrder.findMany({
      where: { status: 'CREATED', mode: provider.mode, createdAt: { lt: new Date(now.getTime() - 10 * 60_000), gt: new Date(now.getTime() - 3 * 86_400_000) } },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    for (const order of open) {
      try {
        const payments = await provider.fetchOrderPayments(order.providerOrderId);
        const paid = payments.find((p) => (p.status === 'captured' || p.status === 'authorized') && p.amountMinor === order.amountMinor && p.currency === order.currency);
        if (paid) {
          const res = await settleOrderPayment(order, { ...paid, orderId: paid.orderId ?? order.providerOrderId }, provider);
          if (res.status === 'active') report.reconciled++;
        }
      } catch (err) {
        logger.warn({ orderId: order.id, err: err instanceof Error ? err.message : String(err) }, 'Order reconciliation failed');
      }
    }
    // Old subscriptions replaced by an upgrade whose cancellation at Razorpay failed at the time.
    report.replacedCancelled = await retryReplacedSubscriptionCancellations(now, { pauseMs: opts.reconcilePauseMs });
    const stale = await prisma.paymentOrder.updateMany({ where: { status: 'CREATED', expiresAt: { lt: now } }, data: { status: 'EXPIRED' } });
    report.ordersExpired = stale.count;
  }

  report.webhooksRetried = await retryFailedWebhooks();
  if (Object.values(report).some(Boolean)) logger.info({ report }, 'Billing maintenance');
  return report;
}
