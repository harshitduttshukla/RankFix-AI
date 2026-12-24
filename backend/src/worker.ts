import { prisma } from './config/database.js';
import { closeRedis } from './config/redis.js';
import { isAiConfigured } from './services/ai/ai.config.js';
import { logger } from './utils/logger.js';
import { failInterruptedCrawls, startCrawlWorker } from './workers/crawl.worker.js';
import { startGscWorker } from './workers/gsc.worker.js';
import { failInterruptedDetections, startOpportunityWorker } from './workers/opportunity.worker.js';
import { failInterruptedAIAnalyses, startAIAnalysisWorker } from './workers/ai-analysis.worker.js';
import { resumeInterruptedVerifications, startApplyVerifyWorker } from './workers/apply-verify.worker.js';
import { startMeasurementWorker } from './workers/measurement.worker.js';
import { recoverSiteAudits, startSiteAuditWorker } from './workers/site-audit.worker.js';
import { recoverFreeAudits, startFreeAuditWorker } from './workers/free-audit.worker.js';
import { startBillingWorker } from './workers/billing.worker.js';

await failInterruptedCrawls();
await failInterruptedDetections();
await failInterruptedAIAnalyses();
await resumeInterruptedVerifications();
await recoverSiteAudits();
await recoverFreeAudits();
const workers = [startGscWorker(), startCrawlWorker(), startOpportunityWorker(), startAIAnalysisWorker(), startApplyVerifyWorker(), startMeasurementWorker(), startSiteAuditWorker(), startFreeAuditWorker(), await startBillingWorker()];
logger.info('Workers started: gsc-sync, website-crawl, opportunity-detect, ai-analysis, apply-verify, measurement, site-audit, free-audit, billing');
if (!isAiConfigured()) logger.warn('AI analysis is not configured (provider key / AI_MODEL); analysis jobs will fail');

async function shutdown(signal: string) {
  logger.info(`${signal} received, draining workers`);
  await Promise.all(workers.map((w) => w.close()));
  await closeRedis();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
