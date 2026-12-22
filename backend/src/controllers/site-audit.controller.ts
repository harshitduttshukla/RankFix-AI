import type { RequestHandler, Response } from 'express';
import { siteAuditService } from '../services/site-audit/site-audit.service.js';

const p = (res: Response) => res.locals.params as { websiteId: string; auditId: string; issueId: string };

function sendCsv(res: Response, name: string, csv: string) {
  res.setHeader('content-type', 'text/csv; charset=utf-8');
  res.setHeader('content-disposition', `attachment; filename="${name}.csv"`);
  res.send(`\uFEFF${csv}`); // BOM so Excel opens UTF-8 correctly
}

export const siteAuditController = {
  start: (async (req, res) => {
    res.status(202).json(await siteAuditService.start(req.tenant!, p(res).websiteId, req.body));
  }) satisfies RequestHandler,
  list: (async (req, res) => {
    res.json(await siteAuditService.list(req.tenant!, p(res).websiteId));
  }) satisfies RequestHandler,
  get: (async (req, res) => {
    res.json(await siteAuditService.get(req.tenant!, p(res).websiteId, p(res).auditId));
  }) satisfies RequestHandler,
  issues: (async (req, res) => {
    res.json(await siteAuditService.issues(req.tenant!, p(res).websiteId, p(res).auditId, res.locals.query ?? {}));
  }) satisfies RequestHandler,
  fixGuide: (async (req, res) => {
    res.json(await siteAuditService.fixGuide(req.tenant!, p(res).websiteId, p(res).auditId, p(res).issueId));
  }) satisfies RequestHandler,
  exportGet: (async (req, res) => {
    const q = res.locals.query ?? {};
    sendCsv(res, `site-audit-${q.type ?? 'all-issues'}`, await siteAuditService.exportIssues(req.tenant!, p(res).websiteId, p(res).auditId, q));
  }) satisfies RequestHandler,
  exportPost: (async (req, res) => {
    sendCsv(res, `site-audit-${req.body.type ?? 'issues'}`, await siteAuditService.exportIssues(req.tenant!, p(res).websiteId, p(res).auditId, req.body));
  }) satisfies RequestHandler,
  pages: (async (req, res) => {
    res.json(await siteAuditService.pages(req.tenant!, p(res).websiteId, p(res).auditId, res.locals.query ?? {}));
  }) satisfies RequestHandler,
  exportPages: (async (req, res) => {
    sendCsv(res, 'site-audit-pages', await siteAuditService.exportPages(req.tenant!, p(res).websiteId, p(res).auditId, res.locals.query ?? {}));
  }) satisfies RequestHandler,
  speed: (async (req, res) => {
    res.json(await siteAuditService.speed(req.tenant!, p(res).websiteId, p(res).auditId));
  }) satisfies RequestHandler,
  cancel: (async (req, res) => {
    res.json(await siteAuditService.cancel(req.tenant!, p(res).websiteId, p(res).auditId));
  }) satisfies RequestHandler,
  ignore: (async (req, res) => {
    res.json(await siteAuditService.setIgnored(req.tenant!, p(res).websiteId, p(res).auditId, req.body, true));
  }) satisfies RequestHandler,
  unignore: (async (req, res) => {
    res.json(await siteAuditService.setIgnored(req.tenant!, p(res).websiteId, p(res).auditId, req.body, false));
  }) satisfies RequestHandler,
  getSettings: (async (req, res) => {
    res.json(await siteAuditService.getSettings(req.tenant!, p(res).websiteId));
  }) satisfies RequestHandler,
  saveSettings: (async (req, res) => {
    res.json(await siteAuditService.saveSettings(req.tenant!, p(res).websiteId, req.body));
  }) satisfies RequestHandler,
};
