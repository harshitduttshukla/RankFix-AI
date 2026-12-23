import { Queue } from 'bullmq';
import { redis } from '../config/redis.js';

export const FREE_AUDIT_QUEUE = 'free-audit';

export interface FreeAuditJobData {
  auditId: string;
}

let queue: Queue<FreeAuditJobData> | null = null;
export function freeAuditQueue() {
  queue ??= new Queue<FreeAuditJobData>(FREE_AUDIT_QUEUE, {
    connection: redis(),
    defaultJobOptions: { attempts: 1, removeOnComplete: { count: 500 }, removeOnFail: { count: 500 } },
  });
  return queue;
}

/** Job id = audit id, so an audit is never enqueued twice. */
export async function enqueueFreeAudit(auditId: string) {
  await freeAuditQueue().add('audit', { auditId }, { jobId: auditId });
}

/** Jobs ahead of this one, for the "you are number N in line" message. */
export async function freeAuditQueueDepth() {
  const counts = await freeAuditQueue().getJobCounts('waiting', 'active');
  return (counts.waiting ?? 0) + (counts.active ?? 0);
}

export async function closeFreeAuditQueue() {
  await queue?.close();
  queue = null;
}
