import type { BillingInterval, Feature, Plan, PlanFeature, PlanPrice } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import type { Db } from '../../repositories/types.js';
import { aiFeaturesEnabled, BILLING_CURRENCY } from './config.js';

export type FeatureKey =
  | 'free_page_check'
  | 'projects'
  | 'websites'
  | 'site_audits'
  | 'audit_max_pages'
  | 'content_crawls'
  | 'crawl_max_pages'
  | 'gsc_syncs'
  | 'gsc_history_days'
  | 'opportunity_scans'
  | 'exports'
  | 'ai_requests';

export const FREE_PLAN_ID = 'free';

/** Server-wide ceilings a plan cap can't exceed (the operator's capacity, from env). */
export function serverCeiling(key: string): number | null {
  if (key === 'audit_max_pages') return env.AUDIT_MAX_PAGES;
  if (key === 'crawl_max_pages') return env.CRAWLER_MAX_PAGES;
  if (key === 'gsc_history_days') return 480; // Search Console keeps 16 months
  return null;
}

export interface CatalogPlan extends Plan {
  prices: PlanPrice[];
  features: (PlanFeature & { feature: Feature })[];
}

export async function loadCatalog(db: Db = prisma): Promise<CatalogPlan[]> {
  return db.plan.findMany({
    orderBy: { sortOrder: 'asc' },
    include: { prices: { where: { isActive: true }, orderBy: { interval: 'asc' } }, features: { include: { feature: true } } },
  });
}

export async function loadPlan(planId: string, db: Db = prisma): Promise<CatalogPlan | null> {
  return db.plan.findUnique({
    where: { id: planId },
    include: { prices: { where: { isActive: true } }, features: { include: { feature: true } } },
  });
}

export function activePrice(plan: CatalogPlan, interval: BillingInterval) {
  return plan.prices.find((p) => p.isActive && p.interval === interval && p.currency === BILLING_CURRENCY) ?? null;
}

/**
 * The one rule for whether a feature may be used at all, on any plan:
 * enabled globally, enabled for the plan, and for AI also production-ready, switched on by the operator and never on a free plan.
 */
export function featureUsable(plan: Pick<Plan, 'isFree'>, pf: Pick<PlanFeature, 'enabled' | 'limit'>, f: Pick<Feature, 'isAi' | 'isEnabled' | 'isProductionReady'>) {
  if (!f.isEnabled || !pf.enabled) return false;
  if (f.isAi) {
    if (plan.isFree) return false;
    if (!aiFeaturesEnabled() || !f.isProductionReady) return false;
    if ((pf.limit ?? 0) <= 0) return false;
  }
  return true;
}

/** Shown on the pricing page only if usable, public and production-ready; AI also needs the global switch. */
export function featurePubliclyListed(f: Pick<Feature, 'isAi' | 'isEnabled' | 'isProductionReady' | 'isPublic'>) {
  if (!f.isEnabled || !f.isPublic || !f.isProductionReady) return false;
  if (f.isAi && !aiFeaturesEnabled()) return false;
  return true;
}

/** Effective allowance: the plan value, never above the server ceiling. */
export function effectiveLimit(key: string, limit: number | null) {
  if (limit == null) return null;
  const ceiling = serverCeiling(key);
  return ceiling == null ? limit : Math.min(limit, ceiling);
}

/** Public catalogue for the pricing page: only listed features, effective limits, active INR prices. */
export async function publicCatalog(db: Db = prisma) {
  const plans = (await loadCatalog(db)).filter((p) => p.isPublic && p.isActive);
  const features = (await db.feature.findMany({ orderBy: { sortOrder: 'asc' } })).filter(featurePubliclyListed);
  return {
    currency: BILLING_CURRENCY,
    features: features.map((f) => ({ key: f.key, name: f.name, description: f.description, kind: f.kind, unit: f.unit, resetInterval: f.resetInterval })),
    plans: plans.map((p) => {
      const monthly = activePrice(p, 'MONTH');
      const yearly = activePrice(p, 'YEAR');
      return {
        id: p.id,
        name: p.name,
        tagline: p.tagline,
        description: p.description,
        isFree: p.isFree,
        highlighted: p.highlighted,
        prices: {
          MONTH: monthly ? { priceId: monthly.id, amountMinor: monthly.amountMinor, currency: monthly.currency } : null,
          YEAR: yearly ? { priceId: yearly.id, amountMinor: yearly.amountMinor, currency: yearly.currency } : null,
        },
        features: Object.fromEntries(
          features.map((f) => {
            const pf = p.features.find((x) => x.featureKey === f.key);
            const usable = pf ? featureUsable(p, pf, f) : false;
            return [f.key, { included: usable, limit: usable ? effectiveLimit(f.key, pf!.limit) : null }];
          }),
        ),
      };
    }),
  };
}
