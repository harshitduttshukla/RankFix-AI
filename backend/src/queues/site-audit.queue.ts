import { Queue } from 'bullmq';
import { redis } from '../config/redis.js';

export const SITE_AUDIT_QUEUE = 'site-audit';

export interface SiteAuditJobData {
  auditId: string;
}

let queue: Queue<SiteAuditJobData> | null = null;
export function siteAuditQueue() {
  queue ??= new Queue<SiteAuditJobData>(SITE_AUDIT_QUEUE, {
    connection: redis(),
    defaultJobOptions: { attempts: 1, removeOnComplete: { count: 200 }, removeOnFail: { count: 500 } },
  });
  return queue;
}

/** Job id = audit id, so an audit is never enqueued twice. Resumes use a distinct id. */
export async function enqueueSiteAudit(auditId: string, resume = false) {
  await siteAuditQueue().add('audit', { auditId }, { jobId: resume ? `${auditId}-resume-${Date.now()}` : auditId });
}

export async function removeQueuedSiteAudit(auditId: string) {
  const job = await siteAuditQueue().getJob(auditId);
  if (job && (await job.isWaiting())) await job.remove();
}

export async function isSiteAuditJobAlive(auditId: string) {
  const jobs = await siteAuditQueue().getJobs(['active', 'waiting', 'delayed']);
  return jobs.some((j) => j.data.auditId === auditId);
}

export async function closeSiteAuditQueue() {
  await queue?.close();
  queue = null;
}
