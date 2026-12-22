-- CreateEnum
CREATE TYPE "SiteAuditStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AuditSeverity" AS ENUM ('CRITICAL', 'WARNING', 'RECOMMENDATION');

-- CreateEnum
CREATE TYPE "AuditDifficulty" AS ENUM ('EASY', 'MODERATE', 'HARD');

-- CreateEnum
CREATE TYPE "AuditImpact" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "AuditCheckStatus" AS ENUM ('PASSED', 'FAILED', 'NOT_APPLICABLE', 'ERROR');

-- CreateTable
CREATE TABLE "SiteAudit" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "requestedById" TEXT,
    "status" "SiteAuditStatus" NOT NULL DEFAULT 'PENDING',
    "mode" TEXT NOT NULL DEFAULT 'site',
    "targetUrl" TEXT,
    "phase" TEXT,
    "config" JSONB NOT NULL,
    "pagesDiscovered" INTEGER NOT NULL DEFAULT 0,
    "pagesCrawled" INTEGER NOT NULL DEFAULT 0,
    "pagesFailed" INTEGER NOT NULL DEFAULT 0,
    "linksChecked" INTEGER NOT NULL DEFAULT 0,
    "score" INTEGER,
    "previousAuditId" TEXT,
    "previousScore" INTEGER,
    "siteInfo" JSONB,
    "summary" JSONB,
    "speedSummary" JSONB,
    "error" TEXT,
    "cancelRequestedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteAuditPage" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "finalUrl" TEXT,
    "statusCode" INTEGER,
    "finalStatus" INTEGER,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "redirectChain" JSONB,
    "contentType" TEXT,
    "contentEncoding" TEXT,
    "ttfbMs" INTEGER,
    "loadMs" INTEGER,
    "htmlBytes" INTEGER,
    "inSitemap" BOOLEAN NOT NULL DEFAULT false,
    "isHtml" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT,
    "metaDescription" TEXT,
    "canonical" TEXT,
    "h1s" TEXT[],
    "wordCount" INTEGER,
    "contentHash" TEXT,
    "data" JSONB,
    "bucket" TEXT,
    "blockedReasons" TEXT[],
    "incomingLinks" INTEGER,
    "depth" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteAuditPage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteAuditLink" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "targetUrl" TEXT NOT NULL,
    "anchorText" TEXT,
    "kind" TEXT NOT NULL,
    "isInternal" BOOLEAN NOT NULL,
    "nofollow" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "SiteAuditLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteAuditIssue" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "issueType" TEXT NOT NULL,
    "severity" "AuditSeverity" NOT NULL,
    "difficulty" "AuditDifficulty" NOT NULL,
    "impact" "AuditImpact" NOT NULL,
    "url" TEXT NOT NULL,
    "details" JSONB,
    "ignored" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "SiteAuditIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteAuditCheck" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "issueType" TEXT NOT NULL,
    "status" "AuditCheckStatus" NOT NULL,
    "severity" "AuditSeverity" NOT NULL,
    "affectedCount" INTEGER NOT NULL DEFAULT 0,
    "affectedPages" INTEGER NOT NULL DEFAULT 0,
    "storedCount" INTEGER NOT NULL DEFAULT 0,
    "skipped" JSONB,
    "note" TEXT,
    "extra" JSONB,

    CONSTRAINT "SiteAuditCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteAuditSettings" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "maxPages" INTEGER NOT NULL DEFAULT 500,
    "includePatterns" TEXT[],
    "excludePatterns" TEXT[],
    "respectRobots" BOOLEAN NOT NULL DEFAULT true,
    "device" TEXT NOT NULL DEFAULT 'desktop',
    "ignoreParams" BOOLEAN NOT NULL DEFAULT false,
    "speedTest" BOOLEAN NOT NULL DEFAULT true,
    "speedSampleSize" INTEGER NOT NULL DEFAULT 20,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteAuditSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteAuditIgnore" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "issueType" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteAuditIgnore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteAuditSpeed" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "device" TEXT NOT NULL,
    "ttfbMs" INTEGER,
    "fcpMs" INTEGER,
    "lcpMs" INTEGER,
    "loadMs" INTEGER,
    "pageBytes" INTEGER,
    "requests" INTEGER,
    "causes" TEXT[],
    "psiScore" INTEGER,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteAuditSpeed_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SiteAudit_organizationId_projectId_websiteId_createdAt_idx" ON "SiteAudit"("organizationId", "projectId", "websiteId", "createdAt");

-- CreateIndex
CREATE INDEX "SiteAudit_status_idx" ON "SiteAudit"("status");

-- CreateIndex
CREATE INDEX "SiteAuditPage_auditId_kind_idx" ON "SiteAuditPage"("auditId", "kind");

-- CreateIndex
CREATE INDEX "SiteAuditPage_auditId_bucket_idx" ON "SiteAuditPage"("auditId", "bucket");

-- CreateIndex
CREATE UNIQUE INDEX "SiteAuditPage_auditId_url_key" ON "SiteAuditPage"("auditId", "url");

-- CreateIndex
CREATE INDEX "SiteAuditLink_auditId_targetUrl_idx" ON "SiteAuditLink"("auditId", "targetUrl");

-- CreateIndex
CREATE INDEX "SiteAuditLink_auditId_sourceUrl_idx" ON "SiteAuditLink"("auditId", "sourceUrl");

-- CreateIndex
CREATE INDEX "SiteAuditIssue_auditId_issueType_idx" ON "SiteAuditIssue"("auditId", "issueType");

-- CreateIndex
CREATE INDEX "SiteAuditIssue_auditId_severity_idx" ON "SiteAuditIssue"("auditId", "severity");

-- CreateIndex
CREATE UNIQUE INDEX "SiteAuditCheck_auditId_issueType_key" ON "SiteAuditCheck"("auditId", "issueType");

-- CreateIndex
CREATE UNIQUE INDEX "SiteAuditSettings_websiteId_key" ON "SiteAuditSettings"("websiteId");

-- CreateIndex
CREATE UNIQUE INDEX "SiteAuditSettings_websiteId_projectId_organizationId_key" ON "SiteAuditSettings"("websiteId", "projectId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "SiteAuditIgnore_websiteId_issueType_url_key" ON "SiteAuditIgnore"("websiteId", "issueType", "url");

-- CreateIndex
CREATE INDEX "SiteAuditSpeed_auditId_device_idx" ON "SiteAuditSpeed"("auditId", "device");

-- AddForeignKey
ALTER TABLE "SiteAudit" ADD CONSTRAINT "SiteAudit_websiteId_projectId_organizationId_fkey" FOREIGN KEY ("websiteId", "projectId", "organizationId") REFERENCES "Website"("id", "projectId", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteAuditPage" ADD CONSTRAINT "SiteAuditPage_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "SiteAudit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteAuditLink" ADD CONSTRAINT "SiteAuditLink_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "SiteAudit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteAuditIssue" ADD CONSTRAINT "SiteAuditIssue_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "SiteAudit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteAuditCheck" ADD CONSTRAINT "SiteAuditCheck_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "SiteAudit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteAuditSettings" ADD CONSTRAINT "SiteAuditSettings_websiteId_projectId_organizationId_fkey" FOREIGN KEY ("websiteId", "projectId", "organizationId") REFERENCES "Website"("id", "projectId", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteAuditIgnore" ADD CONSTRAINT "SiteAuditIgnore_websiteId_projectId_organizationId_fkey" FOREIGN KEY ("websiteId", "projectId", "organizationId") REFERENCES "Website"("id", "projectId", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteAuditSpeed" ADD CONSTRAINT "SiteAuditSpeed_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "SiteAudit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
