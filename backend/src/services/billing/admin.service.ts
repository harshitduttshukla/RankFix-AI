import type { BillingInterval, PaymentMode, PaymentStatus, Prisma, SubscriptionStatus, WebhookEventStatus } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { AppError, notFound } from '../../utils/errors.js';
import { billingAudit } from './billing.service.js';
import { aiFeaturesEnabled, billingStatus } from './config.js';
import { currentSubscription } from './entitlements.js';
import { addDays } from './periods.js';

/*
 * Platform-admin billing management. Every change is validated and written to BillingAuditLog with before/after values.
 * A free plan can never be given an AI feature (checked here and by a database trigger).
 */

const MAX_LIMIT = 1_000_000;

export const adminBillingService = {
  async overview() {
    const [plans, features, refs] = await Promise.all([
      prisma.plan.findMany({ orderBy: { sortOrder: 'asc' }, include: { prices: { orderBy: [{ interval: 'asc' }, { version: 'desc' }] }, features: true } }),
      prisma.feature.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.planPriceProviderRef.findMany(),
    ]);
    return { status: { ...billingStatus(), aiFeaturesEnabled: aiFeaturesEnabled() }, plans, features, providerRefs: refs };
  },

  async updatePlanFeature(actorUserId: string, planId: string, featureKey: string, input: { enabled?: boolean; limit?: number | null }) {
    const [plan, feature, existing] = await Promise.all([
      prisma.plan.findUnique({ where: { id: planId } }),
      prisma.feature.findUnique({ where: { key: featureKey } }),
      prisma.planFeature.findUnique({ where: { planId_featureKey: { planId, featureKey } } }),
    ]);
    if (!plan || !feature) throw notFound('Plan feature');
    const enabled = input.enabled ?? existing?.enabled ?? false;
    const limit = input.limit === undefined ? existing?.limit ?? null : input.limit;
    if (feature.kind === 'FLAG' && limit != null) throw new AppError('VALIDATION_ERROR', 'On/off features have no limit');
    if (feature.kind !== 'FLAG' && (limit == null || !Number.isInteger(limit) || limit < 0 || limit > MAX_LIMIT)) {
      throw new AppError('VALIDATION_ERROR', `Limit must be a whole number from 0 to ${MAX_LIMIT}. Unlimited is not allowed.`);
    }
    if (feature.isAi && plan.isFree && enabled && (limit ?? 1) > 0) throw new AppError('FORBIDDEN', 'AI features can never be enabled on the Free plan');
    const row = await prisma.planFeature.upsert({
      where: { planId_featureKey: { planId, featureKey } },
      create: { planId, featureKey, enabled, limit },
      update: { enabled, limit },
    });
    await billingAudit(prisma, { actorUserId, action: 'plan_feature.updated', entityType: 'PlanFeature', entityId: row.id, before: existing ? { enabled: existing.enabled, limit: existing.limit } : null, after: { planId, featureKey, enabled, limit } });
    return row;
  },

  async updateFeature(actorUserId: string, key: string, input: { name?: string; description?: string; isEnabled?: boolean; isPublic?: boolean; isProductionReady?: boolean }) {
    const before = await prisma.feature.findUnique({ where: { key } });
    if (!before) throw notFound('Feature');
    const after = await prisma.feature.update({ where: { key }, data: input });
    await billingAudit(prisma, {
      actorUserId, action: 'feature.updated', entityType: 'Feature', entityId: key,
      before: { name: before.name, description: before.description, isEnabled: before.isEnabled, isPublic: before.isPublic, isProductionReady: before.isProductionReady },
      after: { name: after.name, description: after.description, isEnabled: after.isEnabled, isPublic: after.isPublic, isProductionReady: after.isProductionReady },
    });
    return after;
  },

  async updatePlan(actorUserId: string, id: string, input: { name?: string; tagline?: string; description?: string; isPublic?: boolean; highlighted?: boolean }) {
    const before = await prisma.plan.findUnique({ where: { id } });
    if (!before) throw notFound('Plan');
    if (before.isFree && input.isPublic === false) throw new AppError('VALIDATION_ERROR', 'The Free plan stays public');
    const after = await prisma.plan.update({ where: { id }, data: input });
    await billingAudit(prisma, { actorUserId, action: 'plan.updated', entityType: 'Plan', entityId: id, before: { name: before.name, tagline: before.tagline, description: before.description, isPublic: before.isPublic, highlighted: before.highlighted }, after: input });
    return after;
  },

  /**
   * New price version. The old version is retired, not edited, so existing subscriptions, orders and receipts keep
   * the price they were bought at. Automatic-renewal mandates stay on their provider plan until the customer
   * re-subscribes; run the plan sync to create a provider plan for the new version.
   */
  async setPrice(actorUserId: string, input: { planId: string; interval: BillingInterval; amountMinor: number }) {
    const plan = await prisma.plan.findUnique({ where: { id: input.planId } });
    if (!plan) throw notFound('Plan');
    if (plan.isFree) throw new AppError('VALIDATION_ERROR', 'The Free plan has no price');
    if (!Number.isInteger(input.amountMinor) || input.amountMinor < 100 || input.amountMinor > 100_000_000) throw new AppError('VALIDATION_ERROR', 'Price must be in paise, from 100 (₹1) up to ₹10,00,000');
    return prisma.$transaction(async (tx) => {
      const current = await tx.planPrice.findFirst({ where: { planId: plan.id, interval: input.interval, currency: 'INR', isActive: true } });
      if (current?.amountMinor === input.amountMinor) return current;
      const last = await tx.planPrice.findFirst({ where: { planId: plan.id, interval: input.interval, currency: 'INR' }, orderBy: { version: 'desc' } });
      if (current) await tx.planPrice.update({ where: { id: current.id }, data: { isActive: false, retiredAt: new Date() } });
      const created = await tx.planPrice.create({ data: { planId: plan.id, interval: input.interval, currency: 'INR', amountMinor: input.amountMinor, version: (last?.version ?? 0) + 1 } });
      await billingAudit(tx, { actorUserId, action: 'price.changed', entityType: 'PlanPrice', entityId: created.id, before: current ? { priceId: current.id, amountMinor: current.amountMinor, version: current.version } : null, after: { planId: plan.id, interval: input.interval, amountMinor: created.amountMinor, version: created.version } });
      return created;
    });
  },

  /** Complimentary access without payment (beta testers, partners). Refused if the organization already pays. */
  async grantPromo(actorUserId: string, input: { organizationId?: string; email?: string; planId: string; days: number; note: string }) {
    let organizationId = input.organizationId;
    if (!organizationId && input.email) {
      const m = await prisma.membership.findFirst({ where: { user: { email: input.email.toLowerCase() }, role: 'OWNER' }, orderBy: { createdAt: 'asc' } });
      organizationId = m?.organizationId;
    }
    if (!organizationId || !(await prisma.organization.findUnique({ where: { id: organizationId } }))) throw notFound('Organization');
    const plan = await prisma.plan.findUnique({ where: { id: input.planId } });
    if (!plan || plan.isFree) throw new AppError('VALIDATION_ERROR', 'Choose a paid plan to grant');
    const orgId = organizationId;
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`billing:sub:${orgId}`}, 0))`;
      const current = await currentSubscription(orgId, tx);
      if (current?.source === 'PURCHASE') throw new AppError('CONFLICT', 'This organization has a paid plan; a grant would replace what they paid for');
      const now = new Date();
      await tx.subscription.updateMany({ where: { organizationId: orgId, status: { in: ['ACTIVE', 'PAST_DUE'] } }, data: { status: 'CANCELLED', endedAt: now, endedReason: 'replaced_by_grant' } });
      const sub = await tx.subscription.create({
        data: { organizationId: orgId, planId: plan.id, status: 'ACTIVE', renewalMode: 'MANUAL', source: 'PROMO', currentPeriodStart: now, currentPeriodEnd: addDays(now, input.days), note: input.note, createdById: actorUserId },
      });
      await billingAudit(tx, { actorUserId, organizationId: orgId, action: 'promo.granted', entityType: 'Subscription', entityId: sub.id, before: current ? { subscriptionId: current.id, planId: current.planId } : null, after: { planId: plan.id, days: input.days, note: input.note } });
      return sub;
    });
  },

  async revokePromo(actorUserId: string, subscriptionId: string) {
    const sub = await prisma.subscription.findUnique({ where: { id: subscriptionId } });
    if (!sub || sub.source !== 'PROMO') throw notFound('Grant');
    if (sub.status !== 'ACTIVE') throw new AppError('INVALID_STATE_TRANSITION', 'This grant has already ended');
    const after = await prisma.subscription.update({ where: { id: sub.id }, data: { status: 'CANCELLED', endedAt: new Date(), endedReason: 'grant_revoked' } });
    await billingAudit(prisma, { actorUserId, organizationId: sub.organizationId, action: 'promo.revoked', entityType: 'Subscription', entityId: sub.id });
    return after;
  },

  async subscriptions(q: { status?: SubscriptionStatus; take?: number }) {
    return prisma.subscription.findMany({
      where: q.status ? { status: q.status } : {},
      orderBy: { createdAt: 'desc' },
      take: Math.min(q.take ?? 100, 500),
      include: { organization: { select: { id: true, name: true } } },
    });
  },

  async payments(q: { status?: PaymentStatus; mode?: PaymentMode; take?: number }) {
    return prisma.payment.findMany({
      where: { ...(q.status ? { status: q.status } : {}), ...(q.mode ? { mode: q.mode } : {}) },
      orderBy: { createdAt: 'desc' },
      take: Math.min(q.take ?? 100, 500),
      include: { organization: { select: { id: true, name: true } }, refunds: true },
    });
  },

  refunds: () => prisma.refund.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }),

  async webhooks(q: { status?: WebhookEventStatus; take?: number }) {
    return prisma.webhookEvent.findMany({
      where: q.status ? { status: q.status } : {},
      orderBy: { receivedAt: 'desc' },
      take: Math.min(q.take ?? 100, 500),
      select: { id: true, provider: true, eventId: true, eventType: true, status: true, attempts: true, error: true, receivedAt: true, processedAt: true },
    });
  },

  auditLogs: (take = 200) => prisma.billingAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take: Math.min(take, 1000) }),

  /** Verified revenue: captured payments minus processed refunds, by month (UTC), per mode. Test payments are never mixed in. */
  async revenue(mode: PaymentMode) {
    const rows = await prisma.$queryRaw<{ month: Date; gross: bigint; refunded: bigint; payments: bigint }[]>`
      SELECT date_trunc('month', COALESCE("capturedAt", "createdAt")) AS month,
             SUM("amountMinor")::bigint AS gross, SUM("amountRefundedMinor")::bigint AS refunded, COUNT(*)::bigint AS payments
      FROM "Payment"
      WHERE "mode" = ${mode}::"PaymentMode" AND "status" IN ('CAPTURED', 'REFUNDED', 'PARTIALLY_REFUNDED') AND "currency" = 'INR'
      GROUP BY 1 ORDER BY 1 DESC LIMIT 24`;
    const [active, byPlan] = await Promise.all([
      prisma.subscription.count({ where: { status: { in: ['ACTIVE', 'PAST_DUE'] }, source: 'PURCHASE', mode } }),
      prisma.subscription.groupBy({ by: ['planId'], where: { status: { in: ['ACTIVE', 'PAST_DUE'] }, source: 'PURCHASE', mode }, _count: true }),
    ]);
    return {
      mode,
      currency: 'INR',
      activePaidSubscriptions: active,
      activeByPlan: Object.fromEntries(byPlan.map((b) => [b.planId, b._count])),
      months: rows.map((r) => ({ month: r.month, grossMinor: Number(r.gross), refundedMinor: Number(r.refunded), netMinor: Number(r.gross) - Number(r.refunded), payments: Number(r.payments) })),
    };
  },
};

export type AdminJson = Prisma.JsonValue;
