import { Worker } from 'bullmq';
import { redis } from '../config/redis.js';
import { BILLING_QUEUE, scheduleBillingMaintenance } from '../queues/billing.queue.js';
import { runBillingMaintenance } from '../services/billing/maintenance.js';
import { logger } from '../utils/logger.js';

export async function startBillingWorker() {
  await scheduleBillingMaintenance();
  const worker = new Worker(BILLING_QUEUE, () => runBillingMaintenance(), { connection: redis(), concurrency: 1 });
  worker.on('failed', (_job, err) => logger.error({ err: err.message }, 'Billing maintenance failed'));
  return worker;
}
