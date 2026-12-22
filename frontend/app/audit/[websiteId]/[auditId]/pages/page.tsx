"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ExternalUrl, Pager } from "@/components/site-audit";
import { Button, ErrorText, selectClass } from "@/components/ui";
import { pagesExportUrl, useAuditPages, useDownload, type PageFilters } from "@/hooks/use-site-audit";
import { fmtInt } from "@/lib/format";
import type { AuditPageRow, BlockedReason, PageBucket } from "@/lib/types";

const PAGE_SIZE = 100;
const BUCKETS: { key: PageBucket | undefined; label: string }[] = [
  { key: undefined, label: "All" },
  { key: "successful", label: "Successful" },
  { key: "redirected", label: "Redirected" },
  { key: "broken", label: "Broken" },
  { key: "blocked", label: "Blocked" },
];
const REASONS: BlockedReason[] = ["meta_robots", "x_robots_tag", "robots_txt", "canonicalised", "non_html"];

export default function PagesDiscoveredPage() {
  const { websiteId, auditId } = useParams<{ websiteId: string; auditId: string }>();
  const [filters, setFilters] = useState<PageFilters>({ page: 1, pageSize: PAGE_SIZE });
  const [q, setQ] = useState("");
  const pages = useAuditPages(websiteId, auditId, filters);
  const download = useDownload();
  const d = pages.data;
  const set = (patch: Partial<PageFilters>) => setFilters((f) => ({ ...f, page: 1, ...patch }));
  const allCount = d ? Object.values(d.counts).reduce((s, n) => s + (n ?? 0), 0) : 0;

  return (
    <div className="space-y-5">
      <div>
        <p className="mb-1.5 text-[11.5px] text-ink3">
          <Link href="/audit" className="text-ink3 no-underline hover:text-ink">Site Audit</Link> /{" "}
          <Link href={`/audit/${websiteId}`} className="text-ink3 no-underline hover:text-ink">Report</Link> / Pages discovered
        </p>
        <h1>Pages discovered</h1>
        <p className="mt-1 text-[13.4px] text-ink2">Every page the crawler found, and whether search engines can index it.</p>
      </div>
      <ErrorText error={pages.error ?? download.error} />

      <div role="tablist" className="flex flex-wrap gap-1 border-b border-line">
        {BUCKETS.map((b) => {
          const n = b.key ? d?.counts[b.key] ?? 0 : allCount;
          const on = filters.bucket === b.key;
          return (
            <button
              key={b.label}
              role="tab"
              aria-selected={on}
              onClick={() => set({ bucket: b.key, reason: b.key === "blocked" ? filters.reason : undefined })}
              className={`-mb-px cursor-pointer border-b-2 px-3 pb-2 text-[13px] ${on ? "border-teal font-medium text-ink" : "border-transparent text-ink2 hover:text-ink"}`}
            >
              {b.label} <span className="font-mono text-[11.5px] text-ink3">{fmtInt(n)}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Blocked reason"
          className={selectClass}
          value={filters.reason ?? ""}
          onChange={(e) => set({ reason: e.target.value || undefined, bucket: e.target.value ? undefined : filters.bucket })}
        >
          <option value="">Any indexability reason</option>
          {REASONS.map((r) => <option key={r} value={r}>{d?.reasonLabels[r] ?? r}</option>)}
        </select>
        <form onSubmit={(e) => { e.preventDefault(); set({ q: q.trim() || undefined }); }} className="flex gap-2">
          <input aria-label="Search URL or title" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search URL or title" className="w-[260px] rounded-[5px] border border-line bg-white px-2.5 py-1.5 text-[13px]" />
          <Button type="submit" variant="secondary">Search</Button>
        </form>
        <Button variant="secondary" className="ml-auto" disabled={download.busy} onClick={() => download.run(pagesExportUrl(websiteId, auditId, filters), "pages-discovered.csv")}>
          Export CSV
        </Button>
      </div>

      <section className="overflow-x-auto rounded-lg border border-line bg-card">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="bg-rail text-left text-[11.5px] text-ink3">
              {["URL", "Status", "Indexability", "Title", "Words", "Load time", "Incoming links", "Depth"].map((h) => (
                <th key={h} className="px-[11px] py-2 font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d?.items.map((p) => <PageRow key={p.id} p={p} labels={d.reasonLabels} />)}
          </tbody>
        </table>
        {d && d.items.length === 0 && <p className="p-[15px] text-[13px] text-ink2">No pages match these filters.</p>}
      </section>
      {d && <Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={(page) => setFilters((f) => ({ ...f, page }))} />}
    </div>
  );
}

function Indexability({ p, labels }: { p: AuditPageRow; labels: Record<string, string> }) {
  if (p.bucket === "successful") return <span className="text-teal">Indexable</span>;
  if (p.bucket === "redirected") return <span className="text-ink2">Redirect{p.finalUrl ? <> → <ExternalUrl url={p.finalUrl} /></> : null}</span>;
  if (p.bucket === "broken") return <span className="text-coral">Broken</span>;
  return <span className="text-ink2">Not indexable: {p.reasons.map((r) => labels[r] ?? r).join(", ")}</span>;
}

function PageRow({ p, labels }: { p: AuditPageRow; labels: Record<string, string> }) {
  const td = "border-t border-line2 px-[11px] py-2 align-top";
  return (
    <tr className="hover:bg-hover">
      <td className={`${td} max-w-[360px]`}><ExternalUrl url={p.url} /></td>
      <td className={`${td} font-mono`}>{typeof p.status === "number" ? p.status : <span className="font-sans text-ink3" title={p.status ?? undefined}>not fetched</span>}</td>
      <td className={`${td} max-w-[260px]`}><Indexability p={p} labels={labels} /></td>
      <td className={`${td} max-w-[280px] break-words`}>{p.title ?? <span className="text-ink3">—</span>}</td>
      <td className={`${td} text-right font-mono`}>{p.wordCount === null ? "—" : fmtInt(p.wordCount)}</td>
      <td className={`${td} text-right font-mono`}>{p.loadMs === null ? "—" : `${(p.loadMs / 1000).toFixed(2)} s`}</td>
      <td className={`${td} text-right font-mono`}>{p.incomingLinks ?? "—"}</td>
      <td className={`${td} text-right font-mono`}>{p.depth ?? "—"}</td>
    </tr>
  );
}
