export type OrgRole = "OWNER" | "ADMIN" | "EDITOR" | "VIEWER";

export interface User {
  id: string;
  email: string;
  name: string | null;
}

export interface Me {
  user: User;
  organizations: { id: string; name: string; role: OrgRole }[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  organizationId: string;
  organizationName: string;
  role: OrgRole;
  createdAt: string;
}

export interface Website {
  id: string;
  projectId: string;
  baseUrl: string;
  hostname: string;
  blogPathPrefix: string | null;
  updateProvider: "SITE_UPDATE_API";
  updateEndpointUrl: string | null;
  hasUpdateSecret: boolean;
  lastCrawledAt: string | null;
  createdAt: string;
}

export type SyncStatus = "IDLE" | "QUEUED" | "RUNNING" | "FAILED";

export interface GscPropertyMapping {
  id: string;
  websiteId: string;
  siteUrl: string;
  permissionLevel: string;
  syncStatus: SyncStatus;
  syncError: string | null;
  lastSyncedAt: string | null;
  lastSyncedDate: string | null;
  website: { baseUrl: string; hostname: string };
}

export interface GscStatus {
  connected: boolean;
  revoked: boolean;
  /** A user disconnected; synced data was kept. */
  disconnected: boolean;
  googleEmail: string | null;
  connectedAt: string | null;
  properties: GscPropertyMapping[];
}

export interface GscAvailableProperty {
  siteUrl: string;
  permissionLevel: string;
  matchingWebsiteIds: string[];
  mappedWebsiteIds: string[];
}

export interface Metrics {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number | null;
}

export interface SitePerformance {
  window: { start: string; end: string };
  totals: Metrics;
  daily: (Metrics & { date: string })[];
  pages: (Metrics & { page: string })[];
}

export type CrawlStatus = "PENDING" | "RUNNING" | "COMPLETED" | "PARTIAL" | "FAILED" | "CANCELLED";
export type PageStatus = "ACTIVE" | "GONE" | "EXCLUDED" | "REDIRECTED" | "ERROR";
export type ExtractionMethod = "HTTP_CHEERIO" | "PLAYWRIGHT";

export interface CrawlJob {
  id: string;
  websiteId: string;
  status: CrawlStatus;
  discoveryMethod: string | null;
  robotsFound: boolean | null;
  pagesDiscovered: number;
  pagesProcessed: number;
  pagesSucceeded: number;
  pagesFailed: number;
  pagesSkipped: number;
  pagesCreated: number;
  pagesUpdated: number;
  pagesUnchanged: number;
  renderedPages: number;
  error: string | null;
  cancelRequestedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface CrawlPageResult {
  url: string;
  finalUrl: string | null;
  outcome: "CREATED" | "UPDATED" | "UNCHANGED" | "SKIPPED" | "FAILED";
  httpStatus: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  durationMs: number;
}

export interface CrawlDetail extends CrawlJob {
  failures: CrawlPageResult[];
  skipped: CrawlPageResult[];
}

export interface PageRow {
  id: string;
  url: string;
  status: PageStatus;
  httpStatus: number;
  canonicalUrl: string | null;
  redirectedTo: string | null;
  noindex: boolean;
  lastCrawledAt: string;
  currentVersionNo: number;
  title: string | null;
  wordCount: number | null;
  extractionMethod: ExtractionMethod | null;
}

export interface ContentBlock {
  type: string;
  text: string;
  items?: string[];
  src?: string;
  alt?: string | null;
}

export interface PageDetail {
  id: string;
  url: string;
  status: PageStatus;
  httpStatus: number;
  canonicalUrl: string | null;
  redirectedTo: string | null;
  noindex: boolean;
  lastCrawledAt: string;
  currentVersionNo: number;
  currentVersion: null | {
    id: string;
    versionNo: number;
    title: string | null;
    metaDescription: string | null;
    canonicalUrl: string | null;
    language: string | null;
    robotsMeta: string | null;
    seoMeta: { og: Record<string, string>; twitter: Record<string, string>; charset: string | null; viewport: string | null };
    h1: string | null;
    headings: { level: number; text: string; order: number }[];
    wordCount: number;
    contentHash: string;
    extractionMethod: ExtractionMethod | null;
    crawlerVersion: string | null;
    invalidJsonLd: number;
    createdAt: string;
    pageSections: { sectionKey: string; order: number; heading: string | null; level: number; text: string; wordCount: number; blocks: ContentBlock[] }[];
    links: { targetUrl: string; anchorText: string; isInternal: boolean; inContent: boolean; rel: string[]; nofollow: boolean }[];
    images: { src: string; alt: string | null; title: string | null; width: number | null; height: number | null; inContent: boolean }[];
    structuredData: { types: string[]; data: unknown }[];
  };
}

export interface PageVersion {
  id: string;
  versionNo: number;
  source: string;
  title: string | null;
  wordCount: number;
  contentHash: string;
  extractionMethod: ExtractionMethod | null;
  createdAt: string;
}

export type OpportunityType = "LOW_CTR" | "PAGE_ONE_NEAR_TOP" | "HIGH_IMPRESSIONS_LOW_CLICKS" | "PERFORMANCE_DECLINE" | "CONTENT_COVERAGE_SIGNAL";
export type OpportunityStatus =
  | "DETECTED" | "REVIEWED" | "ANALYZING" | "PROPOSED" | "AWAITING_APPROVAL" | "APPROVED" | "APPLYING"
  | "APPLIED" | "MEASURING" | "COMPLETED" | "REJECTED" | "FAILED" | "DISMISSED";

export interface DetectionRun {
  id: string;
  trigger: "MANUAL" | "GSC_SYNC";
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED";
  websitesEvaluated: number;
  pagesEvaluated: number;
  created: number;
  updated: number;
  cleared: number;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface OpportunityRow {
  id: string;
  websiteId: string;
  pageId: string;
  pageUrl: string;
  pageTitle: string | null;
  type: OpportunityType;
  score: number;
  status: OpportunityStatus;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  dateRangeStart: string;
  dateRangeEnd: string;
  reasons: string[];
  lastDetectedAt: string;
}

export interface Evidence {
  type: string;
  primary: boolean;
  metric: string;
  unit: "count" | "percent" | "position";
  value: number;
  threshold?: number;
  thresholdMax?: number;
  comparison?: "<" | ">=" | "between";
  previousValue?: number;
  query?: string;
  missingTerms?: string[];
  text: string;
}

export interface QueryRow {
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number | null;
}

export interface PeriodMetrics extends Metrics {
  start: string;
  end: string;
}

export interface OpportunityDetail extends Omit<OpportunityRow, "reasons"> {
  scoreBreakdown: { component: string; value: number; weight: number; points: number }[];
  metrics: {
    current: PeriodMetrics;
    previous: PeriodMetrics;
    expectedCtr: number | null;
    queryCount: number;
    clickChangePercent: number | null;
    ctrChangePercent: number | null;
    positionChange: number | null;
    summary: string;
  };
  evidence: Evidence[];
  topQueries: QueryRow[];
  dismissReason: string | null;
  dismissedAt: string | null;
  page: {
    id: string;
    websiteId: string;
    url: string;
    status: PageStatus;
    lastCrawledAt: string;
    title: string | null;
    metaDescription: string | null;
    h1: string | null;
    wordCount: number | null;
    versionNo: number | null;
  };
}

// ── Phase 5/6: AI analysis & human review ──

export type AnalysisState = "NO_ANALYSIS" | "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "STALE";
export type RecommendationType = "TITLE" | "META_DESCRIPTION" | "HEADING" | "SECTION_EXPANSION" | "MISSING_TOPIC" | "CLARIFICATION" | "INTERNAL_LINK" | "INTRODUCTION";
export type ChangeType = "TITLE" | "META_DESCRIPTION" | "H1" | "SECTION_HEADING" | "SECTION_CONTENT";
export type RejectionReason = "NOT_RELEVANT" | "INCORRECT" | "ALREADY_ADDRESSED" | "NOT_WORTH_CHANGING" | "OTHER";

export interface AIRun {
  id: string;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED";
  model: string;
  promptVersion: string;
  attempts: number;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface Recommendation {
  type: RecommendationType;
  recommendation: string;
  rationale: string;
  evidence: string[];
  targetSection: string | null;
  priority: "HIGH" | "MEDIUM" | "LOW";
  /** AI-drafted replacement copy (validated); absent on analyses before recommendation-v2. */
  suggestedValue?: string | null;
}

export type OriginalityAssessment = "NO_MATCHES" | "INFORMATIONAL_MATCHES" | "MINOR_MATCHES" | "SIGNIFICANT_MATCHES";

export interface OriginalityMatch {
  kind: "EXACT" | "NEAR_VERBATIM" | "DUPLICATE_FIELD";
  severity: "INFO" | "MINOR" | "SIGNIFICANT";
  passage: string;
  start: number;
  end: number;
  source: { pageId: string; url: string; field: string; sectionKey: string | null; samePage: boolean; sameWebsite: boolean; excerpt: string };
  alsoFoundIn: { url: string; field: string }[];
  words: number;
  longestRunWords: number;
  textCoverage: number;
  attributed: boolean;
  explanation: string;
}

export interface OriginalityCheck {
  id: string;
  status: "CHECKED" | "CHECK_FAILED";
  assessment: OriginalityAssessment | null;
  overlapRatio: number | null;
  matches: OriginalityMatch[];
  corpusPages: number | null;
  checker: string;
  checkerVersion: string;
  checkedAt: string;
  reusableUntil: string;
  limitations: string[];
  error: { code: string; message: string | null } | null;
  text: string;
  changeType: ChangeType;
  targetSection: string | null;
  draftId: string | null;
}

/** A draft the reviewer may start from. revision 0 (id null) is the analysis's own draft. */
export interface Draft {
  id: string | null;
  revision: number;
  value: string;
  note: string | null;
  createdAt: string | null;
  promptVersion: string | null;
  validation: { passed: boolean; checkedAt: string; metrics?: BodyMetrics } | null;
}

/** How a body rewrite compares with the original section (computed on the server). */
export interface BodyMetrics {
  originalWords: number;
  draftWords: number;
  lengthChange: number;
  changeRatio: number;
  termOverlap: number;
  factPreservation: number;
  paragraphs: number;
}

export interface Analysis {
  id: string;
  createdAt: string;
  model: string;
  pageVersionId: string | null;
  pageVersionNo: number | null;
  stale: boolean;
  staleReason: "PAGE_VERSION_CHANGED" | "EVIDENCE_CHANGED" | null;
  summary: string;
  evidenceSufficient: boolean;
  insufficientEvidenceNotes: string[];
  observations: { type: string; statement: string; evidence: string[] }[];
  interpretations: { statement: string; basedOn: string[]; confidence: number }[];
  searchIntent: { query: string; intent: string; confidence: number; reasoning: string }[];
  contentGaps: { topic: string; relatedQueries: string[]; evidence: string; confidence: number }[];
  areasForInvestigation: string[];
  caveats: string[];
}

export interface Proposal {
  id: string;
  changeType: ChangeType;
  targetSection: string | null;
  currentValue: string | null;
  proposedValue: string;
  source: "AI_RECOMMENDATION" | "HUMAN_EDITED" | "AI_DRAFT";
  draftId: string | null;
  originalityCheckId: string | null;
  originalityStatus: "NOT_CHECKED" | "CHECKED" | "CHECK_FAILED" | null;
  originalityAcknowledgedAt: string | null;
  revision: number;
  status: "AWAITING_APPROVAL" | "APPROVED" | "REJECTED" | "APPLIED" | "SUPERSEDED" | "FAILED";
  pageVersionId: string;
  pageVersionNo: number;
  matchesCurrentPageVersion: boolean;
  approvedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  apply: ProposalApply;
}

/** Pre-change Search Console metrics stored when the change was marked applied (Phase 7a). */
export interface ApplyBaseline {
  windowStart: string;
  windowEnd: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number | null;
  daysWithData: number | null;
  dataComplete: boolean;
  capturedAt: string;
}

export type ApplyRunStatus = "APPLYING" | "AWAITING_CHANGE" | "APPLIED" | "FAILED";

export interface ApplyRun {
  id: string;
  status: ApplyRunStatus;
  verificationError: string | null;
  verificationDetail: { liveVersionNo?: number; httpStatus?: number | null; explanation?: string | null; finalUrl?: string | null } | null;
  verificationAttempts: number;
  lastCheckedAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
  retryable: boolean;
  baseline: ApplyBaseline | null;
  /** Post-change measurement (Phase 8); present for verified runs. */
  measurement: MeasurementReport | null;
}

export interface MeasuredWindow {
  window: { start: string; end: string };
  clicks: number;
  impressions: number;
  ctr: number | null;
  position: number | null;
  daysWithData: number | null;
  dataComplete: boolean;
}

export type MeasurementWarning = "BASELINE_INCOMPLETE" | "POST_INCOMPLETE" | "LOW_VOLUME" | "NO_IMPRESSIONS";

export interface MeasurementReport {
  status: "MEASURED" | "PENDING" | "NOT_MEASURABLE";
  reason: "AWAITING_FINAL_DATA" | "SYNC_BEHIND" | "GSC_DISCONNECTED" | "NO_BASELINE" | "PROPERTY_CHANGED" | "NOT_VERIFIED" | null;
  baseline: MeasuredWindow | null;
  post: MeasuredWindow | null;
  plannedPost?: { start: string; end: string } | null;
  readyOn?: string | null;
  excluded: { start: string; end: string } | null;
  comparable: boolean;
  warnings: MeasurementWarning[];
  difference: { clicks: number; impressions: number; ctr: number | null; position: number | null } | null;
  caveat: string;
}

export interface ProposalApply {
  canMarkApplied: boolean;
  canRetry: boolean;
  run: ApplyRun | null;
}

export interface RecommendationReview {
  id: string;
  index: number;
  status: "PENDING" | "EDITED" | "APPROVED" | "REJECTED";
  original: Recommendation;
  edited: Recommendation | null;
  effective: Recommendation;
  editedAt: string | null;
  reviewedAt: string | null;
  rejectionReason: RejectionReason | null;
  rejectionNote: string | null;
  suggestedChangeType: ChangeType | null;
  currentValue: string | null;
  draftable: boolean;
  draftTarget: "TITLE" | "META_DESCRIPTION" | "H1" | "SECTION_HEADING" | "INTRODUCTION" | "SECTION_BODY" | null;
  draft: Draft | null;
  bodyComparison: { sectionKey: string; heading: string | null; original: string; metrics: BodyMetrics | null } | null;
  drafts: Draft[];
  /** Why the analysis's draft was discarded by validation (empty when it was kept or none was written). */
  draftIssues: string[];
  draftRegenerationsLeft: number;
  originality: { applies: boolean; policy: "off" | "warn" | "require_ack" | "block"; requireCheck: boolean; checks: OriginalityCheck[] };
  proposals: Proposal[];
}

export interface ReviewPayload {
  opportunity: OpportunityDetail;
  page: {
    id: string;
    url: string;
    status: PageStatus;
    lastCrawledAt: string;
    currentVersionId: string | null;
    currentVersion: null | {
      id: string;
      versionNo: number;
      title: string | null;
      metaDescription: string | null;
      canonicalUrl: string | null;
      h1: string | null;
      headings: { level: number; text: string; order: number }[];
      wordCount: number;
      createdAt: string;
      pageSections: { sectionKey: string; heading: string | null; level: number; wordCount: number }[];
    };
  };
  analysisState: AnalysisState;
  canAbandon: boolean;
  latestRun: AIRun | null;
  analysis: Analysis | null;
  recommendations: RecommendationReview[];
}

// ── Site Audit ──
export type AuditStatus = "PENDING" | "RUNNING" | "COMPLETED" | "PARTIAL" | "FAILED" | "CANCELLED";
export type AuditSeverity = "CRITICAL" | "WARNING" | "RECOMMENDATION";
export type AuditDifficulty = "EASY" | "MODERATE" | "HARD";
export type AuditImpact = "LOW" | "MEDIUM" | "HIGH";
export type PageBucket = "successful" | "redirected" | "broken" | "blocked";
export type BlockedReason = "robots_txt" | "meta_robots" | "x_robots_tag" | "canonicalised" | "non_html";

export interface SiteAudit {
  id: string;
  websiteId: string;
  status: AuditStatus;
  mode: "site" | "single";
  targetUrl: string | null;
  phase: string | null;
  config: { maxPages?: number };
  pagesDiscovered: number;
  pagesCrawled: number;
  pagesFailed: number;
  linksChecked: number;
  score: number | null;
  previousAuditId: string | null;
  previousScore: number | null;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface AuditListItem {
  id: string;
  status: AuditStatus;
  mode: "site" | "single";
  targetUrl: string | null;
  score: number | null;
  pagesCrawled: number;
  createdAt: string;
  completedAt: string | null;
}

export interface CheckColumn {
  key: string;
  label: string;
  format?: "ms" | "bytes" | "number" | "url" | "list" | "percent";
}

export interface AuditCheck {
  type: string;
  category: string;
  severity: AuditSeverity;
  difficulty: AuditDifficulty;
  impact: AuditImpact;
  unit: "page" | "link" | "image" | "url" | "site";
  label: string;
  passedLabel: string;
  explanation: { what: string; why: string; fix: string[] };
  columns: CheckColumn[];
  groupBy?: { label: string; field: string };
  status: "PASSED" | "FAILED" | "NOT_APPLICABLE" | "ERROR" | null;
  count: number;
  pages: number;
  ignored: number;
  previous: number | null;
  added: number | null;
  removed: number | null;
  note: string | null;
  skippedCount: number;
  handledByCanonical: number;
}

export interface AuditOverview {
  audit: SiteAudit;
  band: { min: number; key: "sound" | "quick_fixes" | "structural"; label: string } | null;
  counters: {
    pagesCrawled: number;
    critical: number;
    warnings: number;
    recommendations: number;
    blocked: number;
    redirects: number;
    broken: number;
    newCritical: number;
  } | null;
  pagesDiscovered: { buckets: Record<PageBucket, number>; reasons: Record<BlockedReason, number>; total: number } | null;
  topIssues: { type: string; pages: number; count: number; label: string; unit: AuditCheck["unit"]; severity: AuditSeverity; difficulty: AuditDifficulty; impact: AuditImpact }[];
  checks: AuditCheck[];
  history: { id: string; score: number; createdAt: string }[];
  site: { limits?: { pageLimitReached: boolean; timeLimitReached: boolean; patternCapped: number; urlChecksCapped: number } } | null;
  speed: SpeedSummary | null;
  reasonLabels: Record<BlockedReason, string>;
}

export interface SpeedSummary {
  sampled: number;
  method: string;
  desktop: { loadMs: number | null; lcpMs: number | null; fcpMs: number | null; ttfbMs: number | null };
  mobile: { loadMs: number | null; lcpMs: number | null; fcpMs: number | null; ttfbMs: number | null };
  slowest: { url: string; loadMs: number | null; lcpMs: number | null; pageBytes: number | null; causes: string[]; psiScore: number | null }[];
  pageSpeedInsights: { enabled: boolean; tested: number };
  failed: number;
}

export interface SpeedRow {
  id: string;
  url: string;
  device: "desktop" | "mobile";
  ttfbMs: number | null;
  fcpMs: number | null;
  lcpMs: number | null;
  loadMs: number | null;
  pageBytes: number | null;
  requests: number | null;
  causes: string[];
  psiScore: number | null;
  error: string | null;
}

export interface AuditIssueRow {
  id: string;
  issueType: string;
  url: string;
  details: Record<string, unknown> | null;
  ignored: boolean;
  severity: AuditSeverity;
  difficulty: AuditDifficulty;
  impact: AuditImpact;
}

export interface IssueCheckMeta extends Omit<AuditCheck, "status" | "count" | "pages" | "ignored" | "previous" | "added" | "removed" | "skippedCount" | "handledByCanonical"> {
  truncated: boolean;
  skipped: { count: number; items: { url: string; reason: string }[] } | null;
  handledByCanonical: { url: string; canonical: string; value?: string }[];
}

export type AuditIssuesResponse =
  | { check: IssueCheckMeta | null; grouped: false; total: number; page: number; pageSize: number; items: AuditIssueRow[] }
  | { check: IssueCheckMeta | null; grouped: true; totalRows: number; totalGroups: number; page: number; pageSize: number; groups: { key: string; label: string; count: number; items: AuditIssueRow[] }[] };

export interface AuditPageRow {
  id: string;
  url: string;
  kind: string;
  status: number | string | null;
  finalUrl: string | null;
  bucket: PageBucket;
  reasons: string[];
  title: string | null;
  wordCount: number | null;
  loadMs: number | null;
  incomingLinks: number | null;
  depth: number | null;
}

export interface AuditSettings {
  maxPages: number;
  includePatterns: string[];
  excludePatterns: string[];
  respectRobots: boolean;
  device: "desktop" | "mobile";
  ignoreParams: boolean;
  speedTest: boolean;
  speedSampleSize: number;
}

export interface FixGuide {
  explanation: { what: string; why: string; fix: string[] };
  issueType: string;
  url: string;
  current: string[];
  steps: string[];
  ai: { available: boolean; reason: string };
}
