import type { RequestHandler } from 'express';
import { measurementService } from '../services/measurement/measurement.service.js';

export const measurementController = {
  list: (async (req, res) => {
    res.json(await measurementService.list(req.tenant!, res.locals.query));
  }) satisfies RequestHandler,

  /** 202: a measurement pass is queued for the project. */
  refresh: (async (req, res) => {
    res.status(202).json(await measurementService.refresh(req.tenant!));
  }) satisfies RequestHandler,
};
