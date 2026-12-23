-- CreateEnum
CREATE TYPE "FreeAuditStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "FreeAudit" (
    "id" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "normalizedUrl" TEXT NOT NULL,
    "ipHash" TEXT NOT NULL,
    "status" "FreeAuditStatus" NOT NULL DEFAULT 'QUEUED',
    "score" INTEGER,
    "grade" TEXT,
    "report" JSONB,
    "screenshot" BYTEA,
    "errorCode" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "FreeAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FreeAudit_normalizedUrl_createdAt_idx" ON "FreeAudit"("normalizedUrl", "createdAt");

-- CreateIndex
CREATE INDEX "FreeAudit_ipHash_createdAt_idx" ON "FreeAudit"("ipHash", "createdAt");

-- CreateIndex
CREATE INDEX "FreeAudit_status_createdAt_idx" ON "FreeAudit"("status", "createdAt");
