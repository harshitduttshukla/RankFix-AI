import type { CheerioAPI } from 'cheerio';

/*
 * Free one-page audit (no account). One URL is fetched, rendered once in a throttled mobile browser and checked
 * against every rule below. Scoring: each rule passes (100), warns (50) or fails (0); "na" rules (nothing to check
 * on this page, or not measurable) are left out. A category score is the rule-weighted average, the overall score
 * the category-weighted average, then capped when the page cannot rank at all (see score.ts).
 */

export type CategoryId =
  | 'core'
  | 'content'
  | 'perf'
  | 'links'
  | 'images'
  | 'security'
  | 'a11y'
  | 'schema'
  | 'social'
  | 'eeat'
  | 'url'
  | 'mobile'
  | 'html'
  | 'redirect'
  | 'ai'
  | 'i18n';

export type Status = 'pass' | 'warn' | 'fail' | 'na';

export interface Outcome {
  s: Status;
  /** One sentence about this page. */
  m: string;
  /** Offending elements or URLs, at most 20. */
  items?: string[];
}

export interface Rule {
  id: string;
  cat: CategoryId;
  weight: number;
  name: string;
  /** How to fix it, shown when the rule warns or fails. */
  fix: string;
  run(p: PageData): Outcome;
}

export interface Resource {
  url: string;
  type: string;
  status: number;
  bytes: number;
  contentType: string;
  encoding: string | null;
  cacheControl: string | null;
  redirected: boolean;
}

export interface MobileFacts {
  viewportWidth: number;
  scrollWidth: number;
  /** Elements wider than the viewport (tag#id.class), at most 10. */
  overflowing: string[];
  /** Share of visible text nodes rendered under 12px. */
  smallTextShare: number;
  textNodes: number;
  smallTapTargets: string[];
  interstitial: string | null;
  words: number;
}

export interface LabMetrics {
  ttfbMs: number | null;
  fcpMs: number | null;
  lcpMs: number | null;
  cls: number | null;
  tbtMs: number | null;
  loadMs: number | null;
}

export interface RenderFacts {
  html: string;
  finalUrl: string;
  consoleErrors: string[];
  failedRequests: { url: string; status: number }[];
  resources: Resource[];
  metrics: LabMetrics;
  mobile: MobileFacts;
  /** Elements whose computed focus style removes the outline without a replacement, as reported by the page. */
  outlineNone: boolean;
  lcpElement: string | null;
}

export interface ProbeFacts {
  /** Status of the final response after redirects. */
  status: number;
  /** Status of the first response (a 3xx when the URL redirects). */
  firstStatus: number;
  finalUrl: string;
  contentType: string;
  body: string;
}

export interface PageData {
  requestedUrl: string;
  url: string;
  status: number;
  headers: Record<string, string>;
  redirects: { url: string; status: number }[];
  html: string;
  bytes: number;
  ttfbMs: number;
  totalMs: number;
  contentType: string;
  /** Served HTML. */
  $: CheerioAPI;
  /** Rendered DOM when the render succeeded, else the served HTML. */
  r$: CheerioAPI;
  rendered: RenderFacts | null;
  robotsTxt: string | null;
  llmsTxt: ProbeFacts | null;
  sitemap: { url: string; ok: boolean; urls: number } | null;
  /** The same URL requested over plain http. */
  httpVersion: ProbeFacts | null;
  /** The www / non-www twin of the host. */
  hostTwin: ProbeFacts | null;
  notFoundProbe: ProbeFacts | null;
  ssl: { validTo: string | null; daysLeft: number | null; error: string | null } | null;
  /** Images on the page that were requested (up to a limit). */
  imageChecks: { url: string; status: number; bytes: number; contentType: string }[];
  /** Internal and external links that were requested (up to a limit). */
  linkChecks: { url: string; status: number; redirected: boolean; internal: boolean }[];
}

export interface RuleResult {
  id: string;
  cat: CategoryId;
  name: string;
  weight: number;
  status: Status;
  message: string;
  fix: string;
  items: string[];
}

export interface CategoryResult {
  id: CategoryId;
  name: string;
  weight: number;
  score: number | null;
  grade: Grade | null;
  passed: number;
  warnings: number;
  failed: number;
  notApplicable: number;
}

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F';

export interface ScoreCap {
  id: string;
  ceiling: number;
  reason: string;
}

export interface FreeAuditReport {
  version: 1;
  url: string;
  finalUrl: string;
  status: number;
  fetchedAt: string;
  durationMs: number;
  score: number;
  grade: Grade;
  uncappedScore: number;
  caps: ScoreCap[];
  categories: CategoryResult[];
  rules: RuleResult[];
  totals: { checks: number; passed: number; warnings: number; failed: number; notApplicable: number };
  /** Measured in our own browser (phone viewport, no throttling). */
  lab: (LabMetrics & { pageBytes: number; requests: number }) | null;
  /**
   * Lighthouse category scores. From Google PageSpeed Insights (mobile) when configured; otherwise estimated:
   * performance from our lab metrics on Lighthouse's curves, the others from this audit's own categories.
   */
  lighthouse: {
    source: 'pagespeed' | 'estimate';
    performance: number | null;
    accessibility: number | null;
    bestPractices: number | null;
    seo: number | null;
    metrics: { fcpMs: number | null; lcpMs: number | null; tbtMs: number | null; cls: number | null; speedIndexMs: number | null; ttfbMs: number | null } | null;
    field: { lcpMs: number | null; inpMs: number | null; cls: number | null; scope: 'url' | 'origin' } | null;
  };
  page: { title: string | null; description: string | null; h1: string | null; words: number; lang: string | null };
  hasScreenshot: boolean;
}
