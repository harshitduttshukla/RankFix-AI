import { Worker } from 'bullmq';
import { env } from '../config/env.js';
import { redis } from '../config/redis.js';
import { FREE_AUDIT_QUEUE, type FreeAuditJobData } from '../queues/free-audit.queue.js';
import { BrowserRenderer, type PageRenderer } from '../services/free-audit/collect.js';
import { freeAuditService } from '../services/free-audit/free-audit.service.js';
import { logger } from '../utils/logger.js';

export async function recoverFreeAudits() {
  await freeAuditService.failStale();
}

export function startFreeAuditWorker(opts: { renderer?: PageRenderer | null; psi?: boolean } = {}) {
  const renderer = opts.renderer === undefined ? new BrowserRenderer({ userAgent: env.AUDIT_USER_AGENT, timeoutMs: 45_000 }) : opts.renderer;
  const worker = new Worker<FreeAuditJobData>(FREE_AUDIT_QUEUE, (job) => freeAuditService.run(job.data.auditId, { renderer, psi: opts.psi }), {
    connection: redis(),
    concurrency: 3,
    lockDuration: 180_000,
  });
  worker.on('failed', (job, err) => logger.error({ auditId: job?.data.auditId, err: err.message }, 'Free audit job crashed'));
  worker.on('closed', () => void renderer?.close());
  return worker;
}
