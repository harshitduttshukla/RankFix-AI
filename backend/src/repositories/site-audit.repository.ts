import { Prisma, type SiteAuditStatus } from '@prisma/client';
import { prisma } from '../config/database.js';
import type { HtmlFacts, LinkFact, UrlFact } from '../services/site-audit/types.js';
import type { TenantContext } from '../types/tenant.js';
import type { Db } from './types.js';

type Scope = Pick<TenantContext, 'organizationId' | 'projectId'>;
const t = (s: Scope) => ({ organizationId: s.organizationId, projectId: s.projectId });

export const ACTIVE_AUDIT: SiteAuditStatus[] = ['PENDING', 'RUNNING'];
export const FINISHED_AUDIT: SiteAuditStatus[] = ['COMPLETED', 'PARTIAL'];

export const auditSelect = {
  id: true,
  websiteId: true,
  status: true,
  mode: true,
  targetUrl: true,
  phase: true,
  config: true,
  pagesDiscovered: true,
  pagesCrawled: true,
  pagesFailed: true,
  linksChecked: true,
  score: true,
  previousAuditId: true,
  previousScore: true,
  siteInfo: true,
  summary: true,
  speedSummary: true,
  error: true,
  cancelRequestedAt: true,
  startedAt: true,
  completedAt: true,
  createdAt: true,
} satisfies Prisma.SiteAuditSelect;

const json = (v: unknown) => (v === null || v === undefined ? Prisma.JsonNull : (v as Prisma.InputJsonValue));

export function factToRow(organizationId: string, auditId: string, u: UrlFact): Prisma.SiteAuditPageCreateManyInput {
  return {
    organizationId,
    auditId,
    url: u.url,
    kind: u.kind,
    finalUrl: u.finalUrl,
    statusCode: u.statusCode,
    finalStatus: u.finalStatus,
    errorCode: u.errorCode,
    errorMessage: u.errorMessage?.slice(0, 500) ?? null,
    redirectChain: u.redirectChain.length ? (u.redirectChain as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
    contentType: u.contentType?.slice(0, 200) ?? null,
    contentEncoding: u.contentEncoding,
    ttfbMs: u.ttfbMs,
    loadMs: u.loadMs,
    htmlBytes: u.htmlBytes,
    inSitemap: u.inSitemap,
    isHtml: u.isHtml,
    title: u.html?.titles[0]?.slice(0, 1000) ?? null,
    metaDescription: u.html?.metaDescriptions[0]?.slice(0, 2000) ?? null,
    canonical: u.html?.canonicals[0]?.slice(0, 2000) ?? null,
    h1s: u.html?.h1s.slice(0, 10).map((h) => h.slice(0, 500)) ?? [],
    wordCount: u.html?.wordCount ?? null,
    contentHash: u.html?.contentHash ?? null,
    data: json(u.html ? { html: u.html, robotsBlocked: u.robotsBlocked } : { robotsBlocked: u.robotsBlocked }),
  };
}

type PageRow = Prisma.SiteAuditPageGetPayload<object>;
export function rowToFact(r: PageRow): UrlFact {
  const data = (r.data ?? {}) as { html?: HtmlFacts; robotsBlocked?: boolean };
  return {
    url: r.url,
    kind: r.kind as UrlFact['kind'],
    finalUrl: r.finalUrl,
    statusCode: r.statusCode,
    finalStatus: r.finalStatus,
    errorCode: r.errorCode,
    errorMessage: r.errorMessage,
    redirectChain: (r.redirectChain as UrlFact['redirectChain'] | null) ?? [],
    contentType: r.contentType,
    contentEncoding: r.contentEncoding,
    ttfbMs: r.ttfbMs,
    loadMs: r.loadMs,
    htmlBytes: r.htmlBytes,
    inSitemap: r.inSitemap,
    isHtml: r.isHtml,
    robotsBlocked: data.robotsBlocked ?? false,
    html: data.html ?? null,
  };
}

export const siteAuditRepository = {
  findActive(scope: Scope, websiteId: string, db: Db = prisma) {
    return db.siteAudit.findFirst({ where: { ...t(scope), websiteId, status: { in: ACTIVE_AUDIT } }, select: { id: true } });
  },

  create(scope: Scope & { userId: string }, websiteId: string, data: { mode: string; targetUrl: string | null; config: Prisma.InputJsonObject }, db: Db = prisma) {
    return db.siteAudit.create({
      data: { ...t(scope), websiteId, requestedById: scope.userId, mode: data.mode, targetUrl: data.targetUrl, config: data.config },
      select: auditSelect,
    });
  },

  get(scope: Scope, websiteId: string, auditId: string) {
    return prisma.siteAudit.findFirst({ where: { ...t(scope), websiteId, id: auditId }, select: auditSelect });
  },

  list(scope: Scope, websiteId: string, take = 30) {
    return prisma.siteAudit.findMany({
      where: { ...t(scope), websiteId },
      orderBy: { createdAt: 'desc' },
      take,
      select: { id: true, status: true, mode: true, targetUrl: true, score: true, pagesCrawled: true, createdAt: true, completedAt: true },
    });
  },

  loadForRun(auditId: string) {
    return prisma.siteAudit.findUnique({
      where: { id: auditId },
      include: { website: { select: { id: true, organizationId: true, projectId: true, baseUrl: true, hostname: true } } },
    });
  },

  /** Conditional status change; returns false if the audit was not in one of `from`. */
  async transition(auditId: string, from: SiteAuditStatus[], data: Prisma.SiteAuditUpdateInput) {
    const { count } = await prisma.siteAudit.updateMany({ where: { id: auditId, status: { in: from } }, data: data as Prisma.SiteAuditUpdateManyMutationInput });
    return count === 1;
  },

  update(auditId: string, data: Prisma.SiteAuditUpdateInput) {
    return prisma.siteAudit.update({ where: { id: auditId }, data, select: { id: true } });
  },

  async cancelRequested(auditId: string) {
    const a = await prisma.siteAudit.findUnique({ where: { id: auditId }, select: { cancelRequestedAt: true } });
    return Boolean(a?.cancelRequestedAt);
  },

  async insertUrls(organizationId: string, auditId: string, facts: UrlFact[]) {
    if (!facts.length) return;
    await prisma.siteAuditPage.createMany({ data: facts.map((f) => factToRow(organizationId, auditId, f)), skipDuplicates: true });
  },

  async insertLinks(organizationId: string, auditId: string, links: LinkFact[]) {
    for (let i = 0; i < links.length; i += 2000) {
      await prisma.siteAuditLink.createMany({
        data: links.slice(i, i + 2000).map((l) => ({
          organizationId,
          auditId,
          sourceUrl: l.sourceUrl,
          targetUrl: l.targetUrl,
          anchorText: l.anchorText?.slice(0, 300) ?? null,
          kind: l.kind,
          isInternal: l.isInternal,
          nofollow: l.nofollow,
        })),
      });
    }
  },

  async loadUrls(auditId: string) {
    return (await prisma.siteAuditPage.findMany({ where: { auditId } })).map(rowToFact);
  },

  async loadLinks(auditId: string): Promise<LinkFact[]> {
    return prisma.siteAuditLink.findMany({
      where: { auditId },
      select: { sourceUrl: true, targetUrl: true, anchorText: true, kind: true, isInternal: true, nofollow: true },
    }) as Promise<LinkFact[]>;
  },

  /** Pages Discovered columns, filled once the link graph is known. */
  async setPageClassification(auditId: string, rows: { url: string; bucket: string; reasons: string[]; incoming: number; depth: number | null }[]) {
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      const values = Prisma.join(
        chunk.map((r) => Prisma.sql`(${r.url}, ${r.bucket}, ${r.reasons}::text[], ${r.incoming}::int, ${r.depth}::int)`),
      );
      await prisma.$executeRaw`
        UPDATE "SiteAuditPage" AS p SET "bucket" = v.bucket, "blockedReasons" = v.reasons, "incomingLinks" = v.incoming, "depth" = v.depth
        FROM (VALUES ${values}) AS v(url, bucket, reasons, incoming, depth)
        WHERE p."auditId" = ${auditId} AND p."url" = v.url`;
    }
  },

  failStale(cutoff: Date) {
    return prisma.siteAudit.updateMany({
      where: { status: 'PENDING', createdAt: { lt: cutoff } },
      data: { status: 'FAILED', error: 'Audit was never started (worker unavailable)', completedAt: new Date() },
    });
  },

  runningAudits() {
    return prisma.siteAudit.findMany({ where: { status: 'RUNNING' }, select: { id: true, startedAt: true } });
  },

  // ── settings & ignores ──
  getSettings(websiteId: string) {
    return prisma.siteAuditSettings.findUnique({ where: { websiteId } });
  },

  upsertSettings(scope: Scope & { userId: string }, websiteId: string, data: Omit<Prisma.SiteAuditSettingsUncheckedCreateInput, 'organizationId' | 'projectId' | 'websiteId'>) {
    return prisma.siteAuditSettings.upsert({
      where: { websiteId },
      create: { ...t(scope), websiteId, ...data, updatedById: scope.userId },
      update: { ...data, updatedById: scope.userId },
    });
  },

  ignoresFor(websiteId: string) {
    return prisma.siteAuditIgnore.findMany({ where: { websiteId }, select: { issueType: true, url: true } });
  },
};
