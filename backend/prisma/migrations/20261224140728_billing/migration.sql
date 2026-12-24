-- CreateEnum
CREATE TYPE "BillingInterval" AS ENUM ('MONTH', 'YEAR');

-- CreateEnum
CREATE TYPE "PaymentMode" AS ENUM ('TEST', 'LIVE');

-- CreateEnum
CREATE TYPE "FeatureKind" AS ENUM ('LIMIT', 'QUOTA', 'CAP', 'FLAG');

-- CreateEnum
CREATE TYPE "UsageResetInterval" AS ENUM ('NONE', 'MONTH');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('INCOMPLETE', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "RenewalMode" AS ENUM ('MANUAL', 'AUTO');

-- CreateEnum
CREATE TYPE "SubscriptionSource" AS ENUM ('PURCHASE', 'PROMO');

-- CreateEnum
CREATE TYPE "PaymentOrderPurpose" AS ENUM ('NEW', 'RENEWAL', 'UPGRADE');

-- CreateEnum
CREATE TYPE "PaymentOrderStatus" AS ENUM ('CREATED', 'PAID', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'PROCESSED', 'FAILED');

-- CreateEnum
CREATE TYPE "WebhookEventStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED');

-- CreateEnum
CREATE TYPE "UsageRecordStatus" AS ENUM ('CONSUMED', 'RELEASED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isPlatformAdmin" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Plan" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tagline" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "isFree" BOOLEAN NOT NULL DEFAULT false,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "highlighted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanPrice" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "interval" "BillingInterval" NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "amountMinor" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retiredAt" TIMESTAMP(3),

    CONSTRAINT "PlanPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanPriceProviderRef" (
    "id" TEXT NOT NULL,
    "priceId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "mode" "PaymentMode" NOT NULL,
    "providerPlanId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanPriceProviderRef_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Feature" (
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "kind" "FeatureKind" NOT NULL,
    "unit" TEXT NOT NULL,
    "resetInterval" "UsageResetInterval" NOT NULL DEFAULT 'NONE',
    "isAi" BOOLEAN NOT NULL DEFAULT false,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "isProductionReady" BOOLEAN NOT NULL DEFAULT true,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Feature_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "PlanFeature" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "featureKey" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "limit" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanFeature_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "priceId" TEXT,
    "interval" "BillingInterval",
    "status" "SubscriptionStatus" NOT NULL,
    "renewalMode" "RenewalMode" NOT NULL,
    "source" "SubscriptionSource" NOT NULL DEFAULT 'PURCHASE',
    "provider" TEXT,
    "mode" "PaymentMode",
    "providerSubscriptionId" TEXT,
    "providerStatus" TEXT,
    "providerEventAt" TIMESTAMP(3),
    "amountMinor" INTEGER,
    "currency" CHAR(3),
    "currentPeriodStart" TIMESTAMP(3),
    "currentPeriodEnd" TIMESTAMP(3),
    "graceUntil" TIMESTAMP(3),
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "cancelledAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "endedReason" TEXT,
    "scheduledPlanId" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentOrder" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" "PaymentOrderPurpose" NOT NULL,
    "planId" TEXT NOT NULL,
    "priceId" TEXT NOT NULL,
    "interval" "BillingInterval" NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "provider" TEXT NOT NULL,
    "mode" "PaymentMode" NOT NULL,
    "providerOrderId" TEXT NOT NULL,
    "receipt" TEXT NOT NULL,
    "status" "PaymentOrderStatus" NOT NULL DEFAULT 'CREATED',
    "subscriptionId" TEXT,
    "paidAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "subscriptionId" TEXT,
    "orderId" TEXT,
    "provider" TEXT NOT NULL,
    "mode" "PaymentMode" NOT NULL,
    "providerPaymentId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "PaymentStatus" NOT NULL,
    "method" TEXT,
    "amountRefundedMinor" INTEGER NOT NULL DEFAULT 0,
    "periodStart" TIMESTAMP(3),
    "periodEnd" TIMESTAMP(3),
    "receiptNumber" TEXT,
    "failureReason" TEXT,
    "capturedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Refund" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerRefundId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "RefundStatus" NOT NULL,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "status" "WebhookEventStatus" NOT NULL DEFAULT 'RECEIVED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "payload" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsageCounter" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "featureKey" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UsageCounter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsageRecord" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "featureKey" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "amount" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" "UsageRecordStatus" NOT NULL DEFAULT 'CONSUMED',
    "refType" TEXT,
    "refId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),

    CONSTRAINT "UsageRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingAuditLog" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT,
    "organizationId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlanPrice_planId_isActive_idx" ON "PlanPrice"("planId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "PlanPrice_planId_interval_currency_version_key" ON "PlanPrice"("planId", "interval", "currency", "version");

-- CreateIndex
CREATE UNIQUE INDEX "PlanPriceProviderRef_priceId_provider_mode_key" ON "PlanPriceProviderRef"("priceId", "provider", "mode");

-- CreateIndex
CREATE UNIQUE INDEX "PlanPriceProviderRef_provider_mode_providerPlanId_key" ON "PlanPriceProviderRef"("provider", "mode", "providerPlanId");

-- CreateIndex
CREATE UNIQUE INDEX "PlanFeature_planId_featureKey_key" ON "PlanFeature"("planId", "featureKey");

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_providerSubscriptionId_key" ON "Subscription"("providerSubscriptionId");

-- CreateIndex
CREATE INDEX "Subscription_organizationId_status_idx" ON "Subscription"("organizationId", "status");

-- CreateIndex
CREATE INDEX "Subscription_status_currentPeriodEnd_idx" ON "Subscription"("status", "currentPeriodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentOrder_providerOrderId_key" ON "PaymentOrder"("providerOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentOrder_receipt_key" ON "PaymentOrder"("receipt");

-- CreateIndex
CREATE INDEX "PaymentOrder_organizationId_createdAt_idx" ON "PaymentOrder"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentOrder_status_createdAt_idx" ON "PaymentOrder"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_receiptNumber_key" ON "Payment"("receiptNumber");

-- CreateIndex
CREATE INDEX "Payment_organizationId_createdAt_idx" ON "Payment"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "Payment_status_createdAt_idx" ON "Payment"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_provider_providerPaymentId_key" ON "Payment"("provider", "providerPaymentId");

-- CreateIndex
CREATE INDEX "Refund_organizationId_createdAt_idx" ON "Refund"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_provider_providerRefundId_key" ON "Refund"("provider", "providerRefundId");

-- CreateIndex
CREATE INDEX "WebhookEvent_status_receivedAt_idx" ON "WebhookEvent"("status", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_provider_eventId_key" ON "WebhookEvent"("provider", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "UsageCounter_organizationId_featureKey_periodStart_key" ON "UsageCounter"("organizationId", "featureKey", "periodStart");

-- CreateIndex
CREATE UNIQUE INDEX "UsageRecord_idempotencyKey_key" ON "UsageRecord"("idempotencyKey");

-- CreateIndex
CREATE INDEX "UsageRecord_organizationId_featureKey_periodStart_idx" ON "UsageRecord"("organizationId", "featureKey", "periodStart");

-- CreateIndex
CREATE INDEX "BillingAuditLog_organizationId_createdAt_idx" ON "BillingAuditLog"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "BillingAuditLog_entityType_entityId_idx" ON "BillingAuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "BillingAuditLog_createdAt_idx" ON "BillingAuditLog"("createdAt");

-- AddForeignKey
ALTER TABLE "PlanPrice" ADD CONSTRAINT "PlanPrice_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanPriceProviderRef" ADD CONSTRAINT "PlanPriceProviderRef_priceId_fkey" FOREIGN KEY ("priceId") REFERENCES "PlanPrice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanFeature" ADD CONSTRAINT "PlanFeature_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanFeature" ADD CONSTRAINT "PlanFeature_featureKey_fkey" FOREIGN KEY ("featureKey") REFERENCES "Feature"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_priceId_fkey" FOREIGN KEY ("priceId") REFERENCES "PlanPrice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentOrder" ADD CONSTRAINT "PaymentOrder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentOrder" ADD CONSTRAINT "PaymentOrder_priceId_fkey" FOREIGN KEY ("priceId") REFERENCES "PlanPrice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentOrder" ADD CONSTRAINT "PaymentOrder_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PaymentOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ───────────── Constraints Prisma cannot express ─────────────

ALTER TABLE "PlanPrice" ADD CONSTRAINT "PlanPrice_amount_nonneg" CHECK ("amountMinor" >= 0);
ALTER TABLE "PlanPrice" ADD CONSTRAINT "PlanPrice_version_pos" CHECK ("version" >= 1);
-- One active price per plan, interval and currency.
CREATE UNIQUE INDEX "PlanPrice_one_active" ON "PlanPrice" ("planId", "interval", "currency") WHERE "isActive";

ALTER TABLE "PlanFeature" ADD CONSTRAINT "PlanFeature_limit_nonneg" CHECK ("limit" IS NULL OR "limit" >= 0);

ALTER TABLE "PaymentOrder" ADD CONSTRAINT "PaymentOrder_amount_pos" CHECK ("amountMinor" > 0);
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_amount_nonneg" CHECK ("amountMinor" >= 0 AND "amountRefundedMinor" >= 0 AND "amountRefundedMinor" <= "amountMinor");
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_amount_pos" CHECK ("amountMinor" > 0);
ALTER TABLE "UsageCounter" ADD CONSTRAINT "UsageCounter_used_nonneg" CHECK ("used" >= 0);
ALTER TABLE "UsageRecord" ADD CONSTRAINT "UsageRecord_amount_pos" CHECK ("amount" > 0);

ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_period_order" CHECK ("currentPeriodEnd" IS NULL OR "currentPeriodStart" IS NULL OR "currentPeriodEnd" > "currentPeriodStart");
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_paid_has_price" CHECK ("source" = 'PROMO' OR "status" = 'INCOMPLETE' OR ("priceId" IS NOT NULL AND "amountMinor" IS NOT NULL AND "currency" IS NOT NULL AND "currentPeriodEnd" IS NOT NULL));
-- At most one subscription that grants access per organization.
CREATE UNIQUE INDEX "Subscription_one_current_per_org" ON "Subscription" ("organizationId") WHERE "status" IN ('ACTIVE', 'PAST_DUE');

-- A free plan can never carry an enabled AI feature, whatever the admin UI or a script tries.
CREATE FUNCTION billing_no_ai_on_free_plan() RETURNS trigger AS $$
BEGIN
  IF NEW."enabled" AND COALESCE(NEW."limit", 1) > 0
     AND EXISTS (SELECT 1 FROM "Plan" p WHERE p."id" = NEW."planId" AND p."isFree")
     AND EXISTS (SELECT 1 FROM "Feature" f WHERE f."key" = NEW."featureKey" AND f."isAi") THEN
    RAISE EXCEPTION 'AI features cannot be enabled on a free plan (plan %, feature %)', NEW."planId", NEW."featureKey"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "PlanFeature_no_ai_on_free" BEFORE INSERT OR UPDATE ON "PlanFeature"
  FOR EACH ROW EXECUTE FUNCTION billing_no_ai_on_free_plan();

-- Also refuse turning a plan with AI grants into a free plan, or a granted feature into an AI feature.
CREATE FUNCTION billing_no_ai_on_free_plan_guard() RETURNS trigger AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "PlanFeature" pf JOIN "Plan" p ON p."id" = pf."planId" JOIN "Feature" f ON f."key" = pf."featureKey"
    WHERE p."isFree" AND f."isAi" AND pf."enabled" AND COALESCE(pf."limit", 1) > 0
  ) THEN
    RAISE EXCEPTION 'AI features cannot be enabled on a free plan' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "Plan_no_ai_on_free" AFTER UPDATE OF "isFree" ON "Plan"
  FOR EACH ROW EXECUTE FUNCTION billing_no_ai_on_free_plan_guard();
CREATE CONSTRAINT TRIGGER "Feature_no_ai_on_free" AFTER UPDATE OF "isAi" ON "Feature"
  FOR EACH ROW EXECUTE FUNCTION billing_no_ai_on_free_plan_guard();

-- ───────────── Initial catalogue (approved prices; limits are editable by a platform admin) ─────────────

INSERT INTO "Plan" ("id", "name", "tagline", "description", "sortOrder", "isFree", "isPublic", "isActive", "highlighted", "updatedAt") VALUES
  ('free',   'Free',   'For trying RankFix on one site',        'Every working SEO tool, with small monthly limits. No card needed.', 0, true,  true, true, false, now()),
  ('basic',  'Basic',  'For bloggers and small business sites', 'Higher limits for a few websites.',                                 1, false, true, true, false, now()),
  ('pro',    'Pro',    'For SEO professionals and growing sites','Bigger audits, longer Search Console history and more websites.',  2, false, true, true, true,  now()),
  ('agency', 'Agency', 'For agencies managing client sites',    'The highest limits, for many client projects and websites.',       3, false, true, true, false, now());

INSERT INTO "PlanPrice" ("id", "planId", "interval", "currency", "amountMinor", "version", "isActive") VALUES
  ('price_basic_month_v1',  'basic',  'MONTH', 'INR',    9900, 1, true),
  ('price_basic_year_v1',   'basic',  'YEAR',  'INR',   99900, 1, true),
  ('price_pro_month_v1',    'pro',    'MONTH', 'INR',   99900, 1, true),
  ('price_pro_year_v1',     'pro',    'YEAR',  'INR',  999900, 1, true),
  ('price_agency_month_v1', 'agency', 'MONTH', 'INR',  249900, 1, true),
  ('price_agency_year_v1',  'agency', 'YEAR',  'INR', 2499900, 1, true);

INSERT INTO "Feature" ("key", "name", "description", "kind", "unit", "resetInterval", "isAi", "isEnabled", "isProductionReady", "isPublic", "sortOrder", "updatedAt") VALUES
  ('free_page_check',      'Free one-page SEO check', '297 checks on any URL, no account needed.',                         'FLAG',  'access',   'NONE',  false, true,  true,  true,  10, now()),
  ('projects',             'Projects',                'Separate workspaces, for example one per client.',                   'LIMIT', 'projects', 'NONE',  false, true,  true,  true,  20, now()),
  ('websites',             'Websites',                'Websites you can add across all projects.',                          'LIMIT', 'websites', 'NONE',  false, true,  true,  true,  30, now()),
  ('site_audits',          'Site audits',             'Technical SEO audits (70 checks) started per month.',                'QUOTA', 'audits',   'MONTH', false, true,  true,  true,  40, now()),
  ('audit_max_pages',      'Pages per audit',         'Most pages one site audit crawls.',                                  'CAP',   'pages',    'NONE',  false, true,  true,  true,  50, now()),
  ('content_crawls',       'Content crawls',          'Crawls that read your pages and track their versions, per month.',   'QUOTA', 'crawls',   'MONTH', false, true,  true,  true,  60, now()),
  ('crawl_max_pages',      'Pages per crawl',         'Most pages one content crawl reads.',                                'CAP',   'pages',    'NONE',  false, true,  true,  true,  70, now()),
  ('gsc_syncs',            'Search Console syncs',    'Search Console data syncs per month (one per website).',             'QUOTA', 'syncs',    'MONTH', false, true,  true,  true,  80, now()),
  ('gsc_history_days',     'Search Console history',  'Days of Search Console data one sync can fetch (Google keeps 16 months).', 'CAP', 'days', 'NONE',  false, true,  true,  true,  90, now()),
  ('opportunity_scans',    'Opportunity scans',       'Scans that find pages close to ranking, per month.',                 'QUOTA', 'scans',    'MONTH', false, true,  true,  true, 100, now()),
  ('exports',              'CSV exports',             'Audit issue and page exports per month.',                            'QUOTA', 'exports',  'MONTH', false, true,  true,  true, 110, now()),
  -- Unfinished: hidden, disabled, not production-ready. Never enabled on a free plan (see triggers above).
  ('ai_requests',          'AI analysis and drafts',  'AI analysis of opportunities and AI-written drafts.',                'QUOTA', 'requests', 'MONTH', true,  false, false, false, 200, now());

INSERT INTO "PlanFeature" ("id", "planId", "featureKey", "enabled", "limit", "updatedAt")
SELECT 'pf_' || v.plan || '_' || v.feature, v.plan, v.feature, v.enabled, v.lim, now()
FROM (VALUES
  ('free','free_page_check',true,NULL), ('basic','free_page_check',true,NULL), ('pro','free_page_check',true,NULL), ('agency','free_page_check',true,NULL),
  ('free','projects',true,1),           ('basic','projects',true,3),           ('pro','projects',true,10),          ('agency','projects',true,30),
  ('free','websites',true,1),           ('basic','websites',true,3),           ('pro','websites',true,10),          ('agency','websites',true,30),
  ('free','site_audits',true,4),        ('basic','site_audits',true,20),       ('pro','site_audits',true,60),       ('agency','site_audits',true,150),
  ('free','audit_max_pages',true,100),  ('basic','audit_max_pages',true,500),  ('pro','audit_max_pages',true,2000), ('agency','audit_max_pages',true,3000),
  ('free','content_crawls',true,4),     ('basic','content_crawls',true,20),    ('pro','content_crawls',true,60),    ('agency','content_crawls',true,150),
  ('free','crawl_max_pages',true,100),  ('basic','crawl_max_pages',true,500),  ('pro','crawl_max_pages',true,1000), ('agency','crawl_max_pages',true,2000),
  ('free','gsc_syncs',true,8),          ('basic','gsc_syncs',true,60),         ('pro','gsc_syncs',true,240),        ('agency','gsc_syncs',true,600),
  ('free','gsc_history_days',true,90),  ('basic','gsc_history_days',true,180), ('pro','gsc_history_days',true,480), ('agency','gsc_history_days',true,480),
  ('free','opportunity_scans',true,10), ('basic','opportunity_scans',true,60), ('pro','opportunity_scans',true,300), ('agency','opportunity_scans',true,1000),
  ('free','exports',true,10),           ('basic','exports',true,100),          ('pro','exports',true,500),          ('agency','exports',true,2000),
  ('free','ai_requests',false,0),       ('basic','ai_requests',false,0),       ('pro','ai_requests',false,0),       ('agency','ai_requests',false,0)
) AS v(plan, feature, enabled, lim);
