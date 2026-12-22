import { z } from 'zod';
import { Id } from './project.schema.js';

export const AuditParams = z.object({ websiteId: Id, auditId: Id });
export const IssueParams = z.object({ websiteId: Id, auditId: Id, issueId: Id });

export const StartAuditBody = z.object({
  mode: z.enum(['site', 'single']).default('site'),
  url: z.string().trim().url().max(2000).optional(),
  maxPages: z.coerce.number().int().min(1).max(10_000).optional(),
});

const pattern = z.string().trim().min(1).max(200);
export const AuditSettingsBody = z.object({
  maxPages: z.coerce.number().int().min(1).max(10_000),
  includePatterns: z.array(pattern).max(50).default([]),
  excludePatterns: z.array(pattern).max(50).default([]),
  respectRobots: z.boolean().default(true),
  device: z.enum(['desktop', 'mobile']).default('desktop'),
  ignoreParams: z.boolean().default(false),
  speedTest: z.boolean().default(true),
  speedSampleSize: z.coerce.number().int().min(0).max(100).default(20),
});

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

export const IssuesQuery = z.object({
  type: z.string().regex(/^[a-z0-9_]+$/).max(60).optional(),
  severity: z.enum(['CRITICAL', 'WARNING', 'RECOMMENDATION']).optional(),
  q: z.string().trim().max(300).optional(),
  page: z.coerce.number().int().min(1).max(100_000).optional(),
  pageSize: z.coerce.number().int().min(1).max(500).optional(),
  ignored: z.enum(['exclude', 'include', 'only']).optional(),
  grouped: bool.optional(),
});

export const PagesQuery = z.object({
  bucket: z.enum(['successful', 'redirected', 'broken', 'blocked']).optional(),
  reason: z.enum(['robots_txt', 'meta_robots', 'x_robots_tag', 'canonicalised', 'non_html']).optional(),
  q: z.string().trim().max(300).optional(),
  page: z.coerce.number().int().min(1).max(100_000).optional(),
  pageSize: z.coerce.number().int().min(1).max(500).optional(),
});

export const ExportQuery = z.object({
  format: z.literal('csv').default('csv'),
  type: z.string().regex(/^[a-z0-9_]+$/).max(60).optional(),
  includeIgnored: bool.optional(),
});

export const ExportBody = z.object({
  type: z.string().regex(/^[a-z0-9_]+$/).max(60).optional(),
  ids: z.array(Id).max(10_000).optional(),
  includeIgnored: z.boolean().optional(),
});

export const IgnoreBody = z.object({
  issueType: z.string().regex(/^[a-z0-9_]+$/).max(60),
  urls: z.array(z.string().min(1).max(4000)).min(1).max(5000),
});
