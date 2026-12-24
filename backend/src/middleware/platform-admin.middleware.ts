import type { RequestHandler } from 'express';
import { prisma } from '../config/database.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

/** Platform operators only (User.isPlatformAdmin, set by `npm run billing:make-admin`). Read from the database on every request. */
export const requirePlatformAdmin: RequestHandler = async (req, _res, next) => {
  try {
    if (!req.user) throw new AppError('UNAUTHENTICATED', 'Not signed in');
    const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { isPlatformAdmin: true } });
    if (!user?.isPlatformAdmin) {
      logger.warn({ userId: req.user.id, path: req.path }, 'Non-admin tried an admin billing route');
      throw new AppError('NOT_FOUND', 'Route not found'); // don't advertise the admin surface
    }
    next();
  } catch (err) {
    next(err);
  }
};
