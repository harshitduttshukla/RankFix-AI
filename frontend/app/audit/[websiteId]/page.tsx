"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import {
  CauseChips, Delta, ExplanationPanel, IssueTitle, LEVEL, Level, ProgressBar, ScoreDial, ScoreHistory, SettingsDialog, SeverityChip, ExternalUrl,
} from "@/components/site-audit";
import { StatusIcon } from "@/components/score";
import { Banner, Button, Card, ErrorText, brandLink, selectClass } from "@/components/ui";
import { useWebsite } from "@/hooks/use-crawl";
import { useCurrentProject } from "@/hooks/use-projects";
import { exportUrl, useAudit, useAudits, useCancelAudit, useDownload, useStartAudit } from "@/hooks/use-site-audit";
import { fmtDateTime, fmtInt } from "@/lib/format";
import type { AuditCheck, AuditOverview, AuditSeverity, BlockedReason, PageBucket } from "@/lib/types";

const PHASE: Record<string, string> = {
  discovery: "Reading robots.txt and sitemaps",
  crawling: "Crawling pages",
  checking_links: "Checking links and images",
  speed_test: "Measuring speed on mobile and desktop",
  analyzing: "Running checks",
};
const hostOf = (u?: string) => {
  try { return u ? new URL(u).hostname.replace(/^www\./, "") : "…"; } catch { return u ?? "…"; }
};
const STATUS_TEXT: Record<string, string> = { PENDING: "Queued", RUNNING: "Running", COMPLETED: "Completed", PARTIAL: "Partial", FAILED: "Failed", CANCELLED: "Cancelled" };
const STATUS_CLASS: Record<string, string> = { PENDING: "text-blue", RUNNING: "text-blue", COMPLETED: "text-green", PARTIAL: "text-amber", FAILED: "text-red", CANCELLED: "" };

export default function AuditPage() {
  const { websiteId } = useParams<{ websiteId: string }>();
  const website = useWebsite(websiteId);
  const audits = useAudits(websiteId);
  const { current } = useCurrentProject();
  const canEdit = current?.role !== "VIEWER";
  const [picked, setPicked] = useState<string | null>(null);
  const auditId = picked ?? audits.data?.[0]?.id;
  const overview = useAudit(websiteId, auditId);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const start = useStartAudit(websiteId);
  const [singleUrl, setSingleUrl] = useState("");
  const a = overview.data?.audit;
  const active = a?.status === "PENDING" || a?.status === "RUNNING";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1.5 text-[11.5px] text-ink3">
            <Link href="/audit" className="text-ink3 no-underline hover:text-ink">Site Audit</Link> / Website
          </p>
          <h1 className="font-mono text-[22px]">{website.data?.baseUrl ?? "…"}</h1>
          {a && (
            <p className="mt-1 text-[12.5px] text-ink3">
              {a.mode === "single" ? <>Single-page audit of <span className="font-mono">{a.targetUrl}</span></> : "Full site audit"} · <span className={STATUS_CLASS[a.status]}>{STATUS_TEXT[a.status]}</span> · {fmtDateTime(a.completedAt ?? a.createdAt)}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {audits.data && audits.data.length > 1 && (
            <select aria-label="Audit" className={selectClass} value={auditId} onChange={(e) => setPicked(e.target.value)}>
              {audits.data.map((x) => (
                <option key={x.id} value={x.id}>
                  {new Date(x.createdAt).toLocaleString()} · {x.mode === "single" ? "page" : "site"} · {x.score ?? STATUS_TEXT[x.status]}
                </option>
              ))}
            </select>
          )}
          <Button variant="secondary" onClick={() => setSettingsOpen(true)}>Crawl settings</Button>
          {canEdit && (
            <Button disabled={active || start.isPending} onClick={() => start.mutate({ mode: "site" }, { onSuccess: () => setPicked(null) })}>
              {audits.data?.length ? "Recrawl website" : "Run site audit"}
            </Button>
          )}
        </div>
      </div>
      <ErrorText error={audits.error ?? start.error ?? overview.error} />

      {canEdit && (
        <form
          className="flex flex-wrap items-center gap-2 text-[13px]"
          onSubmit={(e) => {
            e.preventDefault();
            if (singleUrl.trim()) start.mutate({ mode: "single", url: singleUrl.trim() }, { onSuccess: () => { setPicked(null); setSingleUrl(""); } });
          }}
        >
          <label htmlFor="single-url" className="text-ink2">Audit one page:</label>
          <input id="single-url" type="url" value={singleUrl} onChange={(e) => setSingleUrl(e.target.value)} placeholder={`${website.data?.baseUrl ?? "https://example.com"}/pricing`} className="w-[360px] max-w-full rounded-[5px] border border-line bg-card px-2.5 py-1.5 font-mono text-[12.5px]" />
          <Button type="submit" variant="secondary" disabled={active || start.isPending || !singleUrl.trim()}>Audit page</Button>
        </form>
      )}

      {audits.data?.length === 0 && (
        <Card>
          <p className="text-[13.4px] text-ink2">
            No audits yet. {canEdit ? "Run a site audit to crawl the website and check every page." : "An editor can start the first audit."}
          </p>
        </Card>
      )}

      {a && active && <RunningCard overview={overview.data!} websiteId={websiteId} canEdit={canEdit} />}
      {a?.status === "FAILED" && <Banner tone="red">The audit failed: {a.error ?? "unknown error"}</Banner>}
      {a?.status === "CANCELLED" && <Banner tone="rest">This audit was cancelled.{a.error ? ` ${a.error}` : ""}</Banner>}
      {a?.status === "PARTIAL" && <Banner tone="rest">Partial results: {a.error ?? "the crawl hit a limit"}. The issues below cover the pages that were crawled.</Banner>}

      {overview.data && overview.data.counters && <Report o={overview.data} websiteId={websiteId} host={hostOf(website.data?.baseUrl)} />}

      {settingsOpen && <SettingsDialog websiteId={websiteId} canEdit={canEdit} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

function RunningCard({ overview, websiteId, canEdit }: { overview: AuditOverview; websiteId: string; canEdit: boolean }) {
  const a = overview.audit;
  const cancel = useCancelAudit(websiteId);
  const max = a.mode === "single" ? 1 : a.config.maxPages ?? Math.max(a.pagesDiscovered, 1);
  return (
    <Card title="Audit in progress" action={canEdit ? <Button variant="danger" disabled={cancel.isPending} onClick={() => cancel.mutate(a.id)}>Cancel</Button> : null}>
      <ProgressBar value={a.pagesCrawled} max={Math.min(max, Math.max(a.pagesDiscovered, 1))} label={a.status === "PENDING" ? "Waiting for a worker" : PHASE[a.phase ?? ""] ?? "Working"} />
      <p className="mt-2 text-[12.5px] text-ink2">
        {fmtInt(a.pagesCrawled)} pages crawled · {fmtInt(a.pagesDiscovered)} found · {fmtInt(a.linksChecked)} links checked
        {a.pagesFailed ? ` · ${fmtInt(a.pagesFailed)} failed` : ""}
      </p>
      <ErrorText error={cancel.error} />
    </Card>
  );
}

type Tab = "all" | AuditSeverity;
const TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "All issues" },
  { key: "CRITICAL", label: "Critical errors" },
  { key: "WARNING", label: "Warnings" },
  { key: "RECOMMENDATION", label: "Recommendations" },
];
const SEV_TEXT: Record<AuditSeverity, string> = { CRITICAL: "Critical error", WARNING: "Warning", RECOMMENDATION: "Recommendation" };
const PASSED_PREVIEW = 10;
const SEV_ORDER: Record<AuditSeverity, number> = { CRITICAL: 0, WARNING: 1, RECOMMENDATION: 2 };

function Report({ o, websiteId, host }: { o: AuditOverview; websiteId: string; host: string }) {
  const a = o.audit;
  const c = o.counters!;
  const [tab, setTab] = useState<Tab>("all");
  const [explain, setExplain] = useState<AuditCheck | null>(null);
  const [showPassed, setShowPassed] = useState(false);
  const failed = o.checks.filter((x) => x.status === "FAILED" && x.count - x.ignored > 0).sort((x, y) => SEV_ORDER[x.severity] - SEV_ORDER[y.severity] || y.pages - x.pages);
  const errored = o.checks.filter((x) => x.status === "ERROR");
  const passed = o.checks.filter((x) => x.status === "PASSED" || (x.status === "FAILED" && x.count - x.ignored === 0));
  const shown = tab === "all" ? failed : failed.filter((x) => x.severity === tab);
  const passedShown = showPassed ? passed : passed.slice(0, PASSED_PREVIEW);
  const notApplicable = o.checks.filter((x) => x.status === "NOT_APPLICABLE").length;
  const tabCount = (t: Tab) => (t === "all" ? failed.length : failed.filter((x) => x.severity === t).length);
  const base = `/audit/${websiteId}/${a.id}`;
  const download = useDownload();

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title="Site health">
          <div className="flex flex-wrap items-center justify-between gap-6">
            {a.score !== null && o.band && <ScoreDial score={a.score} band={o.band} previous={a.previousScore} />}
            <div>
              <div className="mb-1 text-[12px] text-ink3">Score history</div>
              <ScoreHistory points={o.history} />
            </div>
          </div>
        </Card>
        <Card title="Overview">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
            <Counter label="Pages crawled" value={c.pagesCrawled} />
            <Counter label="Critical errors" value={c.critical} tone={c.critical ? "red" : "green"} sub={c.newCritical ? `${c.newCritical} new` : undefined} />
            <Counter label="Warnings" value={c.warnings} tone="amber" />
            <Counter label="Recommendations" value={c.recommendations} tone="blue" />
            <Counter label="Blocked" value={c.blocked} href={`${base}/pages`} />
            <Counter label="Redirects" value={c.redirects} href={`${base}/pages`} />
            <Counter label="Broken" value={c.broken} tone={c.broken ? "red" : "green"} href={`${base}/pages`} />
            <Counter label="Links checked" value={a.linksChecked} />
          </dl>
          <LimitsNote o={o} />
        </Card>
      </div>

      {o.topIssues.length > 0 && (
        <Card title="Top SEO issues" action={<span className="text-[11.5px] text-ink3">Ranked by impact × pages affected</span>}>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[11.5px] text-ink3">
                <th className="pb-2 font-normal">Issue</th>
                <th className="hidden pb-2 font-normal sm:table-cell">Severity</th>
                <th className="hidden pb-2 font-normal sm:table-cell">Difficulty</th>
                <th className="hidden pb-2 font-normal sm:table-cell">Impact</th>
                <th className="pb-2" />
              </tr>
            </thead>
            <tbody>
              {o.topIssues.map((t, i) => (
                <tr key={t.type} className="border-t border-line2">
                  <td className="py-2 pr-3"><span className="mr-2 font-mono text-faint">{i + 1}</span><IssueTitle check={t} count={t.count} /></td>
                  <td className="hidden py-2 pr-3 sm:table-cell"><SeverityChip severity={t.severity} /></td>
                  <td className="hidden py-2 pr-3 sm:table-cell"><Level value={t.difficulty} /></td>
                  <td className="hidden py-2 pr-3 sm:table-cell"><Level value={t.impact} /></td>
                  <td className="whitespace-nowrap py-2 text-right"><Link href={`${base}/issues/${t.type}`} className={brandLink}>View details</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {o.pagesDiscovered && <PagesDiscoveredCard pd={o.pagesDiscovered} labels={o.reasonLabels} base={base} />}
        <SpeedCard o={o} />
      </div>

      <section aria-labelledby="seo-issues-title" className="rounded-lg border border-line bg-card">
        <header className="px-[15px] pt-[14px]">
          <h2 id="seo-issues-title" className="text-[17px]">SEO Issues <span className="text-ink3">:</span> <span className="font-mono text-[15px]">{host}</span></h2>
          <div role="tablist" aria-label="Filter issues by severity" className="mt-3 flex flex-wrap gap-x-1 border-b border-line2">
            {TABS.map((t) => (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`-mb-px cursor-pointer border-b-2 px-3 pb-[9px] text-[11.5px] font-medium uppercase tracking-[0.06em] ${tab === t.key ? "border-brand text-ink" : "border-transparent text-ink3 hover:text-ink"}`}
              >
                {t.label} <span className="font-mono text-ink3">({tabCount(t.key)})</span>
              </button>
            ))}
          </div>
        </header>
        <table className="w-full text-[13.4px]">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-[0.06em] text-ink3">
              <th className="px-[15px] py-2.5 font-medium">SEO issues discovered</th>
              <th className="py-2.5"><span className="sr-only">Details</span></th>
              <th className="hidden w-[120px] py-2.5 font-medium md:table-cell">Difficulty</th>
              <th className="hidden w-[120px] py-2.5 pr-[15px] font-medium md:table-cell">SEO impact</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr className="border-t border-line2"><td colSpan={4} className="px-[15px] py-4 text-[13px] text-ink2">No issues in this category.</td></tr>
            )}
            {shown.map((x) => (
              <tr key={x.type} className="border-t border-line2 align-top">
                <td className="px-[15px] py-3">
                  <span className="text-ink"><IssueTitle check={x} count={x.count - x.ignored} /></span>{" "}
                  <button onClick={() => setExplain(x)} className="cursor-pointer whitespace-nowrap text-[12.5px] text-ink2 underline decoration-line underline-offset-2 hover:text-ink hover:decoration-ink">What is this and how do I fix it?</button>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-ink3">
                    <span>{SEV_TEXT[x.severity]}</span>
                    {x.added !== null && x.removed !== null && (x.added > 0 || x.removed > 0) && <span>Since last audit <Delta added={x.added} removed={x.removed} /></span>}
                    {x.ignored > 0 && <span>{fmtInt(x.ignored)} ignored</span>}
                    {x.skippedCount > 0 && <span>{fmtInt(x.skippedCount)} could not be checked</span>}
                    <span className="md:hidden">Difficulty: {LEVEL[x.difficulty]} · SEO impact: {LEVEL[x.impact]}</span>
                  </div>
                </td>
                <td className="whitespace-nowrap py-3 pr-4 text-right md:pr-8"><Link href={`${base}/issues/${x.type}`} className={`text-[13px] ${brandLink}`}>View Details →</Link></td>
                <td className="hidden py-3 text-ink2 md:table-cell">{LEVEL[x.difficulty]}</td>
                <td className="hidden py-3 pr-[15px] text-ink2 md:table-cell">{LEVEL[x.impact]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line2 px-[15px] py-2.5">
          <Button variant="secondary" disabled={download.busy} onClick={() => download.run(exportUrl(websiteId, a.id), "site-audit-issues.csv")}>
            Export All
          </Button>
          <span className="text-[12px] text-ink3">Showing {shown.length} of {failed.length} results</span>
        </footer>
        <ErrorText error={download.error} />
      </section>

      {errored.length > 0 && (
        <Banner tone="rest">
          {errored.length} check{errored.length > 1 ? "s" : ""} could not run: {errored.map((x) => `${x.label} (${x.note ?? "error"})`).join("; ")}
        </Banner>
      )}

      <section aria-labelledby="seo-passed-title" className="rounded-lg border border-line bg-card">
        <table className="w-full text-[13.4px]">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-[0.06em] text-ink3">
              <th id="seo-passed-title" className="px-[15px] py-2.5 font-medium">SEO checks passed <span className="font-mono">({passed.length})</span></th>
              <th className="hidden w-[120px] py-2.5 font-medium md:table-cell">Difficulty</th>
              <th className="hidden w-[120px] py-2.5 pr-[15px] font-medium md:table-cell">SEO impact</th>
            </tr>
          </thead>
          <tbody>
            {passedShown.map((x) => (
              <tr key={x.type} className="border-t border-line2">
                <td className="px-[15px] py-2.5">
                  <span className="flex items-start gap-2.5">
                    <span className="mt-[1px] text-green"><StatusIcon kind="passed" className="size-[17px]" /></span>
                    <span>
                      <span className="text-ink2">{x.unit === "site" ? x.passedLabel : <IssueTitle check={x} count={0} />}</span>{" "}
                      <button onClick={() => setExplain(x)} className="cursor-pointer whitespace-nowrap text-[12.5px] text-ink2 underline decoration-line underline-offset-2 hover:text-ink hover:decoration-ink">Learn more</button>
                    </span>
                  </span>
                </td>
                <td className="hidden py-2.5 text-ink2 md:table-cell">{LEVEL[x.difficulty]}</td>
                <td className="hidden py-2.5 pr-[15px] text-ink2 md:table-cell">{LEVEL[x.impact]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line2 px-[15px] py-2.5">
          {passed.length > PASSED_PREVIEW ? (
            <Button variant="secondary" onClick={() => setShowPassed((v) => !v)}>{showPassed ? "Show fewer" : `Show all ${passed.length}`}</Button>
          ) : <span />}
          <span className="text-[12px] text-ink3">
            Showing {passedShown.length} of {passed.length} results{notApplicable ? ` · ${notApplicable} ${notApplicable === 1 ? "check" : "checks"} did not apply to this site` : ""}
          </span>
        </footer>
      </section>

      {explain && <ExplanationPanel check={explain} onClose={() => setExplain(null)} />}
    </>
  );
}

const COUNTER_TONE = { red: "text-red", amber: "text-amber", blue: "text-blue", green: "text-green" } as const;

function Counter({ label, value, tone, sub, href }: { label: string; value: number; tone?: keyof typeof COUNTER_TONE; sub?: string; href?: string }) {
  const v = <span className={`font-mono text-[20px] ${tone ? COUNTER_TONE[tone] : "text-ink"}`}>{fmtInt(value)}</span>;
  return (
    <div>
      <dt className="text-[11.5px] text-ink3">{label}</dt>
      <dd className="mt-0.5">
        {href ? <Link href={href} className="no-underline hover:underline">{v}</Link> : v}
        {sub && <span className="ml-1.5 text-[11.5px] text-red">{sub}</span>}
      </dd>
    </div>
  );
}

function LimitsNote({ o }: { o: AuditOverview }) {
  const l = o.site?.limits;
  if (!l) return null;
  const notes = [
    l.pageLimitReached && "the page limit was reached",
    l.timeLimitReached && "the time limit was reached",
    l.patternCapped > 0 && `${fmtInt(l.patternCapped)} near-identical parameter URLs were skipped`,
    l.urlChecksCapped > 0 && `${fmtInt(l.urlChecksCapped)} link checks were skipped`,
  ].filter(Boolean);
  if (!notes.length) return null;
  return <p className="mt-3 text-[11.5px] text-ink3">Note: {notes.join("; ")}.</p>;
}

const BUCKETS: { key: PageBucket; label: string }[] = [
  { key: "successful", label: "Successful" },
  { key: "redirected", label: "Redirected" },
  { key: "broken", label: "Broken" },
  { key: "blocked", label: "Blocked" },
];

function PagesDiscoveredCard({ pd, labels, base }: { pd: NonNullable<AuditOverview["pagesDiscovered"]>; labels: Record<BlockedReason, string>; base: string }) {
  return (
    <Card title="Pages discovered" action={<Link href={`${base}/pages`} className={`text-[13px] ${brandLink}`}>View all {fmtInt(pd.total)} →</Link>}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {BUCKETS.map((b) => (
          <div key={b.key}>
            <div className="text-[11.5px] text-ink3">{b.label}</div>
            <div className={`font-mono text-[20px] ${b.key === "broken" && pd.buckets.broken ? "text-red" : "text-ink"}`}>{fmtInt(pd.buckets[b.key] ?? 0)}</div>
          </div>
        ))}
      </div>
      {pd.buckets.blocked > 0 && (
        <div className="mt-4">
          <div className="mb-1 text-[11.5px] text-ink3">Why pages are blocked (a page can have more than one reason)</div>
          <ul className="space-y-1 text-[13px]">
            {(Object.keys(pd.reasons) as BlockedReason[]).filter((r) => pd.reasons[r]).map((r) => (
              <li key={r} className="flex justify-between">
                <span className="text-ink2">{labels[r] ?? r}</span>
                <span className="font-mono">{fmtInt(pd.reasons[r])}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

const sec = (ms: number | null) => (ms === null ? "—" : `${(ms / 1000).toFixed(2)} s`);

function SpeedCard({ o }: { o: AuditOverview }) {
  const s = o.speed;
  if (!s) {
    return (
      <Card title="Site speed">
        <p className="text-[13px] text-ink3">Speed was not measured in this audit. Turn it on in Crawl settings.</p>
      </Card>
    );
  }
  const rows: { label: string; key: "ttfbMs" | "fcpMs" | "lcpMs" | "loadMs" }[] = [
    { label: "Time to first byte", key: "ttfbMs" },
    { label: "First contentful paint", key: "fcpMs" },
    { label: "Largest contentful paint", key: "lcpMs" },
    { label: "Load time", key: "loadMs" },
  ];
  return (
    <Card title="Site speed" action={<span className="text-[11.5px] text-ink3">Median of {s.sampled} pages · lab test</span>}>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[11.5px] text-ink3">
            <th className="pb-1.5 font-normal">Metric</th>
            <th className="pb-1.5 text-right font-normal">Desktop</th>
            <th className="pb-1.5 text-right font-normal">Mobile</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-line2">
              <td className="py-1.5 text-ink2">{r.label}</td>
              <td className="py-1.5 text-right font-mono">{sec(s.desktop[r.key])}</td>
              <td className="py-1.5 text-right font-mono">{sec(s.mobile[r.key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {s.slowest.length > 0 && (
        <div className="mt-4">
          <div className="mb-1 text-[11.5px] text-ink3">Slowest pages (mobile)</div>
          <ul className="space-y-2 text-[12.5px]">
            {s.slowest.slice(0, 5).map((p) => (
              <li key={p.url} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 flex-1"><ExternalUrl url={p.url} /></span>
                <span className="font-mono text-ink2">{sec(p.loadMs)}{p.psiScore !== null ? ` · PSI ${p.psiScore}` : ""}</span>
                <CauseChips causes={p.causes} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-3 text-[11.5px] text-ink3">{s.method}{s.pageSpeedInsights.enabled ? ` · PageSpeed Insights on ${s.pageSpeedInsights.tested} pages` : ""}{s.failed ? ` · ${s.failed} pages could not be measured` : ""}</p>
    </Card>
  );
}
