import { env } from '../../config/env.js';

/**
 * Every tunable number of the Site Audit lives here.
 * Crawl limits come from env (AUDIT_*); check thresholds and score weights are plain constants.
 */
export const AUDIT_THRESHOLDS = {
  // H. Performance
  // Thresholds marked [Ubersuggest] were fitted to Ubersuggest Pro's audit of the same site (URL-by-URL comparison).
  slowLoadMs: 3000, // [Ubersuggest] total load time of the HTML document
  slowTtfbMs: 800, // server response; used to explain why a slow page is slow, not to flag pages
  largeHtmlBytes: 2 * 1024 * 1024,
  maxResources: 30, // <script src> + stylesheets
  compressionMinBytes: 1400, // smaller responses are commonly sent uncompressed on purpose

  // C. Titles
  titleMaxChars: 65, // [Ubersuggest]
  titleMaxPixels: 580, // estimated Google SERP width (shown as information, does not flag)
  titleMinChars: 30, // [Ubersuggest]

  // D. Meta description
  metaMaxChars: 160,
  metaMinChars: 70,

  // E. Content
  thinContentWords: 200,
  minTextHtmlRatio: 0.1,
  duplicateContentMinWords: 50, // pages shorter than this are not compared for duplicate content
  // Share of 3-word phrases two pages have in common (MinHash estimate, 0..1) at or above which they are near-duplicates.
  // Template pages that differ in a place name and a few lines share about half their phrases and are not flagged.
  nearDuplicateSimilarity: 0.85,

  // F. URLs
  urlMaxChars: 100,
  urlMaxQueryParams: 2,
  urlMaxPathSegments: 5,
  paramPatternMinPages: 20, // a query-parameter URL pattern with more pages than this is flagged

  // A. Linking
  maxClickDepth: 4,
  maxOnPageLinks: 300,
  /** External statuses that usually mean "bots not welcome", not "page gone". Recorded, never reported as broken. */
  externalBlockedStatuses: [401, 403, 429, 999] as number[],

  // B. Security
  sslExpiryWarnDays: 30,
};

export type AuditThresholds = typeof AUDIT_THRESHOLDS;

/** Health score bands shown on the overview (lower bound inclusive). */
export const SCORE_BANDS = [
  { min: 90, key: 'sound', label: 'Technically sound' },
  { min: 70, key: 'quick_fixes', label: 'Quick fixes left' },
  { min: 0, key: 'structural', label: 'Structural problems to fix' },
] as const;

/** Site Health score: each failed check multiplies the score by (1 - weight × spread). */
export const SCORE_WEIGHTS = {
  CRITICAL: 0.1,
  WARNING: 0.04,
  RECOMMENDATION: 0.01,
  /** spread = minSpread + (1 - minSpread) × share of pages affected, so even one affected page costs something. */
  minSpread: 0.3,
} as const;

export interface AuditCrawlConfig {
  userAgent: string;
  maxPages: number;
  concurrency: number;
  requestTimeoutMs: number;
  delayMs: number;
  maxDurationMs: number;
  maxResponseBytes: number;
  maxRedirects: number;
  renderJs: boolean;
  renderMaxPages: number;
  maxSitemapFiles: number;
  maxSitemapUrls: number;
  /** Status checks for external links, images and non-HTML files (HEAD, GET fallback). */
  maxUrlChecks: number;
  urlCheckConcurrency: number;
  /** Time budget for the status-check phase after the crawl; URLs not reached in time count as capped. */
  linkCheckMaxMs: number;
  urlCheckTimeoutMs: number;
  /** Infinite-space guards: calendars, faceted filters, session ids. */
  maxQueryVariantsPerPath: number;
  maxUrlsPerPattern: number;
  /** Stored issue rows per check (the count is always exact). */
  maxIssueRowsPerCheck: number;
  maxSkippedPerCheck: number;
  /** Lab speed test (Playwright): pages sampled by most internal links, each on desktop and mobile. */
  speedSampleSize: number;
  speedTimeoutMs: number;
  /** Per-website settings (SiteAuditSettings). */
  includePatterns: string[];
  excludePatterns: string[];
  respectRobots: boolean;
  device: 'desktop' | 'mobile';
  ignoreParams: boolean;
}

export const MOBILE_UA_PREFIX = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';

/** The User-Agent header actually sent: the bot UA, prefixed with a phone browser string in mobile mode. */
export const effectiveUserAgent = (c: Pick<AuditCrawlConfig, 'userAgent' | 'device'>) =>
  c.device === 'mobile' ? `${MOBILE_UA_PREFIX} (compatible; ${c.userAgent})` : c.userAgent;

export function auditCrawlConfig(overrides: Partial<AuditCrawlConfig> = {}): AuditCrawlConfig {
  return {
    userAgent: env.AUDIT_USER_AGENT,
    maxPages: env.AUDIT_MAX_PAGES,
    concurrency: env.AUDIT_CONCURRENCY,
    requestTimeoutMs: env.AUDIT_REQUEST_TIMEOUT_MS,
    delayMs: env.AUDIT_DELAY_MS,
    maxDurationMs: env.AUDIT_MAX_DURATION_MS,
    maxResponseBytes: 5 * 1024 * 1024,
    maxRedirects: 10,
    renderJs: env.AUDIT_RENDER_JS,
    renderMaxPages: 25,
    maxSitemapFiles: 50,
    maxSitemapUrls: 50_000,
    maxUrlChecks: env.AUDIT_MAX_URL_CHECKS,
    urlCheckConcurrency: 10,
    linkCheckMaxMs: 20 * 60_000,
    urlCheckTimeoutMs: Math.min(env.AUDIT_REQUEST_TIMEOUT_MS, 10_000),
    maxQueryVariantsPerPath: 30,
    maxUrlsPerPattern: 200,
    maxIssueRowsPerCheck: 5000,
    maxSkippedPerCheck: 200,
    speedSampleSize: Math.min(20, env.AUDIT_SPEED_MAX_SAMPLE),
    speedTimeoutMs: 30_000,
    includePatterns: [],
    excludePatterns: [],
    respectRobots: true,
    device: 'desktop',
    ignoreParams: false,
    ...overrides,
  };
}
