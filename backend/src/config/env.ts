import 'dotenv/config';
import { isIP } from 'node:net';
import { z } from 'zod';

/** `KEY=` in a .env file means unset. */
const emptyToUndefined = (v: unknown) => (v === '' ? undefined : v);

const PROXY_NAMES = new Set(['loopback', 'linklocal', 'uniquelocal']);
const isProxyEntry = (s: string) => {
  if (PROXY_NAMES.has(s)) return true;
  const [addr, prefix, extra] = s.split('/');
  if (extra !== undefined || !addr || !isIP(addr)) return false;
  return prefix === undefined || /^\d{1,3}$/.test(prefix);
};

/**
 * Express "trust proxy": which peers may set X-Forwarded-For (and so req.ip, which keys the rate limits).
 * false/0: ignore X-Forwarded-For · N: trust N hops · list: trust only these addresses, subnets or
 * loopback/linklocal/uniquelocal. Blanket "true" is refused: it lets any client choose its own IP.
 */
export const TrustProxy = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .default('loopback')
    .transform((raw, ctx): boolean | number | string => {
      const v = raw.trim().toLowerCase();
      if (v === 'false' || v === '0') return false;
      if (v === 'true') {
        ctx.addIssue({ code: 'custom', message: 'TRUST_PROXY=true trusts any client; use a hop count or proxy addresses' });
        return z.NEVER;
      }
      if (/^\d+$/.test(v)) return Number(v);
      const entries = v.split(',').map((s) => s.trim());
      if (!entries.every(isProxyEntry)) {
        ctx.addIssue({ code: 'custom', message: 'TRUST_PROXY must be false, a hop count, or a comma-separated list of IPs/CIDRs/loopback/linklocal/uniquelocal' });
        return z.NEVER;
      }
      return entries.join(',');
    }),
);

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  FRONTEND_ORIGIN: z.string().url().default('http://localhost:3100'),
  TRUST_PROXY: TrustProxy,
  JWT_ACCESS_SECRET: z.string().min(32),
  ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'ENCRYPTION_KEY must be 32 bytes, base64-encoded'),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  REDIS_URL: z.string().url().default('redis://localhost:6380'),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  GOOGLE_REDIRECT_URI: z.string().url().default('http://localhost:4000/api/gsc/oauth/callback'),
  GSC_INITIAL_SYNC_DAYS: z.coerce.number().int().min(1).max(480).default(90),
  CRAWLER_USER_AGENT: z.string().min(3).default('RankFixBot/1.0'),
  // Server ceiling. The per-plan cap (crawl_max_pages) applies below it.
  CRAWLER_MAX_PAGES: z.coerce.number().int().min(1).max(10_000).default(2000),
  CRAWLER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  CRAWLER_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(15_000),
  CRAWLER_DELAY_MS: z.coerce.number().int().min(0).max(60_000).default(500),
  CRAWLER_MAX_DURATION_MS: z.coerce.number().int().min(10_000).default(30 * 60_000),
  CRAWLER_MAX_RESPONSE_BYTES: z.coerce.number().int().min(10_000).default(5 * 1024 * 1024),
  CRAWLER_MIN_CONTENT_WORDS: z.coerce.number().int().min(0).default(80),
  CRAWLER_PLAYWRIGHT_ENABLED: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  CRAWLER_PLAYWRIGHT_MAX_PAGES: z.coerce.number().int().min(0).default(25),
  CRAWLER_PLAYWRIGHT_TIMEOUT_MS: z.coerce.number().int().min(1000).default(20_000),
  // Site audit crawler (thresholds for the checks live in services/site-audit/audit.config.ts)
  AUDIT_USER_AGENT: z.string().min(3).default('RankFixBot/1.0'),
  // Server ceiling. The per-plan cap (audit_max_pages) applies below it.
  AUDIT_MAX_PAGES: z.coerce.number().int().min(1).max(10_000).default(3000),
  AUDIT_MAX_URL_CHECKS: z.coerce.number().int().min(0).max(100_000).default(10_000),
  AUDIT_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(5),
  AUDIT_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(15_000),
  AUDIT_DELAY_MS: z.coerce.number().int().min(0).max(60_000).default(100),
  AUDIT_MAX_DURATION_MS: z.coerce.number().int().min(10_000).default(45 * 60_000),
  AUDIT_RENDER_JS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  AUDIT_SPEED_MAX_SAMPLE: z.coerce.number().int().min(0).max(100).default(100),
  // Optional: Google PageSpeed Insights for the homepage + 10 slowest pages. Skipped when unset.
  // Free one-page audit on the landing page (no account). Per-IP hourly limit and a cap on queued audits.
  FREE_AUDIT_PER_IP_HOUR: z.coerce.number().int().min(1).max(1000).default(10),
  FREE_AUDIT_MAX_QUEUE: z.coerce.number().int().min(1).max(10_000).default(100),
  FREE_AUDIT_CACHE_MINUTES: z.coerce.number().int().min(0).max(1440).default(10),
  PAGESPEED_API_KEY: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(10).optional()),
  // Opportunity engine thresholds (see services/optimization/opportunity.config.ts for meaning)
  OPPORTUNITY_WINDOW_DAYS: z.coerce.number().int().min(7).max(90).default(28),
  OPPORTUNITY_MIN_IMPRESSIONS: z.coerce.number().int().min(1).default(200),
  OPPORTUNITY_LOW_CTR_RATIO: z.coerce.number().gt(0).max(1).default(0.6),
  OPPORTUNITY_LOW_CTR_MAX_POSITION: z.coerce.number().min(1).default(20),
  OPPORTUNITY_LOW_CTR_MIN_IMPRESSIONS: z.coerce.number().int().min(1).default(500),
  OPPORTUNITY_PAGE_ONE_MIN_POSITION: z.coerce.number().min(1).default(4),
  OPPORTUNITY_PAGE_ONE_MAX_POSITION: z.coerce.number().min(1).default(10),
  OPPORTUNITY_PAGE_ONE_MIN_IMPRESSIONS: z.coerce.number().int().min(1).default(300),
  OPPORTUNITY_HIGH_IMPRESSIONS: z.coerce.number().int().min(1).default(5000),
  OPPORTUNITY_HIGH_IMPRESSIONS_MAX_CTR: z.coerce.number().gt(0).max(1).default(0.015),
  OPPORTUNITY_MIN_DECLINE_PERCENT: z.coerce.number().gt(0).max(100).default(25),
  OPPORTUNITY_MIN_QUERY_IMPRESSIONS: z.coerce.number().int().min(1).default(100),
  // AI (Phase 5) via OpenRouter only. Optional so the app boots without AI; analysis is refused until
  // OPENROUTER_API_KEY and AI_MODEL are set.
  OPENROUTER_API_KEY: z.preprocess(emptyToUndefined, z.string().min(20).optional()),
  OPENROUTER_BASE_URL: z.preprocess(emptyToUndefined, z.string().url().default('https://openrouter.ai/api/v1')),
  AI_MODEL: z.preprocess(emptyToUndefined, z.string().min(3).max(200).optional()),
  AI_MAX_TOKENS: z.coerce.number().int().min(1024).max(64_000).default(16_000),
  AI_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(600_000).default(180_000),
  // Retries inside one job attempt (transient errors only). BullMQ adds up to 3 attempts on top.
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(1),
  // json_schema: provider-enforced structured output (recommended). prompt: schema in the system message, for
  // models without structured-output support. Both are Zod-validated and grounding-checked.
  AI_OUTPUT_MODE: z.enum(['json_schema', 'prompt']).default('json_schema'),
  AI_REASONING_EFFORT: z.preprocess(emptyToUndefined, z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']).optional()),
  // AI-drafted replacement copy: per-target length limits (characters) and regenerations per recommendation.
  AI_DRAFT_MAX_TITLE: z.coerce.number().int().min(10).max(200).default(70),
  AI_DRAFT_MAX_META_DESCRIPTION: z.coerce.number().int().min(50).max(400).default(160),
  AI_DRAFT_MAX_H1: z.coerce.number().int().min(10).max(200).default(90),
  AI_DRAFT_MAX_SECTION_HEADING: z.coerce.number().int().min(10).max(200).default(90),
  AI_DRAFT_MAX_INTRODUCTION: z.coerce.number().int().min(100).max(5_000).default(1_200),
  AI_DRAFT_MAX_REGENERATIONS: z.coerce.number().int().min(0).max(20).default(5),
  // Body-section rewrites (section-body-v1). See docs/PHASE5_AI.md "Body-section drafts".
  AI_BODY_MIN_WORDS: z.coerce.number().int().min(1).max(1_000).default(15),
  AI_BODY_MAX_WORDS: z.coerce.number().int().min(20).max(5_000).default(800),
  AI_BODY_MAX_PARAGRAPHS: z.coerce.number().int().min(1).max(50).default(8),
  AI_BODY_MIN_LENGTH_RATIO: z.coerce.number().gt(0).max(1).default(0.6),
  AI_BODY_MAX_LENGTH_RATIO: z.coerce.number().min(1).max(5).default(1.5),
  AI_BODY_LENGTH_SLACK_WORDS: z.coerce.number().int().min(0).max(200).default(25),
  AI_BODY_MAX_CHANGE_RATIO: z.coerce.number().gt(0).max(1).default(0.85),
  AI_BODY_MIN_TERM_OVERLAP: z.coerce.number().min(0).max(1).default(0.4),
  AI_BODY_MIN_FACT_PRESERVATION: z.coerce.number().min(0).max(1).default(1),
  // Post-change measurement (Phase 8). The post window starts this many days after the change was verified (Google
  // must recrawl and re-rank; those days are excluded), and is as long as the baseline window.
  MEASUREMENT_SETTLE_DAYS: z.coerce.number().int().min(0).max(60).default(7),
  // Below this many impressions in either window the comparison is flagged as low-volume (shown, with a warning).
  MEASUREMENT_MIN_IMPRESSIONS: z.coerce.number().int().min(0).default(100),
  // Content originality check (internal corpus only; no external provider). See docs/ORIGINALITY.md.
  ORIGINALITY_CHECKER: z.enum(['internal', 'none']).default('internal'),
  // off: never check · warn: show matches only · require_ack: significant matches need acknowledgment · block: significant matches block approval
  ORIGINALITY_POLICY: z.enum(['off', 'warn', 'require_ack', 'block']).default('require_ack'),
  // When true, approval of checkable text fails if the check itself fails (never treated as "no matches").
  ORIGINALITY_REQUIRE_CHECK: z.preprocess((v) => (v === undefined || v === '' ? undefined : v === 'true' || v === '1'), z.boolean().default(true)),
  ORIGINALITY_MIN_MATCH_WORDS: z.coerce.number().int().min(3).max(20).default(6),
  ORIGINALITY_SIGNIFICANT_RUN_WORDS: z.coerce.number().int().min(4).max(100).default(12),
  ORIGINALITY_SIGNIFICANT_COVERAGE: z.coerce.number().gt(0).max(1).default(0.5),
  ORIGINALITY_COMMON_PHRASE_MIN_PAGES: z.coerce.number().int().min(2).max(1000).default(3),
  ORIGINALITY_COMMON_PHRASE_RATIO: z.coerce.number().gt(0).max(1).default(0.3),
  ORIGINALITY_MAX_CORPUS_PAGES: z.coerce.number().int().min(1).max(50_000).default(2_000),
  // A stored result is reused for approval only while it is this fresh (the corpus may change after a crawl).
  ORIGINALITY_RESULT_TTL_MINUTES: z.coerce.number().int().min(1).max(10_080).default(60),
  // ── Billing (docs/BILLING.md). Off by default: the app runs on the Free plan for everyone and paid checkout is refused.
  BILLING_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  PAYMENT_PROVIDER: z.enum(['razorpay']).default('razorpay'),
  // test uses Razorpay Test Mode keys (rzp_test_…). live needs merchant activation; never switch without it.
  PAYMENT_MODE: z.enum(['test', 'live']).default('test'),
  RAZORPAY_KEY_ID: z.preprocess(emptyToUndefined, z.string().min(8).optional()),
  RAZORPAY_KEY_SECRET: z.preprocess(emptyToUndefined, z.string().min(8).optional()),
  RAZORPAY_WEBHOOK_SECRET: z.preprocess(emptyToUndefined, z.string().min(8).optional()),
  // Automatic renewal through Razorpay Subscriptions. Needs the Subscriptions product enabled on the account and the
  // plans created with `npm run billing:sync-plans`. When false, every purchase is a one-time payment renewed by hand.
  RAZORPAY_SUBSCRIPTIONS_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // Recurring plans created in the Razorpay Dashboard, one per paid price, for the mode in PAYMENT_MODE. They are checked
  // against the database prices (amount, INR, period, interval 1) and recorded by `npm run billing:link-plans`.
  RAZORPAY_BASIC_MONTHLY_PLAN_ID: z.preprocess(emptyToUndefined, z.string().regex(/^plan_[A-Za-z0-9]{6,40}$/).optional()),
  RAZORPAY_BASIC_YEARLY_PLAN_ID: z.preprocess(emptyToUndefined, z.string().regex(/^plan_[A-Za-z0-9]{6,40}$/).optional()),
  RAZORPAY_PRO_MONTHLY_PLAN_ID: z.preprocess(emptyToUndefined, z.string().regex(/^plan_[A-Za-z0-9]{6,40}$/).optional()),
  RAZORPAY_PRO_YEARLY_PLAN_ID: z.preprocess(emptyToUndefined, z.string().regex(/^plan_[A-Za-z0-9]{6,40}$/).optional()),
  RAZORPAY_AGENCY_MONTHLY_PLAN_ID: z.preprocess(emptyToUndefined, z.string().regex(/^plan_[A-Za-z0-9]{6,40}$/).optional()),
  RAZORPAY_AGENCY_YEARLY_PLAN_ID: z.preprocess(emptyToUndefined, z.string().regex(/^plan_[A-Za-z0-9]{6,40}$/).optional()),
  // India-first: only INR is sold. true is refused until international payments are built and approved.
  INTERNATIONAL_PAYMENTS_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .refine((v) => v === 'false', 'International payments are not supported yet; keep INTERNATIONAL_PAYMENTS_ENABLED=false')
    .transform(() => false),
  // Global switch for customer-facing AI. Even when true, AI needs a paid plan that grants it; a free plan never does.
  AI_FEATURES_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // Days of continued access after an automatic renewal fails, while Razorpay retries the charge.
  BILLING_GRACE_DAYS: z.coerce.number().int().min(0).max(30).default(3),
  // When a payment is refunded in full, end the access that payment bought.
  BILLING_REFUND_REVOKES_ACCESS: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  // Shown on payment receipts and legal pages. Leave empty until real details exist; receipts then say "not configured".
  BILLING_SELLER_NAME: z.preprocess(emptyToUndefined, z.string().min(2).max(200).optional()),
  BILLING_SUPPORT_EMAIL: z.preprocess(emptyToUndefined, z.string().email().optional()),
  BILLING_SELLER_ADDRESS: z.preprocess(emptyToUndefined, z.string().min(5).max(500).optional()),
  BILLING_GSTIN: z.preprocess(emptyToUndefined, z.string().regex(/^[0-9A-Z]{15}$/, 'GSTIN must be 15 characters').optional()),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(15 * 60),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', z.flattenError(parsed.error).fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;
