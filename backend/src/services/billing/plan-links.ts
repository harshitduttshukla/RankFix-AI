import type { BillingInterval, PaymentMode, PlanPrice } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import type { PaymentProvider, ProviderPlan } from './provider/types.js';

/**
 * Razorpay recurring plans created in the dashboard and configured as RAZORPAY_<PLAN>_<MONTHLY|YEARLY>_PLAN_ID.
 * A configured plan is used only after it is checked against the database price; RankFix never creates a second plan
 * for a price that has one configured.
 */
export const CONFIGURED_PLAN_ENV: Record<string, Record<BillingInterval, keyof typeof env>> = {
  basic: { MONTH: 'RAZORPAY_BASIC_MONTHLY_PLAN_ID', YEAR: 'RAZORPAY_BASIC_YEARLY_PLAN_ID' },
  pro: { MONTH: 'RAZORPAY_PRO_MONTHLY_PLAN_ID', YEAR: 'RAZORPAY_PRO_YEARLY_PLAN_ID' },
  agency: { MONTH: 'RAZORPAY_AGENCY_MONTHLY_PLAN_ID', YEAR: 'RAZORPAY_AGENCY_YEARLY_PLAN_ID' },
};

export function configuredPlanId(planId: string, interval: BillingInterval): { envName: string; id: string | undefined } | null {
  const name = CONFIGURED_PLAN_ENV[planId]?.[interval];
  if (!name) return null;
  return { envName: name, id: env[name] as string | undefined };
}

/** Why a Razorpay plan can't be used for a price; empty when it matches exactly. */
export function planMismatches(price: Pick<PlanPrice, 'amountMinor' | 'currency' | 'interval'>, remote: ProviderPlan): string[] {
  const issues: string[] = [];
  const period = price.interval === 'YEAR' ? 'yearly' : 'monthly';
  if (remote.amountMinor !== price.amountMinor) issues.push(`amount is ${remote.amountMinor} paise, expected ${price.amountMinor}`);
  if (remote.currency !== price.currency) issues.push(`currency is ${remote.currency}, expected ${price.currency}`);
  if (remote.period !== period) issues.push(`period is ${remote.period}, expected ${period}`);
  if (remote.interval !== 1) issues.push(`interval is ${remote.interval}, expected 1`);
  return issues;
}

export interface PlanLinkResult {
  planId: string;
  interval: BillingInterval;
  priceId: string;
  amountMinor: number;
  envName: string;
  providerPlanId: string | null;
  status: 'linked' | 'already_linked' | 'would_link' | 'missing_env' | 'not_found' | 'mismatch' | 'conflict';
  issues: string[];
  remote: ProviderPlan | null;
}

/**
 * Checks every configured plan id against Razorpay and the active database price. With apply, records each matching
 * plan for the provider's mode (audited). Never creates, edits or deletes anything at Razorpay.
 */
export async function linkConfiguredPlans(provider: PaymentProvider, opts: { apply: boolean; replace?: boolean }): Promise<PlanLinkResult[]> {
  const mode = provider.mode as PaymentMode;
  const prices = await prisma.planPrice.findMany({
    where: { isActive: true, currency: 'INR', plan: { isFree: false, isActive: true } },
    include: { providerRefs: true },
    orderBy: [{ planId: 'asc' }, { interval: 'asc' }],
  });
  const out: PlanLinkResult[] = [];
  for (const price of prices) {
    const cfg = configuredPlanId(price.planId, price.interval);
    const base = { planId: price.planId, interval: price.interval, priceId: price.id, amountMinor: price.amountMinor, envName: cfg?.envName ?? '(none)', providerPlanId: cfg?.id ?? null, remote: null as ProviderPlan | null };
    if (!cfg?.id) {
      out.push({ ...base, status: 'missing_env', issues: [] });
      continue;
    }
    const remote = await provider.fetchPlan(cfg.id);
    if (!remote) {
      out.push({ ...base, status: 'not_found', issues: [`${cfg.id} does not exist in this Razorpay account (${mode.toLowerCase()} mode)`] });
      continue;
    }
    const issues = planMismatches(price, remote);
    if (issues.length) {
      out.push({ ...base, remote, status: 'mismatch', issues });
      continue;
    }
    const existing = price.providerRefs.find((r) => r.provider === provider.name && r.mode === mode);
    if (existing?.providerPlanId === cfg.id) {
      out.push({ ...base, remote, status: 'already_linked', issues: [] });
      continue;
    }
    if (existing && !opts.replace) {
      out.push({ ...base, remote, status: 'conflict', issues: [`price is already linked to ${existing.providerPlanId}; pass --replace to switch`] });
      continue;
    }
    if (!opts.apply) {
      out.push({ ...base, remote, status: 'would_link', issues: [] });
      continue;
    }
    await prisma.$transaction(async (tx) => {
      if (existing) await tx.planPriceProviderRef.delete({ where: { id: existing.id } });
      await tx.planPriceProviderRef.create({ data: { priceId: price.id, provider: provider.name, mode, providerPlanId: cfg.id! } });
      await tx.billingAuditLog.create({
        data: { action: 'provider_plan.linked', entityType: 'PlanPrice', entityId: price.id, before: existing ? { providerPlanId: existing.providerPlanId } : undefined, after: { provider: provider.name, mode, providerPlanId: cfg.id, source: cfg.envName } },
      });
    });
    out.push({ ...base, remote, status: 'linked', issues: [] });
  }
  return out;
}
