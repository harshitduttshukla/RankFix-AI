import { Worker } from 'bullmq';
import { redis } from '../config/redis.js';
import { enqueueSiteAudit, isSiteAuditJobAlive, SITE_AUDIT_QUEUE, type SiteAuditJobData } from '../queues/site-audit.queue.js';
import { siteAuditRepository } from '../repositories/site-audit.repository.js';
import { auditCrawlConfig } from '../services/site-audit/audit.config.js';
import { runSiteAudit, type AuditRunOptions } from '../services/site-audit/audit-runner.js';
import { logger } from '../utils/logger.js';

/** At startup: fail audits that never started, and resume RUNNING audits whose job died with the old worker. */
export async function recoverSiteAudits() {
  const { count } = await siteAuditRepository.failStale(new Date(Date.now() - auditCrawlConfig().maxDurationMs - 5 * 60_000));
  if (count) logger.warn({ count }, 'Marked never-started site audits as FAILED');
  for (const a of await siteAuditRepository.runningAudits()) {
    if (await isSiteAuditJobAlive(a.id)) continue;
    logger.warn({ auditId: a.id }, 'Resuming interrupted site audit');
    await enqueueSiteAudit(a.id, true);
  }
}

export function startSiteAuditWorker(opts: AuditRunOptions = {}) {
  const worker = new Worker<SiteAuditJobData>(SITE_AUDIT_QUEUE, (job) => runSiteAudit(job.data.auditId, opts), {
    connection: redis(),
    concurrency: 2,
    lockDuration: 120_000,
  });
  worker.on('failed', (job, err) => {
    logger.error({ auditId: job?.data.auditId, err: err.message }, 'Site audit job crashed');
    if (job) {
      void siteAuditRepository.transition(job.data.auditId, ['PENDING', 'RUNNING'], { status: 'FAILED', error: err.message.slice(0, 500), completedAt: new Date() });
    }
  });
  return worker;
}
