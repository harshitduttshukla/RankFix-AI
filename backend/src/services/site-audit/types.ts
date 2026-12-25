import type { AuditThresholds } from './audit.config.js';
import type { RedirectHop } from '../crawler/safe-fetch.js';

export type Severity = 'CRITICAL' | 'WARNING' | 'RECOMMENDATION';
export type Difficulty = 'EASY' | 'MODERATE' | 'HARD';
export type Impact = 'LOW' | 'MEDIUM' | 'HIGH';
export type UrlKind = 'page' | 'resource' | 'external';

export interface PageImage {
  src: string;
  alt: string | null; // null = attribute missing; "" = decorative
  hasWidth: boolean;
  hasHeight: boolean;
}

export interface Hreflang {
  lang: string;
  href: string | null;
}

/** Everything the checks know about one HTML page. Pure data; stored in SiteAuditPage.data for resumes. */
export interface HtmlFacts {
  titles: string[]; // every <title> (normally one)
  metaDescriptions: string[];
  canonicals: string[]; // absolute hrefs of every rel=canonical
  h1s: string[];
  lang: string | null;
  charset: string | null; // <meta charset>, http-equiv, or the HTTP header
  viewport: string | null;
  hasDoctype: boolean;
  noindex: boolean;
  metaNoindex: boolean; // <meta name="robots|<bot>" content="noindex">
  headerNoindex: boolean; // X-Robots-Tag: noindex
  robotsMeta: string | null;
  og: Record<string, string>;
  twitter: Record<string, string>;
  jsonLdValid: number;
  jsonLdInvalid: number;
  hreflang: Hreflang[];
  favicons: string[];
  scriptCount: number;
  stylesheetCount: number;
  mixedContent: string[]; // http:// subresources on an https page
  images: PageImage[];
  linkCount: number;
  wordCount: number; // words of main content (navigation, header, footer and sidebars left out)
  /** Every visible word on the page, menus and footer included: how Ubersuggest and similar tools count. Absent in facts stored before it was added. */
  wordCountAll?: number;
  textHtmlRatio: number;
  contentHash: string | null;
  /** MinHash signature (base64) of the main text's 3-word shingles, for near-duplicate detection (see similarity.ts). */
  minhash?: string | null;
  pagination: string[]; // rel=next / rel=prev targets
  appShell: boolean; // looks like a JavaScript app shell (content checks may be unreliable)
  rendered: boolean; // content facts come from a Playwright render
}

export interface ExtractedAuditLink {
  targetUrl: string;
  anchorText: string;
  isInternal: boolean;
  nofollow: boolean;
  kind: 'a' | 'img';
}

/** One requested URL (page, resource or external), with its HTML facts when it was a parsed page. */
export interface UrlFact {
  url: string;
  kind: UrlKind;
  finalUrl: string | null;
  statusCode: number | null;
  finalStatus: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  redirectChain: RedirectHop[];
  contentType: string | null;
  contentEncoding: string | null;
  ttfbMs: number | null;
  loadMs: number | null;
  htmlBytes: number | null;
  inSitemap: boolean;
  isHtml: boolean;
  /** Disallowed by robots.txt (not fetched, unless the audit was set to ignore robots.txt). */
  robotsBlocked: boolean;
  html: HtmlFacts | null;
}

export interface LinkFact {
  sourceUrl: string;
  targetUrl: string;
  anchorText: string | null;
  kind: 'a' | 'img';
  isInternal: boolean;
  nofollow: boolean;
}

export interface ProbeResult {
  url: string;
  status: number | null;
  firstHopStatus: number | null;
  finalUrl: string | null;
  error: string | null;
}

export interface SiteFacts {
  origin: string; // website base URL
  homepage: string; // normalized
  isHttps: boolean;
  robots: { status: 'found' | 'missing' | 'unreachable'; httpStatus: number | null; sitemaps: string[]; blocksAll: boolean };
  sitemap: {
    declaredInRobots: string[];
    filesRead: string[];
    errors: { url: string; message: string }[];
    urlCount: number;
    truncated: boolean;
  };
  httpProbe: ProbeResult | null; // http:// homepage (does it 301 to https?)
  httpsProbe: ProbeResult | null; // https:// homepage when the site is http
  altHostProbe: ProbeResult | null; // www / non-www twin
  ssl: { checked: boolean; valid: boolean | null; error: string | null; validTo: string | null; daysLeft: number | null } | null;
  favicon: { url: string; status: number | null; declared: boolean; error: string | null } | null;
  /** URLs not crawled because of a limit; checks use this to explain gaps. */
  limits: { pageLimitReached: boolean; timeLimitReached: boolean; patternCapped: number; urlChecksCapped: number };
  robotsBlocked: string[]; // internal URLs found but disallowed by robots.txt
  /** Query-parameter URL patterns: every URL discovered for the pattern, crawled or not (capped crawls still count). */
  paramPatterns: { pattern: string; discovered: number; examples: string[] }[];
}

/** Read-only view handed to every check. */
export type PageBucket = 'successful' | 'redirected' | 'broken' | 'blocked';
export type BlockedReason = 'robots_txt' | 'meta_robots' | 'x_robots_tag' | 'canonicalised' | 'non_html';

export interface AuditContext {
  t: AuditThresholds;
  site: SiteFacts;
  urls: Map<string, UrlFact>;
  links: LinkFact[];
  /** Internal HTML pages that returned 2xx and were parsed (the audited "pages"). */
  pages: (UrlFact & { html: HtmlFacts })[];
  /** Internal URLs that redirect: url → final url. */
  redirectTarget: Map<string, string>;
  /** Distinct internal source pages linking to each (resolved) target. */
  incoming: Map<string, Set<string>>;
  /** Link sources per raw target URL (any kind). */
  sourcesOf: (target: string) => LinkFact[];
  /** Clicks from the homepage, over followed internal links. Missing = unreachable by links. */
  depth: Map<string, number>;
  /** Resolve a URL through internal redirects. */
  resolve: (url: string) => string;
  /** Pages Discovered bucket and blocked reasons for every internal page URL. */
  classify: (u: UrlFact) => { bucket: PageBucket; reasons: BlockedReason[] };
  /** Pages whose canonical points to a different URL (not real duplicates). */
  isCanonicalised: (p: UrlFact & { html: HtmlFacts }) => boolean;
}

export interface AffectedItem {
  url: string;
  details?: Record<string, unknown>;
  /** Identity for comparing audits (default: url). */
  key?: string;
}

export interface CheckResult {
  affected: AffectedItem[];
  /** The check does not apply to this site (e.g. no hreflang used). */
  notApplicable?: string;
  /** Pages the check could not evaluate, and why. */
  skipped?: { url: string; reason: string }[];
  /** Short note shown with the result (e.g. a limit that reduced coverage). */
  note?: string;
  /** Check-specific extras stored with the result (e.g. duplicates already handled by a canonical tag). */
  extra?: Record<string, unknown>;
}

export interface CheckColumn {
  key: string;
  label: string;
  format?: 'ms' | 'bytes' | 'number' | 'url' | 'list' | 'percent';
}

export type CheckCategory =
  | 'Crawlability'
  | 'Site & security'
  | 'Titles'
  | 'Meta descriptions'
  | 'Headings & content'
  | 'URLs'
  | 'Canonical & indexing'
  | 'Performance'
  | 'Images'
  | 'Mobile, social & technical';

export interface CheckMeta {
  type: string; // stable issueType, snake_case
  category: CheckCategory;
  severity: Severity;
  difficulty: Difficulty;
  impact: Impact;
  /** What is counted: "335 pages", "12 links" ... */
  unit: 'page' | 'link' | 'image' | 'url' | 'site';
  /** Row text after the count: "with a <title> tag that is too long". */
  label: string;
  /** Shown under "SEO checks passed". */
  passedLabel: string;
  explanation: { what: string; why: string; fix: string[] };
  /** Detail columns for the View Details table and CSV. */
  columns: CheckColumn[];
  /** Duplicate-style issues: rows share details.groupKey and the details page groups them by details[groupLabel]. */
  groupBy?: { label: string; field: string };
}

export interface Check extends CheckMeta {
  run(ctx: AuditContext): CheckResult;
}
