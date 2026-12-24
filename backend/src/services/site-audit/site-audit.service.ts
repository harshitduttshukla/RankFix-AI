import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { capFor, getEntitlements } from '../billing/entitlements.js';
import { consumeUsage, oneOffKey, releaseUsage } from '../billing/usage.js';
import { enqueueSiteAudit, removeQueuedSiteAudit } from '../../queues/site-audit.queue.js';
import { auditRepository } from '../../repositories/audit.repository.js';
import { siteAuditRepository } from '../../repositories/site-audit.repository.js';
import type { TenantContext } from '../../types/tenant.js';
import { AppError, notFound } from '../../utils/errors.js';
import { isSameSite } from '../../utils/url.js';
import { auditCrawlConfig } from './audit.config.js';
import { normalizeAuditUrl } from './audit-url.js';
import { CHECK_BY_TYPE, CHECKS, checkMeta } from './checks/index.js';
import { toCsv } from './csv.js';
import { buildFixGuide } from './fix-guide.js';
import { summarize, type AuditSummary } from './results.js';
import { scoreBand } from './score.js';

export interface StartAuditInput {
  mode?: 'site' | 'single';
  url?: string;
  maxPages?: number;
}

export interface SettingsInput {
  maxPages: number;
  includePatterns: string[];
  excludePatterns: string[];
  respectRobots: boolean;
  device: 'desktop' | 'mobile';
  ignoreParams: boolean;
  speedTest: boolean;
  speedSampleSize: number;
}

export interface IssuesQuery {
  type?: string;
  severity?: 'CRITICAL' | 'WARNING' | 'RECOMMENDATION';
  q?: string;
  page?: number;
  pageSize?: number;
  ignored?: 'exclude' | 'include' | 'only';
  grouped?: boolean;
}

export interface PagesQuery {
  bucket?: 'successful' | 'redirected' | 'broken' | 'blocked';
  reason?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

const usageKey = (auditId: string) => `site_audit:${auditId}`;

/** Pages one audit may crawl for this organization: the plan cap, never above the server ceiling. */
async function pageCap(tenant: TenantContext) {
  const ent = await getEntitlements(tenant.organizationId);
  return { ent, cap: Math.min(env.AUDIT_MAX_PAGES, capFor(ent, 'audit_max_pages')) };
}

async function chargeExport(tenant: TenantContext) {
  const ent = await getEntitlements(tenant.organizationId);
  await prisma.$transaction((tx) => consumeUsage(tx, ent, 'exports', { idempotencyKey: oneOffKey('export'), refType: 'SiteAuditExport' }));
}

const DEFAULT_SETTINGS = (): SettingsInput => ({
  maxPages: Math.min(500, env.AUDIT_MAX_PAGES),
  includePatterns: [],
  excludePatterns: [],
  respectRobots: true,
  device: 'desktop',
  ignoreParams: false,
  speedTest: true,
  speedSampleSize: Math.min(20, env.AUDIT_SPEED_MAX_SAMPLE),
});

export const BLOCKED_REASON_LABELS: Record<string, string> = {
  robots_txt: 'Blocked (robots.txt)',
  meta_robots: 'Blocked (Robots Meta Tag)',
  x_robots_tag: 'Blocked (X-Robots-Tag header)',
  canonicalised: 'Canonicalised to another URL',
  non_html: 'Non-HTML',
};

async function mustGet(tenant: TenantContext, websiteId: string, auditId: string) {
  const audit = await siteAuditRepository.get(tenant, websiteId, auditId);
  if (!audit) throw notFound('Audit');
  return audit;
}

function issueWhere(auditId: string, q: IssuesQuery): Prisma.SiteAuditIssueWhereInput {
  return {
    auditId,
    ...(q.type ? { issueType: q.type } : {}),
    ...(q.severity ? { severity: q.severity } : {}),
    ...(q.q ? { url: { contains: q.q, mode: 'insensitive' as const } } : {}),
    ...(q.ignored === 'only' ? { ignored: true } : q.ignored === 'include' ? {} : { ignored: false }),
  };
}

export const siteAuditService = {
  async getSettings(tenant: TenantContext, websiteId: string) {
    const s = await siteAuditRepository.getSettings(websiteId);
    const base = DEFAULT_SETTINGS();
    return {
      settings: s
        ? { maxPages: s.maxPages, includePatterns: s.includePatterns, excludePatterns: s.excludePatterns, respectRobots: s.respectRobots, device: s.device as SettingsInput['device'], ignoreParams: s.ignoreParams, speedTest: s.speedTest, speedSampleSize: s.speedSampleSize }
        : base,
      limits: { maxPages: (await pageCap(tenant)).cap, maxSpeedSample: env.AUDIT_SPEED_MAX_SAMPLE },
    };
  },

  async saveSettings(tenant: TenantContext, websiteId: string, input: SettingsInput) {
    const { cap } = await pageCap(tenant);
    if (input.maxPages > cap) throw new AppError('PLAN_LIMIT_REACHED', `Your plan allows up to ${cap} pages per audit`, { feature: 'audit_max_pages', limit: cap });
    if (input.speedSampleSize > env.AUDIT_SPEED_MAX_SAMPLE) throw new AppError('VALIDATION_ERROR', `Speed sample is limited to ${env.AUDIT_SPEED_MAX_SAMPLE} pages`);
    await siteAuditRepository.upsertSettings(tenant, websiteId, input);
    return this.getSettings(tenant, websiteId);
  },

  async start(tenant: TenantContext, websiteId: string, input: StartAuditInput) {
    const website = await prisma.website.findFirst({ where: { id: websiteId, organizationId: tenant.organizationId, projectId: tenant.projectId }, select: { hostname: true } });
    if (!website) throw notFound('Website');
    const mode = input.mode ?? 'site';
    let targetUrl: string | null = null;
    if (mode === 'single') {
      targetUrl = input.url ? normalizeAuditUrl(input.url) : null;
      if (!targetUrl || !isSameSite(targetUrl, website.hostname)) throw new AppError('VALIDATION_ERROR', 'Single-page audits need a URL on this website');
    }
    const { settings } = await this.getSettings(tenant, websiteId);
    const { ent, cap } = await pageCap(tenant);
    const maxPages = Math.min(input.maxPages ?? settings.maxPages, cap);
    const c = auditCrawlConfig();
    const snapshot = {
      maxPages,
      includePatterns: settings.includePatterns,
      excludePatterns: settings.excludePatterns,
      respectRobots: settings.respectRobots,
      device: settings.device,
      ignoreParams: settings.ignoreParams,
      speedSampleSize: settings.speedTest ? (mode === 'single' ? 1 : settings.speedSampleSize) : 0,
      userAgent: c.userAgent,
      concurrency: c.concurrency,
      delayMs: c.delayMs,
      requestTimeoutMs: c.requestTimeoutMs,
    } satisfies Prisma.InputJsonObject;

    const audit = await prisma.$transaction(
      async (tx) => {
        const active = await siteAuditRepository.findActive(tenant, websiteId, tx);
        if (active) throw new AppError('CONFLICT', 'An audit is already running for this website', { auditId: active.id });
        const created = await siteAuditRepository.create(tenant, websiteId, { mode, targetUrl, config: snapshot }, tx);
        await consumeUsage(tx, ent, 'site_audits', { idempotencyKey: usageKey(created.id), refType: 'SiteAudit', refId: created.id });
        await auditRepository.record(
          { organizationId: tenant.organizationId, projectId: tenant.projectId, actorUserId: tenant.userId, action: 'site_audit.requested', entityType: 'SiteAudit', entityId: created.id, metadata: { mode, targetUrl } },
          tx,
        );
        return created;
      },
      { isolationLevel: 'Serializable' },
    );
    try {
      await enqueueSiteAudit(audit.id);
    } catch (err) {
      await siteAuditRepository.transition(audit.id, ['PENDING'], { status: 'FAILED', completedAt: new Date() });
      await releaseUsage(usageKey(audit.id));
      throw err;
    }
    return audit;
  },

  async list(tenant: TenantContext, websiteId: string) {
    return { items: await siteAuditRepository.list(tenant, websiteId) };
  },

  /** Overview: score + band, counters, Pages Discovered, top issues, every check with its change vs the last audit. */
  async get(tenant: TenantContext, websiteId: string, auditId: string) {
    const audit = await mustGet(tenant, websiteId, auditId);
    const summary = audit.summary as AuditSummary | null;
    const checkRows = await prisma.siteAuditCheck.findMany({ where: { auditId }, select: { issueType: true, status: true, note: true, skipped: true, extra: true } });
    const rowByType = new Map(checkRows.map((r) => [r.issueType, r]));
    const checks = CHECKS.map((c) => {
      const row = rowByType.get(c.type);
      const s = summary?.issues[c.type];
      return {
        ...checkMeta(c),
        status: s?.status ?? row?.status ?? null,
        count: s?.count ?? 0,
        pages: s?.pages ?? 0,
        ignored: s?.ignored ?? 0,
        previous: s?.previous ?? null,
        added: s?.added ?? null,
        removed: s?.removed ?? null,
        note: row?.note ?? null,
        skippedCount: (row?.skipped as { count?: number } | null)?.count ?? 0,
        handledByCanonical: ((row?.extra as { handledByCanonical?: unknown[] } | null)?.handledByCanonical ?? []).length,
      };
    });
    const history = (await siteAuditRepository.list(tenant, websiteId, 20)).filter((a) => a.score !== null && a.mode === audit.mode).reverse();
    const info = audit.siteInfo as { limits?: unknown; robots?: unknown; sitemap?: unknown; ssl?: unknown } | null;
    return {
      audit: { ...audit, siteInfo: undefined, summary: undefined },
      band: audit.score !== null ? scoreBand(audit.score) : null,
      counters: summary
        ? {
            pagesCrawled: audit.pagesCrawled,
            critical: summary.severity.CRITICAL,
            warnings: summary.severity.WARNING,
            recommendations: summary.severity.RECOMMENDATION,
            blocked: summary.pagesDiscovered.buckets.blocked,
            redirects: summary.pagesDiscovered.buckets.redirected,
            broken: summary.pagesDiscovered.buckets.broken,
            newCritical: summary.newCritical,
          }
        : null,
      pagesDiscovered: summary?.pagesDiscovered ?? null,
      topIssues: (summary?.topIssues ?? []).map((t) => {
        const c = CHECK_BY_TYPE.get(t.type)!;
        return { ...t, label: c.label, unit: c.unit, severity: c.severity, difficulty: c.difficulty, impact: c.impact };
      }),
      checks,
      history: history.map((h) => ({ id: h.id, score: h.score, createdAt: h.createdAt })),
      site: info ? { limits: info.limits, robots: info.robots, sitemap: info.sitemap, ssl: info.ssl } : null,
      speed: audit.speedSummary,
      reasonLabels: BLOCKED_REASON_LABELS,
    };
  },

  async issues(tenant: TenantContext, websiteId: string, auditId: string, q: IssuesQuery) {
    await mustGet(tenant, websiteId, auditId);
    const meta = q.type ? CHECK_BY_TYPE.get(q.type) : undefined;
    if (q.type && !meta) throw new AppError('VALIDATION_ERROR', `Unknown issue type ${q.type}`);
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;
    const where = issueWhere(auditId, q);
    const select = { id: true, issueType: true, url: true, details: true, ignored: true, severity: true, difficulty: true, impact: true } as const;
    const check = meta ? await prisma.siteAuditCheck.findUnique({ where: { auditId_issueType: { auditId, issueType: meta.type } }, select: { affectedCount: true, storedCount: true, note: true, skipped: true, extra: true } }) : null;
    const base = {
      check: meta ? { ...checkMeta(meta), note: check?.note ?? null, truncated: check ? check.storedCount < check.affectedCount : false, skipped: check?.skipped ?? null, handledByCanonical: (check?.extra as { handledByCanonical?: unknown[] } | null)?.handledByCanonical ?? [] } : null,
    };

    if (q.grouped && meta?.groupBy) {
      const rows = await prisma.siteAuditIssue.findMany({ where, select, orderBy: { url: 'asc' }, take: 10_000 });
      const groups = new Map<string, { key: string; label: string; rows: typeof rows }>();
      for (const r of rows) {
        const d = (r.details ?? {}) as Record<string, unknown>;
        const key = String(d.groupKey ?? d[meta.groupBy.field] ?? r.url);
        const g = groups.get(key) ?? { key, label: String(d[meta.groupBy.field] ?? key), rows: [] };
        g.rows.push(r);
        groups.set(key, g);
      }
      const sorted = [...groups.values()].sort((a, b) => b.rows.length - a.rows.length);
      return {
        ...base,
        grouped: true,
        totalRows: rows.length,
        totalGroups: sorted.length,
        page,
        pageSize,
        groups: sorted.slice((page - 1) * pageSize, page * pageSize).map((g) => ({ key: g.key, label: g.label, count: g.rows.length, items: g.rows })),
      };
    }

    const [total, items] = await Promise.all([
      prisma.siteAuditIssue.count({ where }),
      prisma.siteAuditIssue.findMany({ where, select, orderBy: [{ severity: 'asc' }, { issueType: 'asc' }, { url: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    return { ...base, grouped: false, total, page, pageSize, items };
  },

  async fixGuide(tenant: TenantContext, websiteId: string, auditId: string, issueId: string) {
    await mustGet(tenant, websiteId, auditId);
    const issue = await prisma.siteAuditIssue.findFirst({ where: { id: issueId, auditId } });
    if (!issue) throw notFound('Issue');
    const meta = CHECK_BY_TYPE.get(issue.issueType);
    if (!meta) throw notFound('Issue type');
    return { explanation: meta.explanation, ...buildFixGuide(meta, issue.url, (issue.details ?? {}) as Record<string, unknown>) };
  },

  async exportIssues(tenant: TenantContext, websiteId: string, auditId: string, q: { type?: string; ids?: string[]; includeIgnored?: boolean }) {
    await mustGet(tenant, websiteId, auditId);
    await chargeExport(tenant);
    const rows = await prisma.siteAuditIssue.findMany({
      where: { auditId, ...(q.type ? { issueType: q.type } : {}), ...(q.ids?.length ? { id: { in: q.ids } } : {}), ...(q.includeIgnored ? {} : { ignored: false }) },
      orderBy: [{ severity: 'asc' }, { issueType: 'asc' }, { url: 'asc' }],
      take: 200_000,
    });
    const meta = q.type ? CHECK_BY_TYPE.get(q.type) : undefined;
    if (meta) {
      return toCsv(
        ['url', ...meta.columns.map((c) => c.label), 'severity', 'difficulty', 'impact', 'ignored'],
        rows.map((r) => {
          const d = (r.details ?? {}) as Record<string, unknown>;
          return [r.url, ...meta.columns.map((c) => d[c.key]), r.severity, r.difficulty, r.impact, r.ignored ? 'yes' : ''];
        }),
      );
    }
    return toCsv(
      ['issue_type', 'issue', 'severity', 'difficulty', 'impact', 'url', 'details', 'ignored'],
      rows.map((r) => {
        const c = CHECK_BY_TYPE.get(r.issueType);
        const d = (r.details ?? {}) as Record<string, unknown>;
        const detail = c ? c.columns.map((col) => (d[col.key] !== undefined && d[col.key] !== null ? `${col.label}: ${Array.isArray(d[col.key]) ? (d[col.key] as unknown[]).join(' | ') : String(d[col.key])}` : null)).filter(Boolean).join('; ') : JSON.stringify(d);
        return [r.issueType, c ? `${c.unit === 'site' ? 'Site' : c.unit} ${c.label}` : r.issueType, r.severity, r.difficulty, r.impact, r.url, detail, r.ignored ? 'yes' : ''];
      }),
    );
  },

  async pages(tenant: TenantContext, websiteId: string, auditId: string, q: PagesQuery) {
    await mustGet(tenant, websiteId, auditId);
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 50;
    const where: Prisma.SiteAuditPageWhereInput = {
      auditId,
      bucket: q.bucket ? q.bucket : { not: null },
      ...(q.reason ? { blockedReasons: { has: q.reason } } : {}),
      ...(q.q ? { OR: [{ url: { contains: q.q, mode: 'insensitive' } }, { title: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const [total, rows, counts] = await Promise.all([
      prisma.siteAuditPage.count({ where }),
      prisma.siteAuditPage.findMany({
        where,
        orderBy: [{ incomingLinks: 'desc' }, { url: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { id: true, url: true, kind: true, statusCode: true, finalStatus: true, finalUrl: true, errorCode: true, bucket: true, blockedReasons: true, title: true, wordCount: true, loadMs: true, incomingLinks: true, depth: true },
      }),
      prisma.siteAuditPage.groupBy({ by: ['bucket'], where: { auditId, bucket: { not: null } }, _count: true }),
    ]);
    return {
      total,
      page,
      pageSize,
      counts: Object.fromEntries(counts.map((c) => [c.bucket, c._count])),
      reasonLabels: BLOCKED_REASON_LABELS,
      items: rows.map((r) => ({ ...r, status: r.statusCode ?? r.errorCode, reasons: r.blockedReasons.map((x) => BLOCKED_REASON_LABELS[x] ?? x) })),
    };
  },

  async exportPages(tenant: TenantContext, websiteId: string, auditId: string, q: PagesQuery) {
    await mustGet(tenant, websiteId, auditId);
    await chargeExport(tenant);
    const all = await this.pages(tenant, websiteId, auditId, { ...q, page: 1, pageSize: 100_000 });
    return toCsv(
      ['url', 'status', 'bucket', 'indexability', 'title', 'word_count', 'load_ms', 'incoming_links', 'depth'],
      all.items.map((r) => [r.url, r.status, r.bucket, r.reasons.join('; ') || (r.bucket === 'successful' ? 'Indexable' : ''), r.title, r.wordCount, r.loadMs, r.incomingLinks, r.depth]),
    );
  },

  async speed(tenant: TenantContext, websiteId: string, auditId: string) {
    const audit = await mustGet(tenant, websiteId, auditId);
    const items = await prisma.siteAuditSpeed.findMany({ where: { auditId }, orderBy: [{ url: 'asc' }, { device: 'asc' }] });
    return { summary: audit.speedSummary, items };
  },

  async cancel(tenant: TenantContext, websiteId: string, auditId: string) {
    const audit = await mustGet(tenant, websiteId, auditId);
    if (audit.status === 'PENDING') {
      await removeQueuedSiteAudit(auditId);
      await siteAuditRepository.transition(auditId, ['PENDING'], { status: 'CANCELLED', cancelRequestedAt: new Date(), completedAt: new Date() });
      await releaseUsage(usageKey(auditId)); // never started: the audit doesn't count
    } else if (audit.status === 'RUNNING') {
      await siteAuditRepository.transition(auditId, ['RUNNING'], { cancelRequestedAt: new Date() });
    } else {
      throw new AppError('INVALID_STATE_TRANSITION', `Audit is already ${audit.status.toLowerCase()}`);
    }
    await auditRepository.record({ organizationId: tenant.organizationId, projectId: tenant.projectId, actorUserId: tenant.userId, action: 'site_audit.cancel_requested', entityType: 'SiteAudit', entityId: auditId });
    return mustGet(tenant, websiteId, auditId);
  },

  /** Ignore (or un-ignore) URLs for one issue type: applies to this audit now and to every future audit of the website. */
  async setIgnored(tenant: TenantContext, websiteId: string, auditId: string, input: { issueType: string; urls: string[] }, ignored: boolean) {
    const audit = await mustGet(tenant, websiteId, auditId);
    if (!CHECK_BY_TYPE.has(input.issueType)) throw new AppError('VALIDATION_ERROR', `Unknown issue type ${input.issueType}`);
    if (audit.status !== 'COMPLETED' && audit.status !== 'PARTIAL') throw new AppError('INVALID_STATE_TRANSITION', 'Wait for the audit to finish');
    const urls = [...new Set(input.urls)];
    await prisma.$transaction(async (tx) => {
      if (ignored) {
        await tx.siteAuditIgnore.createMany({
          data: urls.map((url) => ({ organizationId: tenant.organizationId, projectId: tenant.projectId, websiteId, issueType: input.issueType, url, createdById: tenant.userId })),
          skipDuplicates: true,
        });
      } else {
        await tx.siteAuditIgnore.deleteMany({ where: { websiteId, issueType: input.issueType, url: { in: urls } } });
      }
      await tx.siteAuditIssue.updateMany({ where: { auditId, issueType: input.issueType, url: { in: urls } }, data: { ignored } });
      await auditRepository.record(
        { organizationId: tenant.organizationId, projectId: tenant.projectId, actorUserId: tenant.userId, action: ignored ? 'site_audit.ignore' : 'site_audit.unignore', entityType: 'SiteAudit', entityId: auditId, metadata: { issueType: input.issueType, count: urls.length } },
        tx,
      );
    });
    const { score, summary } = await summarize(auditId);
    return { score, band: scoreBand(score), issue: summary.issues[input.issueType] };
  },
};
