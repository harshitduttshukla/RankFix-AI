import type { OptimizationMeasurement, Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { enqueueMeasurement } from '../../queues/measurement.queue.js';
import { auditRepository } from '../../repositories/audit.repository.js';
import type { TenantContext } from '../../types/tenant.js';
import { isoDate } from '../../utils/dates.js';
import { AppError } from '../../utils/errors.js';
import { isRetryable } from '../apply/apply.service.js';
import { baselineRow, measureWindow } from '../apply/baseline.js';
import { compareWindows, planMeasurement, windowView, type Plan, type WindowMetrics } from './windows.js';

/*
 * Phase 8: post-change Search Console measurement of verified (APPLIED) runs, from stored data only. Each run gets
 * at most one POST row ((runId, kind) is unique), written once its window is final and synced; it is never updated.
 * Results are observational: they describe what Search Console recorded, not what the edit caused.
 */

type Scope = { organizationId: string; projectId: string };

export const MEASUREMENT_CAVEAT =
  'Search Console metrics move for many reasons (seasonality, ranking updates, competitors, other site changes). These numbers show what was recorded before and after the change; they do not show that the change caused the difference.';

export interface MeasurementContext {
  property: { id: string; lastSyncedDate: Date | null } | null;
  connectionUsable: boolean;
}

/** The website's currently mapped property and whether new data can still arrive. */
export async function measurementContext(scope: Scope, websiteId: string): Promise<MeasurementContext> {
  // Only the tenant keys: callers may pass a full TenantContext (role/userId must never reach a where clause).
  const property = await prisma.gSCProperty.findFirst({
    where: { organizationId: scope.organizationId, projectId: scope.projectId, websiteId, detachedAt: null },
    select: { id: true, lastSyncedDate: true, connection: { select: { revokedAt: true } } },
  });
  return { property: property && { id: property.id, lastSyncedDate: property.lastSyncedDate }, connectionUsable: Boolean(property && !property.connection.revokedAt) };
}

const metricsView = (m: WindowMetrics) => ({
  window: { start: isoDate(m.windowStart), end: isoDate(m.windowEnd) },
  clicks: m.clicks,
  impressions: m.impressions,
  ctr: m.impressions > 0 ? m.ctr : null,
  position: m.position,
  daysWithData: m.daysWithData,
  dataComplete: m.dataComplete,
});

/** Report for one run. MEASURED only when a stored POST row exists; otherwise the plan says why not (yet). */
export function measurementReport(
  run: { verifiedAt: Date | null; measurements: Pick<OptimizationMeasurement, 'kind' | 'windowStart' | 'windowEnd' | 'clicks' | 'impressions' | 'ctr' | 'position' | 'daysWithData' | 'dataComplete' | 'propertyId'>[] },
  ctx: MeasurementContext,
  now = new Date(),
) {
  const baseline = run.measurements.find((m) => m.kind === 'BASELINE') ?? null;
  const post = run.measurements.find((m) => m.kind === 'POST') ?? null;
  const plan = planMeasurement({ verifiedAt: run.verifiedAt, baseline, property: ctx.property, connectionUsable: ctx.connectionUsable, settleDays: env.MEASUREMENT_SETTLE_DAYS, now });
  const base = { baseline: baseline && metricsView(baseline), caveat: MEASUREMENT_CAVEAT };
  if (post && baseline) {
    const cmp = compareWindows(baseline, post, env.MEASUREMENT_MIN_IMPRESSIONS);
    const excluded = run.verifiedAt ? windowView({ start: new Date(baseline.windowEnd.getTime() + 86_400_000), end: new Date(post.windowStart.getTime() - 86_400_000) }) : null;
    return { status: 'MEASURED' as const, reason: null, ...base, post: metricsView(post), excluded: excluded && excluded.start <= excluded.end ? excluded : null, ...cmp };
  }
  if (plan.state === 'NOT_MEASURABLE') return { status: 'NOT_MEASURABLE' as const, reason: plan.reason, ...base, post: null, excluded: null, comparable: false, warnings: [], difference: null };
  return {
    status: 'PENDING' as const,
    reason: plan.state === 'PENDING' ? plan.reason : null,
    ...base,
    post: null,
    plannedPost: windowView(plan.post),
    readyOn: plan.state === 'PENDING' ? isoDate(plan.readyOn) : null,
    excluded: windowView(plan.excluded),
    comparable: false,
    warnings: [],
    difference: null,
  };
}

const terminal = (plan: Plan, hasPost: boolean) => hasPost || plan.state === 'NOT_MEASURABLE';

/**
 * Measures every verified run of the project whose post window is ready. Safe to run repeatedly and concurrently:
 * the POST row is inserted with skipDuplicates on the unique (runId, kind), and only the inserting worker audits.
 */
export async function runMeasurement(scope: Scope, now = new Date()) {
  const runs = await prisma.optimizationRun.findMany({
    where: { ...scope, status: 'APPLIED', verifiedAt: { not: null } },
    include: { measurements: true, opportunity: { select: { id: true, websiteId: true, status: true } } },
    orderBy: { verifiedAt: 'asc' },
    take: 2000,
  });
  const contexts = new Map<string, MeasurementContext>();
  const totals = { evaluated: runs.length, recorded: 0, pending: 0, notMeasurable: 0 };
  const opportunities = new Set<string>();

  for (const run of runs) {
    const websiteId = run.opportunity.websiteId;
    if (!contexts.has(websiteId)) contexts.set(websiteId, await measurementContext(scope, websiteId));
    const ctx = contexts.get(websiteId)!;
    opportunities.add(run.opportunity.id);
    if (run.measurements.some((m) => m.kind === 'POST')) continue;
    const baseline = run.measurements.find((m) => m.kind === 'BASELINE') ?? null;
    const plan = planMeasurement({ verifiedAt: run.verifiedAt, baseline, property: ctx.property, connectionUsable: ctx.connectionUsable, settleDays: env.MEASUREMENT_SETTLE_DAYS, now });
    if (plan.state === 'NOT_MEASURABLE') {
      totals.notMeasurable++;
      continue;
    }
    if (plan.state === 'PENDING' || !baseline?.pageUrl || !baseline.propertyId) {
      totals.pending++;
      continue;
    }
    // Same property and exact URL as the baseline; never another property's or page's rows.
    const post = await measureWindow(scope, baseline.propertyId, baseline.pageUrl, plan.post.start, plan.post.end, ctx.property!.lastSyncedDate);
    if (!post) {
      totals.pending++;
      continue;
    }
    const { count } = await prisma.optimizationMeasurement.createMany({ data: [baselineRow(scope.organizationId, run.id, post, 'POST')], skipDuplicates: true });
    if (count) {
      totals.recorded++;
      await auditRepository.record({
        ...scope,
        actorUserId: null,
        action: 'measurement.recorded',
        entityType: 'OptimizationRun',
        entityId: run.id,
        metadata: { opportunityId: run.opportunityId, runId: run.id, propertyId: post.propertyId, window: windowView(plan.post), excluded: windowView(plan.excluded), dataComplete: post.dataComplete } as Prisma.InputJsonValue,
      });
    }
  }

  for (const opportunityId of opportunities) await completeIfDone(scope, opportunityId, contexts, now);
  return totals;
}

/**
 * APPLIED → COMPLETED once nothing on the opportunity is still open (no live proposal, no unverified run) and every
 * verified run has a final measurement state (measured, or not measurable). COMPLETED is terminal, so detection may
 * later raise a new opportunity for the page.
 */
async function completeIfDone(scope: Scope, opportunityId: string, contexts: Map<string, MeasurementContext>, now: Date) {
  const opp = await prisma.optimizationOpportunity.findFirst({
    where: { id: opportunityId, ...scope, status: 'APPLIED' },
    select: { id: true, websiteId: true, proposals: { select: { status: true } }, runs: { include: { measurements: true } } },
  });
  if (!opp) return;
  if (opp.proposals.some((p) => p.status === 'AWAITING_APPROVAL' || p.status === 'APPROVED')) return;
  if (opp.runs.some((r) => r.status === 'APPLYING' || isRetryable(r))) return;
  const ctx = contexts.get(opp.websiteId) ?? (await measurementContext(scope, opp.websiteId));
  const applied = opp.runs.filter((r) => r.status === 'APPLIED');
  const done = applied.every((r) => {
    const baseline = r.measurements.find((m) => m.kind === 'BASELINE') ?? null;
    const plan = planMeasurement({ verifiedAt: r.verifiedAt, baseline, property: ctx.property, connectionUsable: ctx.connectionUsable, settleDays: env.MEASUREMENT_SETTLE_DAYS, now });
    return terminal(plan, r.measurements.some((m) => m.kind === 'POST'));
  });
  if (!applied.length || !done) return;
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.optimizationOpportunity.updateMany({ where: { id: opp.id, ...scope, status: 'APPLIED' }, data: { status: 'COMPLETED' } });
    if (count) {
      await auditRepository.record(
        { ...scope, actorUserId: null, action: 'opportunity.completed', entityType: 'OptimizationOpportunity', entityId: opp.id, metadata: { opportunityId: opp.id, runs: applied.length } },
        tx,
      );
    }
  });
}

export const measurementService = {
  /** Queues a measurement pass for the project (deduplicated per project). */
  async refresh(tenant: TenantContext) {
    try {
      await enqueueMeasurement({ organizationId: tenant.organizationId, projectId: tenant.projectId });
    } catch {
      throw new AppError('INTERNAL_ERROR', 'Could not queue the measurement; try again');
    }
    await auditRepository.record({ organizationId: tenant.organizationId, projectId: tenant.projectId, actorUserId: tenant.userId, action: 'measurement.requested', entityType: 'Project', entityId: tenant.projectId });
    return { queued: true };
  },

  /** Verified runs of the project with their measurement reports (tenant-scoped). */
  async list(tenant: TenantContext, f: { websiteId?: string; limit: number }) {
    const scope = { organizationId: tenant.organizationId, projectId: tenant.projectId };
    const runs = await prisma.optimizationRun.findMany({
      where: { ...scope, status: 'APPLIED', ...(f.websiteId ? { opportunity: { websiteId: f.websiteId } } : {}) },
      include: {
        measurements: true,
        opportunity: { select: { id: true, websiteId: true, pageUrl: true, type: true, status: true } },
        proposal: { select: { id: true, changeType: true, targetSection: true, currentValue: true, proposedValue: true } },
      },
      orderBy: { verifiedAt: 'desc' },
      take: f.limit,
    });
    const contexts = new Map<string, MeasurementContext>();
    const items = [];
    for (const r of runs) {
      if (!contexts.has(r.opportunity.websiteId)) contexts.set(r.opportunity.websiteId, await measurementContext(scope, r.opportunity.websiteId));
      items.push({
        runId: r.id,
        verifiedAt: r.verifiedAt,
        opportunity: r.opportunity,
        change: r.proposal,
        report: measurementReport(r, contexts.get(r.opportunity.websiteId)!),
      });
    }
    return { items, caveat: MEASUREMENT_CAVEAT };
  },
};
