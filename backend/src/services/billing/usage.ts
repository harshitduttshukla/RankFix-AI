import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import type { Db } from '../../repositories/types.js';
import type { FeatureKey } from './catalog.js';
import { featureEntitlement, planLimitError, type Entitlements } from './entitlements.js';
import { usagePeriodEnd, usagePeriodStart } from './periods.js';

export interface ConsumeOptions {
  /** Makes the operation count once even if retried. Use the id of the thing created (audit id, run id). */
  idempotencyKey: string;
  amount?: number;
  refType?: string;
  refId?: string;
  now?: Date;
}

/**
 * Atomically adds usage to this month's counter, refusing to pass the limit. One conditional upsert does the check and
 * the increment, so concurrent requests can't overshoot. Run it in the same transaction that creates the job, so a
 * rejected request leaves nothing behind.
 */
export async function consumeUsage(tx: Prisma.TransactionClient, ent: Entitlements, key: FeatureKey, opts: ConsumeOptions) {
  const f = featureEntitlement(ent, key);
  const amount = opts.amount ?? 1;
  const limit = f.limit ?? 0;
  const periodStart = usagePeriodStart(opts.now);

  const existing = await tx.usageRecord.findUnique({ where: { idempotencyKey: opts.idempotencyKey } });
  if (existing) return existing; // already counted (retry)
  if (amount > limit) throw planLimitError(f, ent.plan.name);

  const rows = await tx.$queryRaw<{ used: number }[]>`
    INSERT INTO "UsageCounter" ("id", "organizationId", "featureKey", "periodStart", "used", "updatedAt")
    VALUES (${randomUUID()}, ${ent.organizationId}, ${key}, ${periodStart}, ${amount}, now())
    ON CONFLICT ("organizationId", "featureKey", "periodStart")
    DO UPDATE SET "used" = "UsageCounter"."used" + EXCLUDED."used", "updatedAt" = now()
    WHERE "UsageCounter"."used" + EXCLUDED."used" <= ${limit}
    RETURNING "used"`;
  if (!rows.length) {
    const counter = await tx.usageCounter.findUnique({ where: { organizationId_featureKey_periodStart: { organizationId: ent.organizationId, featureKey: key, periodStart } } });
    throw planLimitError(f, ent.plan.name, counter?.used);
  }
  return tx.usageRecord.create({
    data: { organizationId: ent.organizationId, featureKey: key, periodStart, amount, idempotencyKey: opts.idempotencyKey, refType: opts.refType, refId: opts.refId },
  });
}

/** Gives usage back (the job never ran: enqueue failed, cancelled before start). Safe to call twice. */
export async function releaseUsage(idempotencyKey: string, db: Db = prisma) {
  const run = async (tx: Prisma.TransactionClient) => {
    const { count } = await tx.usageRecord.updateMany({ where: { idempotencyKey, status: 'CONSUMED' }, data: { status: 'RELEASED', releasedAt: new Date() } });
    if (!count) return false;
    const rec = await tx.usageRecord.findUniqueOrThrow({ where: { idempotencyKey } });
    await tx.$executeRaw`
      UPDATE "UsageCounter" SET "used" = GREATEST("used" - ${rec.amount}, 0), "updatedAt" = now()
      WHERE "organizationId" = ${rec.organizationId} AND "featureKey" = ${rec.featureKey} AND "periodStart" = ${rec.periodStart}`;
    return true;
  };
  return '$transaction' in db ? (db as typeof prisma).$transaction(run) : run(db as Prisma.TransactionClient);
}

/** A key for operations with no natural id (exports, syncs). */
export const oneOffKey = (prefix: string) => `${prefix}:${randomUUID()}`;

/** Used and remaining allowance for every metered or counted feature. */
export async function usageSummary(ent: Entitlements, db: Db = prisma, now = new Date()) {
  const periodStart = usagePeriodStart(now);
  const [counters, projects, websites] = await Promise.all([
    db.usageCounter.findMany({ where: { organizationId: ent.organizationId, periodStart } }),
    db.project.count({ where: { organizationId: ent.organizationId } }),
    db.website.count({ where: { organizationId: ent.organizationId } }),
  ]);
  const counts: Record<string, number> = { projects, websites };
  return {
    periodStart,
    periodEnd: usagePeriodEnd(now),
    items: Object.values(ent.features)
      .filter((f) => f.kind === 'QUOTA' || f.kind === 'LIMIT')
      .map((f) => {
        const used = f.kind === 'QUOTA' ? counters.find((c) => c.featureKey === f.key)?.used ?? 0 : counts[f.key] ?? 0;
        return { key: f.key, name: f.name, kind: f.kind, unit: f.unit, resetInterval: f.resetInterval, isAi: f.isAi, usable: f.usable, limit: f.limit, used, remaining: f.limit == null ? null : Math.max(0, f.limit - used), overLimit: f.limit != null && used > f.limit };
      }),
  };
}
