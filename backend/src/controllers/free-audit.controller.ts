import type { RequestHandler } from 'express';
import { freeAuditService } from '../services/free-audit/free-audit.service.js';

export const freeAuditController = {
  start: (async (req, res) => {
    const r = await freeAuditService.start({ url: req.body.url, ip: req.ip ?? 'unknown' });
    res.status(r.reused ? 200 : 201).json(r);
  }) as RequestHandler,

  get: (async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await freeAuditService.get(String(req.params.id)));
  }) as RequestHandler,

  screenshot: (async (req, res) => {
    const img = await freeAuditService.screenshot(String(req.params.id));
    res.set('Content-Type', 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400, immutable');
    res.send(img);
  }) as RequestHandler,
};
