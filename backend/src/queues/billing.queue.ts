import { Queue } from 'bullmq';
import { redis } from '../config/redis.js';

export const BILLING_QUEUE = 'billing';
export const BILLING_MAINTENANCE_EVERY_MS = 10 * 60_000;

let queue: Queue | null = null;
export function billingQueue() {
  queue ??= new Queue(BILLING_QUEUE, { connection: redis(), defaultJobOptions: { attempts: 1, removeOnComplete: { count: 50 }, removeOnFail: { count: 100 } } });
  return queue;
}

/** One scheduler entry, so restarts and several worker processes never schedule it twice. */
export async function scheduleBillingMaintenance() {
  await billingQueue().upsertJobScheduler('billing-maintenance', { every: BILLING_MAINTENANCE_EVERY_MS }, { name: 'maintenance' });
}

export async function closeBillingQueue() {
  await queue?.close();
  queue = null;
}
