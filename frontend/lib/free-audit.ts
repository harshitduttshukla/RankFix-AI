/** Shapes returned by the public free-audit API (see backend/src/services/free-audit/types.ts). */

export type FreeStatus = "pass" | "warn" | "fail" | "na";
export type Grade = "A" | "B" | "C" | "D" | "F";

export interface FreeRule {
  id: string;
  cat: string;
  name: string;
  weight: number;
  status: FreeStatus;
  message: string;
  fix: string;
  items: string[];
}

export interface FreeCategory {
  id: string;
  name: string;
  weight: number;
  score: number | null;
  grade: Grade | null;
  passed: number;
  warnings: number;
  failed: number;
  notApplicable: number;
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
  caps: { id: string; ceiling: number; reason: string }[];
  categories: FreeCategory[];
  rules: FreeRule[];
  totals: { checks: number; passed: number; warnings: number; failed: number; notApplicable: number };
  lab: { ttfbMs: number | null; fcpMs: number | null; lcpMs: number | null; cls: number | null; tbtMs: number | null; loadMs: number | null; pageBytes: number; requests: number } | null;
  lighthouse: {
    source: "pagespeed" | "estimate";
    performance: number | null;
    accessibility: number | null;
    bestPractices: number | null;
    seo: number | null;
    metrics: { fcpMs: number | null; lcpMs: number | null; tbtMs: number | null; cls: number | null; speedIndexMs: number | null; ttfbMs: number | null } | null;
    field: { lcpMs: number | null; inpMs: number | null; cls: number | null; scope: "url" | "origin" } | null;
  };
  page: { title: string | null; description: string | null; h1: string | null; words: number; lang: string | null };
  hasScreenshot: boolean;
}

export interface FreeAudit {
  id: string;
  url: string;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED";
  ahead: number;
  score: number | null;
  grade: Grade | null;
  report: FreeAuditReport | null;
  error: { code: string; message: string } | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export const freeAuditPath = (id: string) => `/api/public/free-audits/${encodeURIComponent(id)}`;
