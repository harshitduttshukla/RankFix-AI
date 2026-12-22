import { Router } from 'express';
import { crawlController } from '../controllers/crawl.controller.js';
import { websiteController } from '../controllers/website.controller.js';
import { siteAuditController as sa } from '../controllers/site-audit.controller.js';
import { auditStartLimiter } from '../middleware/rate-limit.middleware.js';
import { AuditParams, AuditSettingsBody, ExportBody, ExportQuery, IgnoreBody, IssueParams, IssuesQuery, PagesQuery as AuditPagesQuery, StartAuditBody } from '../schemas/site-audit.schema.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { requireWebsiteAccess } from '../middleware/project-access.middleware.js';
import { validate } from '../middleware/validation.middleware.js';
import { CrawlParams, PageParams, PagesQuery } from '../schemas/content.schema.js';
import { WebsiteParams } from '../schemas/project.schema.js';

export const websiteRoutes = Router();

websiteRoutes.use(requireAuth);

websiteRoutes.get('/:websiteId', validate({ params: WebsiteParams }), requireWebsiteAccess('VIEWER'), websiteController.get);

websiteRoutes.post('/:websiteId/crawl', validate({ params: WebsiteParams }), requireWebsiteAccess('EDITOR'), crawlController.start);
websiteRoutes.get('/:websiteId/crawls', validate({ params: WebsiteParams }), requireWebsiteAccess('VIEWER'), crawlController.list);
websiteRoutes.get('/:websiteId/crawls/:crawlId', validate({ params: CrawlParams }), requireWebsiteAccess('VIEWER'), crawlController.get);
websiteRoutes.post('/:websiteId/crawls/:crawlId/cancel', validate({ params: CrawlParams }), requireWebsiteAccess('EDITOR'), crawlController.cancel);
websiteRoutes.get('/:websiteId/pages', validate({ params: WebsiteParams, query: PagesQuery }), requireWebsiteAccess('VIEWER'), crawlController.pages);
websiteRoutes.get('/:websiteId/pages/:pageId', validate({ params: PageParams }), requireWebsiteAccess('VIEWER'), crawlController.page);
websiteRoutes.get('/:websiteId/pages/:pageId/versions', validate({ params: PageParams }), requireWebsiteAccess('VIEWER'), crawlController.versions);

// Site Audit (scan-only technical SEO report). VIEWER reads, EDITOR starts/ignores/configures.
const audit = '/:websiteId/audits/:auditId';
websiteRoutes.get('/:websiteId/audit-settings', validate({ params: WebsiteParams }), requireWebsiteAccess('VIEWER'), sa.getSettings);
websiteRoutes.put('/:websiteId/audit-settings', validate({ params: WebsiteParams, body: AuditSettingsBody }), requireWebsiteAccess('EDITOR'), sa.saveSettings);
websiteRoutes.post('/:websiteId/audits', validate({ params: WebsiteParams, body: StartAuditBody }), requireWebsiteAccess('EDITOR'), auditStartLimiter, sa.start);
websiteRoutes.get('/:websiteId/audits', validate({ params: WebsiteParams }), requireWebsiteAccess('VIEWER'), sa.list);
websiteRoutes.get(audit, validate({ params: AuditParams }), requireWebsiteAccess('VIEWER'), sa.get);
websiteRoutes.get(`${audit}/issues`, validate({ params: AuditParams, query: IssuesQuery }), requireWebsiteAccess('VIEWER'), sa.issues);
websiteRoutes.get(`${audit}/issues/:issueId/fix`, validate({ params: IssueParams }), requireWebsiteAccess('VIEWER'), sa.fixGuide);
websiteRoutes.get(`${audit}/export`, validate({ params: AuditParams, query: ExportQuery }), requireWebsiteAccess('VIEWER'), sa.exportGet);
websiteRoutes.post(`${audit}/export`, validate({ params: AuditParams, body: ExportBody }), requireWebsiteAccess('VIEWER'), sa.exportPost);
websiteRoutes.get(`${audit}/pages`, validate({ params: AuditParams, query: AuditPagesQuery }), requireWebsiteAccess('VIEWER'), sa.pages);
websiteRoutes.get(`${audit}/pages/export`, validate({ params: AuditParams, query: AuditPagesQuery }), requireWebsiteAccess('VIEWER'), sa.exportPages);
websiteRoutes.get(`${audit}/speed`, validate({ params: AuditParams }), requireWebsiteAccess('VIEWER'), sa.speed);
websiteRoutes.post(`${audit}/cancel`, validate({ params: AuditParams }), requireWebsiteAccess('EDITOR'), sa.cancel);
websiteRoutes.post(`${audit}/ignores`, validate({ params: AuditParams, body: IgnoreBody }), requireWebsiteAccess('EDITOR'), sa.ignore);
websiteRoutes.post(`${audit}/ignores/remove`, validate({ params: AuditParams, body: IgnoreBody }), requireWebsiteAccess('EDITOR'), sa.unignore);
