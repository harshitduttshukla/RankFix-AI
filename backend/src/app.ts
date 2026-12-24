import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { prisma } from './config/database.js';
import { csrfProtection } from './middleware/csrf.middleware.js';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js';
import { globalLimiter } from './middleware/rate-limit.middleware.js';
import { authRoutes } from './routes/auth.routes.js';
import { billingController } from './controllers/billing.controller.js';
import { adminBillingRoutes, billingRoutes } from './routes/billing.routes.js';
import { gscOAuthRoutes, projectGscRoutes } from './routes/gsc.routes.js';
import { optimizationRoutes } from './routes/optimization.routes.js';
import { projectRoutes } from './routes/projects.routes.js';
import { publicRoutes } from './routes/public.routes.js';
import { websiteRoutes } from './routes/websites.routes.js';
import { logger as appLogger } from './utils/logger.js';

export interface AppOptions {
  /** Defaults to the application logger. */
  logger?: Logger;
  /** Per-request access logs; off in tests unless asked for. */
  httpLogging?: boolean;
  /** Overrides TRUST_PROXY (tests). */
  trustProxy?: boolean | number | string;
}

export function createApp(opts: AppOptions = {}) {
  const logger = opts.logger ?? appLogger;
  const app = express();

  // Only the configured reverse proxy may set X-Forwarded-For; req.ip keys the rate limits.
  app.set('trust proxy', opts.trustProxy ?? env.TRUST_PROXY);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: env.FRONTEND_ORIGIN, credentials: true }));
  app.use(pinoHttp({ logger, autoLogging: opts.httpLogging ?? env.NODE_ENV !== 'test' }));
  // Payment webhooks: raw body for the signature check, so registered before the JSON parser. No cookies, no CSRF
  // (server-to-server); authenticity comes from the HMAC signature alone.
  // /api/billing/webhooks/razorpay is the URL configured in the Razorpay Dashboard (through the frontend's /api rewrite,
  // which forwards the body unchanged); /api/billing/webhook is kept as an alias.
  app.post(['/api/billing/webhooks/razorpay', '/api/billing/webhook'], globalLimiter, express.raw({ type: '*/*', limit: '1mb' }), billingController.webhook);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok' });
  });

  app.use('/api', globalLimiter, csrfProtection);
  app.use('/api/auth', authRoutes);
  app.use('/api/projects/:projectId/gsc', projectGscRoutes);
  app.use('/api/projects/:projectId/optimization', optimizationRoutes);
  app.use('/api/projects', projectRoutes);
  app.use('/api/gsc', gscOAuthRoutes);
  app.use('/api/websites', websiteRoutes);
  app.use('/api/public', publicRoutes);
  app.use('/api/billing', billingRoutes);
  app.use('/api/admin/billing', adminBillingRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
