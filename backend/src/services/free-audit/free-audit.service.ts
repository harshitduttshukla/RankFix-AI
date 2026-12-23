import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { enqueueFreeAudit, freeAuditQueueDepth } from '../../queues/free-audit.queue.js';
import { AppError, notFound } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { assertFetchableUrl, FetchError } from '../crawler/safe-fetch.js';
import { normalizeAuditUrl } from '../site-audit/audit-url.js';
import { CollectError, collectPage, type PageRenderer } from './collect.js';
import { buildReport } from './engine.js';
import { pageSpeed } from './psi.js';
import type { FreeAuditReport } from './types.js';

const ipHash = (ip: string) => createHash('sha256').update(`${env.JWT_ACCESS_SECRET}:free-audit:${ip}`).digest('hex').slice(0, 32);

/** Accepts "example.com", "www.example.com/page" or a full URL; returns a normalized http(s) URL or null. */
export function parseAuditInput(raw: string): string | null {
  const t = raw.trim();
  if (!t || t.length > 2000 || /\s/.test(t)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`;
  const n = normalizeAuditUrl(withScheme);
  if (!n) return null;
  const host = new URL(n).hostname;
  return host.includes('.') ? n : null;
}

export const freeAuditService = {
  async start(input: { url: string; ip: string }) {
    const url = parseAuditInput(input.url);
    if (!url) throw new AppError('VALIDATION_ERROR', 'Enter a website address, like example.com');
    try {
      assertFetchableUrl(url);
    } catch (err) {
      if (err instanceof FetchError) throw new AppError('VALIDATION_ERROR', 'This address cannot be audited');
      throw err;
    }
    const hash = ipHash(input.ip);

    const recent = await prisma.freeAudit.findFirst({
      where: { normalizedUrl: url, OR: [{ status: { in: ['QUEUED', 'RUNNING'] } }, { status: 'COMPLETED', completedAt: { gte: new Date(Date.now() - env.FREE_AUDIT_CACHE_MINUTES * 60_000) } }] },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (recent) return { id: recent.id, reused: true };

    const lastHour = await prisma.freeAudit.count({ where: { ipHash: hash, createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
    if (lastHour >= env.FREE_AUDIT_PER_IP_HOUR) throw new AppError('RATE_LIMITED', `You have run ${lastHour} free audits in the last hour. Try again later, or create a free account.`);
    if ((await freeAuditQueueDepth()) >= env.FREE_AUDIT_MAX_QUEUE) throw new AppError('RATE_LIMITED', 'The free audit is very busy right now. Please try again in a few minutes.');

    const audit = await prisma.freeAudit.create({ data: { url: input.url.trim().slice(0, 2000), normalizedUrl: url, ipHash: hash }, select: { id: true } });
    await enqueueFreeAudit(audit.id);
    return { id: audit.id, reused: false };
  },

  async get(id: string) {
    const a = await prisma.freeAudit.findUnique({ where: { id }, select: { id: true, normalizedUrl: true, status: true, score: true, grade: true, report: true, errorCode: true, error: true, createdAt: true, startedAt: true, completedAt: true } });
    if (!a) throw notFound('Audit');
    const ahead = a.status === 'QUEUED' ? await prisma.freeAudit.count({ where: { status: { in: ['QUEUED', 'RUNNING'] }, createdAt: { lt: a.createdAt } } }) : 0;
    return {
      id: a.id,
      url: a.normalizedUrl,
      status: a.status,
      ahead,
      score: a.score,
      grade: a.grade,
      report: (a.report as unknown as FreeAuditReport | null) ?? null,
      error: a.status === 'FAILED' ? { code: a.errorCode ?? 'FAILED', message: a.error ?? 'The audit failed.' } : null,
      createdAt: a.createdAt,
      startedAt: a.startedAt,
      completedAt: a.completedAt,
    };
  },

  async screenshot(id: string): Promise<Buffer> {
    const a = await prisma.freeAudit.findUnique({ where: { id }, select: { screenshot: true } });
    if (!a?.screenshot) throw notFound('Screenshot');
    return Buffer.from(a.screenshot);
  },

  /** Worker side: fetch, render, check and store. Never throws for a site problem; the audit ends FAILED instead. */
  async run(auditId: string, deps: { renderer: PageRenderer | null; psi?: boolean }) {
    const claimed = await prisma.freeAudit.updateMany({ where: { id: auditId, status: 'QUEUED' }, data: { status: 'RUNNING', startedAt: new Date() } });
    if (!claimed.count) return;
    const a = await prisma.freeAudit.findUniqueOrThrow({ where: { id: auditId }, select: { normalizedUrl: true } });
    const startedAt = Date.now();
    try {
      const [{ data, screenshot }, psi] = await Promise.all([
        collectPage(a.normalizedUrl, { userAgent: env.AUDIT_USER_AGENT, timeoutMs: env.AUDIT_REQUEST_TIMEOUT_MS * 2, renderer: deps.renderer }),
        deps.psi === false ? Promise.resolve(null) : pageSpeed(a.normalizedUrl),
      ]);
      const report = buildReport(data, { startedAt, hasScreenshot: Boolean(screenshot), psi });
      await prisma.freeAudit.update({
        where: { id: auditId },
        data: { status: 'COMPLETED', score: report.score, grade: report.grade, report: report as unknown as Prisma.InputJsonValue, screenshot: screenshot ? new Uint8Array(screenshot) : null, completedAt: new Date() },
      });
    } catch (err) {
      const code = err instanceof CollectError ? err.code : 'AUDIT_ERROR';
      const message = err instanceof CollectError ? err.message : 'Something went wrong while auditing this page.';
      if (!(err instanceof CollectError)) logger.error({ auditId, err: (err as Error).message }, 'Free audit crashed');
      await prisma.freeAudit.update({ where: { id: auditId }, data: { status: 'FAILED', errorCode: code, error: message, completedAt: new Date() } });
    }
  },

  /** At worker start: audits a dead worker left behind can never finish. */
  async failStale() {
    const { count } = await prisma.freeAudit.updateMany({
      where: { status: { in: ['QUEUED', 'RUNNING'] }, createdAt: { lt: new Date(Date.now() - 15 * 60_000) } },
      data: { status: 'FAILED', errorCode: 'INTERRUPTED', error: 'The audit was interrupted. Please run it again.', completedAt: new Date() },
    });
    if (count) logger.warn({ count }, 'Marked stale free audits as FAILED');
  },
};
