import type { Prisma, Subscription } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { logger } from '../../utils/logger.js';
import { applySubscriptionCharge, billingAudit } from './billing.service.js';
import { ProviderError, type PaymentProvider, type ProviderInvoice, type ProviderPayment, type ProviderSubscription } from './provider/types.js';

/*
 * Recovers automatic-renewal charges whose checkout confirmation and webhook never reached us (browser closed, webhook
 * rejected or lost). Everything here is read from Razorpay with our own credentials, keyed by the subscription id we
 * stored when we created it; nothing the browser sends is trusted.
 *
 * A charge is applied only when ALL of these hold:
 *  - the subscription is ours: same provider and payment mode, created by us for this organization (notes), on the
 *    provider plan linked to the price we sold;
 *  - the invoice belongs to this subscription and is paid in full;
 *  - its payment is captured, not refunded, and has exactly the price and currency we sold;
 *  - the payment is not already recorded (on this or any other subscription).
 * "The subscription is active at Razorpay" is never enough on its own. Charges go through applySubscriptionCharge, the
 * same row-locked, idempotent path the webhook uses, so verify, webhook and reconciliation can race safely.
 */

export interface ReconcileCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface PlannedCharge {
  invoiceId: string;
  payment: ProviderPayment;
  periodStart: Date;
  periodEnd: Date;
}

export interface SubscriptionReconcilePlan {
  subscription: Subscription;
  providerSubscription: ProviderSubscription | null;
  invoices: ProviderInvoice[];
  checks: ReconcileCheck[];
  /** Every ownership check passed, so the charges below may be applied. */
  eligible: boolean;
  /** Verified captured charges not yet recorded, oldest first. */
  charges: PlannedCharge[];
  alreadyRecorded: { invoiceId: string; paymentId: string }[];
  skipped: { invoiceId: string; paymentId: string | null; reason: string }[];
}

export type ReconcileStatus = 'active' | 'unpaid' | 'ineligible' | 'not_current';

export interface SubscriptionReconcileResult {
  plan: SubscriptionReconcilePlan;
  applied: { invoiceId: string; paymentId: string; result: string }[];
  status: ReconcileStatus;
}

const check = (checks: ReconcileCheck[], name: string, ok: boolean, detail: string) => {
  checks.push({ name, ok, detail });
  return ok;
};

/** Reads Razorpay and our database and works out what reconciliation would do. Changes nothing. */
export async function planSubscriptionReconciliation(sub: Subscription, provider: PaymentProvider): Promise<SubscriptionReconcilePlan> {
  const checks: ReconcileCheck[] = [];
  const plan: SubscriptionReconcilePlan = { subscription: sub, providerSubscription: null, invoices: [], checks, eligible: false, charges: [], alreadyRecorded: [], skipped: [] };
  const sid = sub.providerSubscriptionId;

  let ok = check(checks, 'provider subscription id', Boolean(sid), sid ?? 'missing');
  ok = check(checks, 'provider', sub.provider === provider.name, `${sub.provider ?? 'none'} (configured: ${provider.name})`) && ok;
  ok = check(checks, 'payment mode', sub.mode === provider.mode, `${sub.mode ?? 'none'} (configured: ${provider.mode})`) && ok;
  ok = check(checks, 'automatic renewal purchase', sub.renewalMode === 'AUTO' && sub.source === 'PURCHASE', `${sub.renewalMode} / ${sub.source}`) && ok;
  ok = check(checks, 'price snapshot', Boolean(sub.amountMinor && sub.currency && sub.priceId), `${sub.amountMinor ?? '?'} ${sub.currency ?? '?'} (${sub.priceId ?? 'no price'})`) && ok;
  if (!ok || !sid) return plan;

  const ref = await prisma.planPriceProviderRef.findUnique({ where: { priceId_provider_mode: { priceId: sub.priceId!, provider: provider.name, mode: provider.mode } } });
  const ps = await provider.fetchSubscription(sid);
  plan.providerSubscription = ps;
  ok = check(checks, 'same subscription', ps.id === sid, ps.id);
  ok = check(checks, 'provider plan', Boolean(ref) && ps.planId === ref!.providerPlanId, `${ps.planId} (linked to ${sub.priceId}: ${ref?.providerPlanId ?? 'none'})`) && ok;
  ok = check(checks, 'organization', ps.notes.organization_id === sub.organizationId, `notes.organization_id ${ps.notes.organization_id === sub.organizationId ? 'matches' : `is ${ps.notes.organization_id ?? 'missing'}`}`) && ok;
  ok = check(checks, 'price', !ps.notes.price_id || ps.notes.price_id === sub.priceId, `notes.price_id ${ps.notes.price_id ?? 'missing'}`) && ok;
  plan.eligible = ok;
  if (!ok) return plan;
  if (ps.paidCount === 0) return plan; // nothing has been charged yet: no invoice to look at

  const invoices = (await provider.fetchSubscriptionInvoices(sid)).sort((a, b) => (a.billingStart?.getTime() ?? 0) - (b.billingStart?.getTime() ?? 0));
  plan.invoices = invoices;
  for (const inv of invoices) {
    const skip = (reason: string) => plan.skipped.push({ invoiceId: inv.id, paymentId: inv.paymentId, reason });
    if (inv.status !== 'paid' || !inv.paymentId) {
      skip(`invoice is ${inv.status}`);
      continue;
    }
    if (inv.subscriptionId !== sid) {
      skip(`invoice belongs to ${inv.subscriptionId ?? 'no subscription'}`);
      continue;
    }
    if (inv.amountMinor !== sub.amountMinor || inv.amountPaidMinor !== sub.amountMinor || inv.currency !== sub.currency) {
      skip(`invoice amount is ${inv.amountPaidMinor}/${inv.amountMinor} ${inv.currency}, expected ${sub.amountMinor} ${sub.currency}`);
      continue;
    }
    if (!inv.billingStart || !inv.billingEnd || inv.billingEnd <= inv.billingStart) {
      skip('invoice has no billing period');
      continue;
    }
    const recorded = await prisma.payment.findUnique({ where: { provider_providerPaymentId: { provider: provider.name, providerPaymentId: inv.paymentId } } });
    if (recorded) {
      if (recorded.subscriptionId === sub.id && recorded.periodEnd) plan.alreadyRecorded.push({ invoiceId: inv.id, paymentId: inv.paymentId });
      else skip(`payment already recorded on ${recorded.organizationId === sub.organizationId ? 'another subscription' : 'another organization'}`);
      continue;
    }
    const p = await provider.fetchPayment(inv.paymentId);
    if (p.id !== inv.paymentId || p.invoiceId !== inv.id) {
      skip(`payment is not linked to this invoice (${p.invoiceId ?? 'none'})`);
      continue;
    }
    if (p.status !== 'captured') {
      skip(`payment is ${p.status}`);
      continue;
    }
    if (p.amountRefundedMinor > 0) {
      skip(`payment has ${p.amountRefundedMinor} refunded: left for manual review`);
      continue;
    }
    if (p.amountMinor !== sub.amountMinor || p.currency !== sub.currency) {
      skip(`payment is ${p.amountMinor} ${p.currency}, expected ${sub.amountMinor} ${sub.currency}`);
      continue;
    }
    plan.charges.push({ invoiceId: inv.id, payment: p, periodStart: inv.billingStart, periodEnd: inv.billingEnd });
  }
  return plan;
}

/** Applies a plan produced by planSubscriptionReconciliation. Idempotent: a charge recorded meanwhile counts once. */
export async function applySubscriptionReconciliation(plan: SubscriptionReconcilePlan, opts: { actorUserId?: string | null; auditRefusal?: boolean } = {}): Promise<SubscriptionReconcileResult> {
  const sub = plan.subscription;
  const actorUserId = opts.actorUserId ?? null;
  const applied: SubscriptionReconcileResult['applied'] = [];
  if (!plan.eligible) {
    const failed = plan.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`);
    logger.warn({ subscriptionId: sub.id, failed }, 'Subscription reconciliation refused');
    // The periodic job would repeat this every run; only explicit runs (checkout, the command) are audited.
    if (opts.auditRefusal) await billingAudit(prisma, {
      actorUserId, organizationId: sub.organizationId, action: 'subscription.reconcile_refused', entityType: 'Subscription', entityId: sub.id,
      after: { failed } as Prisma.InputJsonValue,
    });
    return { plan, applied, status: 'ineligible' };
  }
  const ps = plan.providerSubscription!;
  for (const c of plan.charges) {
    // The invoice's own billing period, so an older missed cycle never claims the current one.
    const result = await applySubscriptionCharge(sub.providerSubscriptionId!, c.payment, { ...ps, currentStart: c.periodStart, currentEnd: c.periodEnd }, c.payment.createdAt);
    applied.push({ invoiceId: c.invoiceId, paymentId: c.payment.id, result });
    if (result === 'active') {
      await billingAudit(prisma, {
        actorUserId, organizationId: sub.organizationId, action: 'subscription.reconciled', entityType: 'Subscription', entityId: sub.id,
        after: { invoiceId: c.invoiceId, paymentId: c.payment.id, amountMinor: c.payment.amountMinor, currency: c.payment.currency, periodStart: c.periodStart, periodEnd: c.periodEnd },
      });
    }
  }
  // Unpaid invoices are normal; anything else (mismatch, refund, recorded elsewhere) is worth a look.
  if (plan.skipped.some((s) => !s.reason.startsWith('invoice is '))) {
    logger.warn({ subscriptionId: sub.id, skipped: plan.skipped }, 'Subscription reconciliation skipped some invoices');
  }
  const after = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
  const now = new Date();
  const granting = after.status === 'ACTIVE' && (!after.currentPeriodEnd || after.currentPeriodEnd > now);
  const status: ReconcileStatus = granting ? 'active' : applied.length || plan.alreadyRecorded.length ? 'not_current' : 'unpaid';
  return { plan, applied, status };
}

/** Plans and applies in one go (the maintenance job and the checkout fallback). */
export async function reconcileSubscription(sub: Subscription, provider: PaymentProvider, opts: { actorUserId?: string | null; auditRefusal?: boolean } = {}) {
  return applySubscriptionReconciliation(await planSubscriptionReconciliation(sub, provider), opts);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface ReconcileBatchReport {
  checked: number;
  reconciled: number;
  failed: number;
  /** Incomplete subscriptions confirmed unpaid at the provider this run: safe to mark abandoned. */
  checkedUnpaid: string[];
}

/**
 * The maintenance job's pass: incomplete checkouts (before they are marked abandoned) and automatic renewals whose
 * period ended without a recorded charge (before they are marked past due or expired). Bounded per run, oldest first,
 * paced, and stops at the provider's rate limit; whatever is left is picked up on the next run.
 */
export async function reconcileSubscriptions(provider: PaymentProvider, now = new Date(), opts: { limit?: number; pauseMs?: number } = {}): Promise<ReconcileBatchReport> {
  const limit = opts.limit ?? 25;
  const pauseMs = opts.pauseMs ?? 250;
  const report: ReconcileBatchReport = { checked: 0, reconciled: 0, failed: 0, checkedUnpaid: [] };
  const ours = { provider: provider.name, mode: provider.mode, providerSubscriptionId: { not: null }, renewalMode: 'AUTO' as const, source: 'PURCHASE' as const };
  const incomplete = await prisma.subscription.findMany({
    where: { ...ours, status: 'INCOMPLETE', createdAt: { lt: new Date(now.getTime() - 2 * 60_000) } },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });
  const overdue = await prisma.subscription.findMany({
    where: { ...ours, status: { in: ['ACTIVE', 'PAST_DUE'] }, cancelAtPeriodEnd: false, currentPeriodEnd: { lt: new Date(now.getTime() - 15 * 60_000) } },
    orderBy: { currentPeriodEnd: 'asc' },
    take: limit,
  });

  for (const sub of [...incomplete, ...overdue]) {
    if (report.checked) await sleep(pauseMs);
    report.checked++;
    try {
      const res = await reconcileSubscription(sub, provider);
      if (res.applied.some((a) => a.result === 'active')) report.reconciled++;
      if (sub.status === 'INCOMPLETE' && res.status !== 'active' && !res.applied.length) report.checkedUnpaid.push(sub.id);
    } catch (err) {
      report.failed++;
      logger.warn({ subscriptionId: sub.id, err: err instanceof Error ? err.message : String(err) }, 'Subscription reconciliation failed');
      if (err instanceof ProviderError && err.status === 429) break; // rate limited: try the rest next run
    }
  }
  return report;
}
