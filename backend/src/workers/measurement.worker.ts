import { Worker } from 'bullmq';
import { redis } from '../config/redis.js';
import { MEASUREMENT_QUEUE, type MeasurementJobData } from '../queues/measurement.queue.js';
import { runMeasurement } from '../services/measurement/measurement.service.js';
import { logger } from '../utils/logger.js';

export function startMeasurementWorker() {
  const worker = new Worker<MeasurementJobData>(MEASUREMENT_QUEUE, (job) => runMeasurement(job.data), { connection: redis(), concurrency: 2 });
  worker.on('completed', (job, result) => logger.info({ projectId: job.data.projectId, result }, 'Measurement pass completed'));
  worker.on('failed', (job, err) => logger.warn({ projectId: job?.data.projectId, attempt: job?.attemptsMade, err: err.message }, 'Measurement pass failed'));
  return worker;
}
