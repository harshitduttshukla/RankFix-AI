import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { siteAuditRepository } from '../../repositories/site-audit.repository.js';
import type { AuditCrawlConfig } from './audit.config.js';
import { CHECK_BY_TYPE } from './checks/index.js';
import type { CheckOutcome } from './run-checks.js';
import { computeScore, issuePriority } from './score.js';
import type { AuditContext, BlockedReason, PageBucket } from './types.js';

export interface IssueSummary {
  status: 'PASSED' | 'FAILED' | 'NOT_APPLICABLE' | 'ERROR';
  count: number; // affected rows, ignored excluded
  ignored: number;
  pages: number; // distinct pages, ignored excluded
  previous: number | null;
  added: number | null; // rows not in the previous audit
  removed: number | null; // previous rows that are gone
}

export interface AuditSummary {
  pageCount: number;
  issues: Record<string, IssueSummary>;
  severity: { CRITICAL: number; WARNING: number; RECOMMENDATION: number };
  failedChecks: { CRITICAL: number; WARNING: number; RECOMMENDATION: number };
  newCritical: number; // critical rows that were not in the previous audit
  pagesDiscovered: { buckets: Record<PageBucket, number>; reasons: Record<BlockedReason, number>; total: number };
  topIssues: { type: string; pages: number; count: number; priority: number }[];
}

const keyOf = (url: string, key?: string) => (key && key !== url ? key : undefined);

/** Persists check outcomes, issue rows and Pages Discovered columns, then summarizes. Safe to re-run (resume). */
export async function storeResults(audit: { id: string; organizationId: string; websiteId: string }, outcomes: CheckOutcome[], ctx: AuditContext, config: AuditCrawlConfig) {
  const ignores = new Set((await siteAuditRepository.ignoresFor(audit.websiteId)).map((i) => `${i.issueType}|${i.url}`));
  await prisma.$transaction([prisma.siteAuditIssue.deleteMany({ where: { auditId: audit.id } }), prisma.siteAuditCheck.deleteMany({ where: { auditId: audit.id } })]);

  for (const o of outcomes) {
    const meta = CHECK_BY_TYPE.get(o.type)!;
    const stored = o.affected.slice(0, config.maxIssueRowsPerCheck);
    await prisma.siteAuditCheck.create({
      data: {
        organizationId: audit.organizationId,
        auditId: audit.id,
        issueType: o.type,
        status: o.status,
        severity: o.severity,
        affectedCount: o.affected.length,
        affectedPages: new Set(o.affected.map((a) => a.url)).size,
        storedCount: stored.length,
        skipped: o.skipped.length ? { count: o.skipped.length, items: o.skipped.slice(0, config.maxSkippedPerCheck) } : Prisma.JsonNull,
        note: o.note?.slice(0, 1000) ?? null,
        extra: o.extra ? (o.extra as Prisma.InputJsonValue) : Prisma.JsonNull,
      },
    });
    for (let i = 0; i < stored.length; i += 1000) {
      await prisma.siteAuditIssue.createMany({
        data: stored.slice(i, i + 1000).map((a) => ({
          organizationId: audit.organizationId,
          auditId: audit.id,
          issueType: o.type,
          severity: meta.severity,
          difficulty: meta.difficulty,
          impact: meta.impact,
          url: a.url,
          details: { ...(a.details ?? {}), ...(keyOf(a.url, a.key) ? { _key: a.key } : {}) } as Prisma.InputJsonValue,
          ignored: ignores.has(`${o.type}|${a.url}`),
        })),
      });
    }
  }

  // Pages Discovered: bucket, reasons, incoming links and depth for every internal URL.
  const rows = [...ctx.urls.values()]
    .filter((u) => u.kind === 'page' || u.kind === 'resource')
    .map((u) => {
      const { bucket, reasons } = ctx.classify(u);
      const resolved = ctx.resolve(u.url);
      return { url: u.url, bucket, reasons, incoming: ctx.incoming.get(u.url)?.size ?? ctx.incoming.get(resolved)?.size ?? 0, depth: ctx.depth.get(u.url) ?? null };
    });
  await siteAuditRepository.setPageClassification(audit.id, rows);
  const buckets: Record<PageBucket, number> = { successful: 0, redirected: 0, broken: 0, blocked: 0 };
  const reasons: Record<BlockedReason, number> = { robots_txt: 0, meta_robots: 0, x_robots_tag: 0, canonicalised: 0, non_html: 0 };
  for (const r of rows) {
    buckets[r.bucket]++;
    if (r.bucket === 'blocked') for (const reason of r.reasons) reasons[reason]++;
  }
  return { pageCount: ctx.pages.length, pagesDiscovered: { buckets, reasons, total: rows.length } };
}

/** (Re)computes the score and summary from stored rows. Called at the end of an audit and after ignore/unignore. */
export async function summarize(auditId: string) {
  const audit = await prisma.siteAudit.findUniqueOrThrow({ where: { id: auditId }, select: { id: true, siteInfo: true, previousAuditId: true, summary: true } });
  const info = (audit.siteInfo ?? {}) as { pageCount?: number; pagesDiscovered?: AuditSummary['pagesDiscovered'] };
  const checks = await prisma.siteAuditCheck.findMany({ where: { auditId } });
  const agg = await prisma.$queryRaw<{ issueType: string; ignored: boolean; rows: bigint; urls: bigint }[]>`
    SELECT "issueType", "ignored", COUNT(*) AS rows, COUNT(DISTINCT "url") AS urls FROM "SiteAuditIssue" WHERE "auditId" = ${auditId} GROUP BY 1, 2`;
  const aggOf = (type: string, ignored: boolean) => agg.find((a) => a.issueType === type && a.ignored === ignored);

  const keys = async (id: string) => {
    const rows = await prisma.$queryRaw<{ issueType: string; k: string }[]>`
      SELECT "issueType", COALESCE("details"->>'_key', "url") AS k FROM "SiteAuditIssue" WHERE "auditId" = ${id} AND NOT "ignored"`;
    const m = new Map<string, Set<string>>();
    for (const r of rows) (m.get(r.issueType) ?? m.set(r.issueType, new Set()).get(r.issueType)!).add(r.k);
    return m;
  };
  const current = await keys(auditId);
  const prevSummary = audit.previousAuditId
    ? ((await prisma.siteAudit.findUnique({ where: { id: audit.previousAuditId }, select: { summary: true } }))?.summary as AuditSummary | null)
    : null;
  const previous = audit.previousAuditId ? await keys(audit.previousAuditId) : null;

  const pageCount = info.pageCount ?? 0;
  const issues: Record<string, IssueSummary> = {};
  const severity = { CRITICAL: 0, WARNING: 0, RECOMMENDATION: 0 };
  const failedChecks = { CRITICAL: 0, WARNING: 0, RECOMMENDATION: 0 };
  let newCritical = 0;
  const scoreInputs = [];
  const top: AuditSummary['topIssues'] = [];
  for (const c of checks) {
    const meta = CHECK_BY_TYPE.get(c.issueType);
    if (!meta) continue;
    const ignored = Number(aggOf(c.issueType, true)?.rows ?? 0);
    const count = Math.max(0, c.affectedCount - ignored);
    const storedUrls = Number(aggOf(c.issueType, false)?.urls ?? 0);
    const pages = c.storedCount < c.affectedCount && c.affectedCount > 0 ? Math.round((c.affectedPages * count) / c.affectedCount) : storedUrls;
    const status = c.status === 'FAILED' && count === 0 ? 'PASSED' : c.status;
    const cur = current.get(c.issueType) ?? new Set<string>();
    const prev = previous ? (previous.get(c.issueType) ?? new Set<string>()) : null;
    const added = prev ? [...cur].filter((k) => !prev.has(k)).length : null;
    issues[c.issueType] = {
      status,
      count,
      ignored,
      pages,
      previous: prevSummary ? (prevSummary.issues?.[c.issueType]?.count ?? 0) : null,
      added,
      removed: prev ? [...prev].filter((k) => !cur.has(k)).length : null,
    };
    if (status === 'FAILED') {
      severity[meta.severity] += count;
      failedChecks[meta.severity]++;
      if (meta.severity === 'CRITICAL' && added) newCritical += added;
      const scorePages = meta.unit === 'site' ? pageCount : pages;
      top.push({ type: c.issueType, pages: scorePages, count, priority: issuePriority(meta.impact, Math.max(scorePages, 1)) });
    }
    scoreInputs.push({ severity: meta.severity, unit: meta.unit, affectedPages: status === 'FAILED' ? Math.max(pages, 1) : 0 });
  }
  top.sort((a, b) => b.priority - a.priority);
  const score = computeScore(scoreInputs, pageCount);
  const summary: AuditSummary = {
    pageCount,
    issues,
    severity,
    failedChecks,
    newCritical,
    pagesDiscovered: info.pagesDiscovered ?? { buckets: { successful: 0, redirected: 0, broken: 0, blocked: 0 }, reasons: { robots_txt: 0, meta_robots: 0, x_robots_tag: 0, canonicalised: 0, non_html: 0 }, total: 0 },
    topIssues: top.slice(0, 5),
  };
  await prisma.siteAudit.update({ where: { id: auditId }, data: { score, summary: summary as unknown as Prisma.InputJsonValue } });
  return { score, summary };
}
