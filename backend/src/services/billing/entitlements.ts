import type { FeatureKind, OrgRole, Subscription, UsageResetInterval } from '@prisma/client';
import { prisma } from '../../config/database.js';
import type { Db } from '../../repositories/types.js';
import { ROLE_RANK } from '../../types/tenant.js';
import { AppError } from '../../utils/errors.js';
import { effectiveLimit, featureUsable, FREE_PLAN_ID, loadPlan, type FeatureKey } from './catalog.js';
import { paymentMode } from './config.js';

export interface FeatureEntitlement {
  key: string;
  name: string;
  kind: FeatureKind;
  unit: string;
  resetInterval: UsageResetInterval;
  isAi: boolean;
  usable: boolean;
  /** Effective allowance (plan value capped by the server ceiling). null for FLAG features. */
  limit: number | null;
}

export interface Entitlements {
  organizationId: string;
  plan: { id: string; name: string; isFree: boolean };
  /** The subscription granting access right now, or null on the Free plan. */
  subscription: Subscription | null;
  features: Record<string, FeatureEntitlement>;
}

/**
 * The subscription that grants access now. Evaluated lazily from the stored period, so an expired period stops
 * granting access even before the maintenance job marks it EXPIRED.
 */
export async function currentSubscription(organizationId: string, db: Db = prisma, now = new Date()) {
  const sub = await db.subscription.findFirst({
    // A purchase counts only in the payment mode it was made in: a Test Mode subscription never grants paid access
    // on a server running in live mode (or the reverse). Complimentary plans carry no payment mode.
    where: { organizationId, status: { in: ['ACTIVE', 'PAST_DUE'] }, OR: [{ source: 'PROMO' }, { mode: paymentMode() }] },
    orderBy: { createdAt: 'desc' },
  });
  if (!sub) return null;
  if (sub.status === 'ACTIVE' && (sub.currentPeriodEnd == null || sub.currentPeriodEnd > now)) return sub;
  // Automatic renewal failed: access continues during the grace period while the provider retries.
  if (sub.status === 'PAST_DUE' && sub.graceUntil && sub.graceUntil > now) return sub;
  return null;
}

export async function getEntitlements(organizationId: string, db: Db = prisma, now = new Date()): Promise<Entitlements> {
  const sub = await currentSubscription(organizationId, db, now);
  const plan = (sub && (await loadPlan(sub.planId, db))) || (await loadPlan(FREE_PLAN_ID, db));
  if (!plan) throw new AppError('INTERNAL_ERROR', 'Billing catalogue is missing the free plan');
  const features: Record<string, FeatureEntitlement> = {};
  for (const pf of plan.features) {
    const f = pf.feature;
    const usable = featureUsable(plan, pf, f);
    features[f.key] = {
      key: f.key,
      name: f.name,
      kind: f.kind,
      unit: f.unit,
      resetInterval: f.resetInterval,
      isAi: f.isAi,
      usable,
      limit: usable ? effectiveLimit(f.key, pf.limit) : f.kind === 'FLAG' ? null : 0,
    };
  }
  return { organizationId, plan: { id: plan.id, name: plan.name, isFree: plan.isFree }, subscription: plan.id === FREE_PLAN_ID ? null : sub, features };
}

const UNAVAILABLE: Partial<Record<FeatureKey, string>> = {
  ai_requests: 'AI features are not available.',
};

export function featureEntitlement(ent: Entitlements, key: FeatureKey) {
  const f = ent.features[key];
  if (!f || !f.usable) {
    throw new AppError('PLAN_FEATURE_UNAVAILABLE', UNAVAILABLE[key] ?? `${f?.name ?? key} is not included in your plan.`, { feature: key, plan: ent.plan.id });
  }
  return f;
}

/** Per-operation ceiling (pages per audit, days of history). */
export function capFor(ent: Entitlements, key: FeatureKey): number {
  return featureEntitlement(ent, key).limit ?? 0;
}

/** Throws unless the organization may use AI right now (global switch, production-ready feature, paid plan that grants it). */
export async function assertAiAllowed(organizationId: string, db: Db = prisma) {
  const ent = await getEntitlements(organizationId, db);
  // Belt and braces: a free plan never reaches AI, whatever the catalogue says.
  if (ent.plan.isFree) throw new AppError('PLAN_FEATURE_UNAVAILABLE', UNAVAILABLE.ai_requests!, { feature: 'ai_requests', plan: ent.plan.id });
  featureEntitlement(ent, 'ai_requests');
  return ent;
}

export function planLimitError(f: FeatureEntitlement, planName: string, used?: number) {
  const what = f.resetInterval === 'MONTH' ? `${f.limit} ${f.unit} a month` : `${f.limit} ${f.unit}`;
  return new AppError('PLAN_LIMIT_REACHED', `Your ${planName} plan allows ${what}.`, { feature: f.key, limit: f.limit, used: used ?? null });
}

/**
 * Count-based limit (things that exist, like websites). Takes a per-organization advisory lock for the rest of the
 * transaction so two concurrent creates can't both pass the count. Must run inside a transaction.
 */
export async function enforceCountLimit(tx: Db, ent: Entitlements, key: FeatureKey, count: () => Promise<number>) {
  const f = featureEntitlement(ent, key);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`billing:${ent.organizationId}:${key}`}, 0))`;
  const used = await count();
  if (f.limit != null && used >= f.limit) throw planLimitError(f, ent.plan.name, used);
}

/** The organization a user pays for: the given one, or their first organization where they are at least ADMIN. */
export async function resolveBillingOrganization(userId: string, organizationId: string | undefined, minRole: OrgRole = 'ADMIN', db: Db = prisma) {
  const memberships = await db.membership.findMany({ where: { userId }, orderBy: { createdAt: 'asc' }, include: { organization: { select: { id: true, name: true } } } });
  const m = organizationId ? memberships.find((x) => x.organizationId === organizationId) : memberships.find((x) => ROLE_RANK[x.role] >= ROLE_RANK[minRole]) ?? memberships[0];
  if (!m) throw new AppError('NOT_FOUND', 'Organization not found');
  if (ROLE_RANK[m.role] < ROLE_RANK[minRole]) throw new AppError('FORBIDDEN', `Billing needs the ${minRole} role or higher`);
  return { organizationId: m.organizationId, organizationName: m.organization.name, role: m.role };
}
