import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { freeAuditController } from '../controllers/free-audit.controller.js';
import { validate } from '../middleware/validation.middleware.js';
import { FreeAuditParams, StartFreeAuditBody } from '../schemas/free-audit.schema.js';
import { AppError } from '../utils/errors.js';

/** No account needed. The service applies its own per-IP hourly limit; this one stops bursts. */
const burst = rateLimit({
  windowMs: 60_000,
  limit: process.env.NODE_ENV === 'test' ? 1000 : 6,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, _res, next) => next(new AppError('RATE_LIMITED', 'Too many audits at once. Wait a minute and try again.')),
});

export const publicRoutes = Router();

publicRoutes.post('/free-audits', burst, validate({ body: StartFreeAuditBody }), freeAuditController.start);
publicRoutes.get('/free-audits/:id', validate({ params: FreeAuditParams }), freeAuditController.get);
publicRoutes.get('/free-audits/:id/screenshot.jpg', validate({ params: FreeAuditParams }), freeAuditController.screenshot);
