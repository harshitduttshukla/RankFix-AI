"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, apiDownload } from "@/lib/api";
import type { AuditIssuesResponse, AuditListItem, AuditOverview, AuditPageRow, AuditSettings, FixGuide, PageBucket, SiteAudit, SpeedRow, SpeedSummary } from "@/lib/types";

const ACTIVE = new Set(["PENDING", "RUNNING"]);
const base = (websiteId: string) => `/api/websites/${websiteId}`;
const key = (websiteId: string) => ["audits", websiteId] as const;

export function useAudits(websiteId: string) {
  return useQuery({
    queryKey: [...key(websiteId), "list"],
    queryFn: () => api<{ items: AuditListItem[] }>(`${base(websiteId)}/audits`).then((r) => r.items),
    refetchInterval: (q) => (q.state.data?.some((a) => ACTIVE.has(a.status)) ? 2000 : false),
  });
}

export function useAudit(websiteId: string, auditId: string | undefined) {
  return useQuery({
    queryKey: [...key(websiteId), auditId],
    queryFn: () => api<AuditOverview>(`${base(websiteId)}/audits/${auditId}`),
    enabled: Boolean(auditId),
    refetchInterval: (q) => (q.state.data && ACTIVE.has(q.state.data.audit.status) ? 2000 : false),
  });
}

export function useStartAudit(websiteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { mode?: "site" | "single"; url?: string } = {}) => api<SiteAudit>(`${base(websiteId)}/audits`, { method: "POST", body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(websiteId) }),
  });
}

export function useCancelAudit(websiteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (auditId: string) => api<SiteAudit>(`${base(websiteId)}/audits/${auditId}/cancel`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(websiteId) }),
  });
}

export interface IssueFilters {
  type?: string;
  severity?: string;
  q?: string;
  page?: number;
  pageSize?: number;
  ignored?: "exclude" | "include" | "only";
  grouped?: boolean;
}

const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== "" && v !== null) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

export function useAuditIssues(websiteId: string, auditId: string, filters: IssueFilters) {
  return useQuery({
    queryKey: [...key(websiteId), auditId, "issues", filters],
    queryFn: () => api<AuditIssuesResponse>(`${base(websiteId)}/audits/${auditId}/issues${qs({ ...filters })}`),
    placeholderData: keepPreviousData,
  });
}

export interface PageFilters {
  bucket?: PageBucket;
  reason?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

export function useAuditPages(websiteId: string, auditId: string, filters: PageFilters) {
  return useQuery({
    queryKey: [...key(websiteId), auditId, "pages", filters],
    queryFn: () =>
      api<{ total: number; page: number; pageSize: number; counts: Partial<Record<PageBucket, number>>; reasonLabels: Record<string, string>; items: AuditPageRow[] }>(
        `${base(websiteId)}/audits/${auditId}/pages${qs({ ...filters })}`,
      ),
    placeholderData: keepPreviousData,
  });
}

export function useAuditSpeed(websiteId: string, auditId: string | undefined) {
  return useQuery({
    queryKey: [...key(websiteId), auditId, "speed"],
    queryFn: () => api<{ summary: SpeedSummary | null; items: SpeedRow[] }>(`${base(websiteId)}/audits/${auditId}/speed`),
    enabled: Boolean(auditId),
  });
}

export function useFixGuide(websiteId: string, auditId: string, issueId: string | null) {
  return useQuery({
    queryKey: [...key(websiteId), auditId, "fix", issueId],
    queryFn: () => api<FixGuide>(`${base(websiteId)}/audits/${auditId}/issues/${issueId}/fix`),
    enabled: Boolean(issueId),
  });
}

export function useIgnore(websiteId: string, auditId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ issueType, urls, ignore }: { issueType: string; urls: string[]; ignore: boolean }) =>
      api<{ score: number }>(`${base(websiteId)}/audits/${auditId}/ignores${ignore ? "" : "/remove"}`, { method: "POST", body: { issueType, urls } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(websiteId) }),
  });
}

export function useAuditSettings(websiteId: string) {
  return useQuery({
    queryKey: [...key(websiteId), "settings"],
    queryFn: () => api<{ settings: AuditSettings; limits: { maxPages: number; maxSpeedSample: number } }>(`${base(websiteId)}/audit-settings`),
  });
}

export function useSaveAuditSettings(websiteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AuditSettings) => api(`${base(websiteId)}/audit-settings`, { method: "PUT", body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...key(websiteId), "settings"] }),
  });
}

export const exportUrl = (websiteId: string, auditId: string, type?: string) => `${base(websiteId)}/audits/${auditId}/export${qs({ format: "csv", type })}`;
export const exportPostPath = (websiteId: string, auditId: string) => `${base(websiteId)}/audits/${auditId}/export`;
export const pagesExportUrl = (websiteId: string, auditId: string, f: PageFilters) => `${base(websiteId)}/audits/${auditId}/pages/export${qs({ bucket: f.bucket, reason: f.reason, q: f.q })}`;

/** CSV download with busy/error state (GET, or POST when a body is given). */
export function useDownload() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return {
    busy,
    error,
    run: async (path: string, filename: string, body?: unknown) => {
      setBusy(true);
      setError(null);
      try {
        await apiDownload(path, filename, body);
      } catch (e) {
        setError(e);
      } finally {
        setBusy(false);
      }
    },
  };
}
