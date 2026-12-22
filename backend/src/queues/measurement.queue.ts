import { Queue } from 'bullmq';
import { redis } from '../config/redis.js';

export const MEASUREMENT_QUEUE = 'measurement';

export interface MeasurementJobData {
  organizationId: string;
  projectId: string;
}

let queue: Queue<MeasurementJobData> | null = null;
export function measurementQueue() {
  queue ??= new Queue<MeasurementJobData>(MEASUREMENT_QUEUE, {
    connection: redis(),
    defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 30_000 }, removeOnComplete: { count: 100 }, removeOnFail: { count: 200 } },
  });
  return queue;
}

/** One pending pass per project; duplicate requests are collapsed (the pass reads the latest data when it runs). */
export async function enqueueMeasurement(data: MeasurementJobData) {
  const job = await measurementQueue().add('measure', data, { deduplication: { id: `measure-${data.projectId}` } });
  return job.id!;
}

export async function closeMeasurementQueue() {
  await queue?.close();
  queue = null;
}
