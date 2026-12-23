"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Fragment, useMemo, useState } from "react";
import { Cell, ExplanationPanel, ExternalUrl, IssueTitle, Level, Pager, SeverityChip } from "@/components/site-audit";
import { Banner, Button, Card, ErrorText } from "@/components/ui";
import { useCurrentProject } from "@/hooks/use-projects";
import { exportPostPath, exportUrl, useAuditIssues, useDownload, useIgnore } from "@/hooks/use-site-audit";
import { fmtInt } from "@/lib/format";
import type { AuditIssueRow, IssueCheckMeta } from "@/lib/types";

const PAGE_SIZE = 50;
const UNIT_WORD = { page: "page", link: "link", image: "image", url: "URL", site: "" } as const;

export default function IssueDetailsPage() {
  const { websiteId, auditId, type } = useParams<{ websiteId: string; auditId: string; type: string }>();
  const { current } = useCurrentProject();
  const canEdit = current?.role !== "VIEWER";
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [showIgnored, setShowIgnored] = useState(false);
  const [selected, setSelected] = useState<Map<string, AuditIssueRow>>(new Map());
  const [fixFor, setFixFor] = useState<string | null>(null);
  const [explain, setExplain] = useState(false);
  const issues = useAuditIssues(websiteId, auditId, { type, q: search || undefined, page, pageSize: PAGE_SIZE, ignored: showIgnored ? "only" : "exclude", grouped: true });
  const ignore = useIgnore(websiteId, auditId);
  const download = useDownload();
  const data = issues.data;
  const check = data?.check ?? null;

  const rows: AuditIssueRow[] = useMemo(() => (!data ? [] : data.grouped ? data.groups.flatMap((g) => g.items) : data.items), [data]);
  const total = data ? (data.grouped ? data.totalRows : data.total) : 0;
  const toggle = (r: AuditIssueRow) =>
    setSelected((m) => {
      const n = new Map(m);
      if (n.has(r.id)) n.delete(r.id);
      else n.set(r.id, r);
      return n;
    });
  const setMany = (list: AuditIssueRow[], on: boolean) =>
    setSelected((m) => {
      const n = new Map(m);
      for (const r of list) {
        if (on) n.set(r.id, r);
        else n.delete(r.id);
      }
      return n;
    });
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const selectedUrls = [...new Set([...selected.values()].map((r) => r.url))];
  const fixRow = fixFor ? rows.find((r) => r.id === fixFor) : null;

  return (
    <div className="space-y-5">
      <div>
        <p className="mb-1.5 text-[11.5px] text-ink3">
          <Link href="/audit" className="text-ink3 no-underline hover:text-ink">Site Audit</Link> /{" "}
          <Link href={`/audit/${websiteId}`} className="text-ink3 no-underline hover:text-ink">Report</Link> / Issue
        </p>
        <h1>{check ? <IssueTitle check={check} count={total} /> : "…"}</h1>
        {check && (
          <div className="mt-2 flex flex-wrap items-center gap-3 text-[12.5px]">
            <SeverityChip severity={check.severity} />
            <span className="text-ink3">Difficulty</span> <Level value={check.difficulty} />
            <span className="text-ink3">Impact</span> <Level value={check.impact} />
            <button onClick={() => setExplain(true)} className="cursor-pointer text-ink underline decoration-line underline-offset-2 hover:decoration-ink">What is this and how do I fix it?</button>
          </div>
        )}
      </div>
      <ErrorText error={issues.error ?? ignore.error ?? download.error} />

      {data && check && check.unit !== "site" && (
        <p className="text-[14px] text-ink">
          {showIgnored ? "Ignored on " : "This issue is on "}
          <strong>{fmtInt(total)}</strong> {UNIT_WORD[check.unit]}{total === 1 ? "" : "s"}
          {data.grouped && <>, in <strong>{fmtInt(data.totalGroups)}</strong> groups that share the same {check.groupBy?.label.toLowerCase() ?? "value"}</>}.
        </p>
      )}
      {check?.truncated && <Banner tone="rest">Only the first rows of this issue were stored. The count above is the full number; export or fix these first and recrawl.</Banner>}

      <div className="flex flex-wrap items-center gap-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSelected(new Map());
            setSearch(q.trim());
          }}
          className="flex gap-2"
        >
          <input aria-label="Search URLs" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search URL or value" className="w-[260px] rounded-[5px] border border-line bg-card px-2.5 py-1.5 text-[13px]" />
          <Button type="submit" variant="secondary">Search</Button>
        </form>
        <label className="ml-2 flex items-center gap-1.5 text-[13px] text-ink2">
          <input type="checkbox" checked={showIgnored} onChange={(e) => { setPage(1); setSelected(new Map()); setShowIgnored(e.target.checked); }} /> Show ignored
        </label>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="text-[12.5px] text-ink2" aria-live="polite">{fmtInt(selected.size)} of {fmtInt(total)} selected</span>
          {canEdit && check && check.unit !== "site" && (
            <Button
              variant="secondary"
              disabled={!selected.size || ignore.isPending}
              onClick={() => ignore.mutate({ issueType: type, urls: selectedUrls, ignore: !showIgnored }, { onSuccess: () => setSelected(new Map()) })}
            >
              {showIgnored ? `Stop ignoring (${selectedUrls.length})` : `Ignore page${selectedUrls.length === 1 ? "" : "s"}${selectedUrls.length ? ` (${selectedUrls.length})` : ""}`}
            </Button>
          )}
          <Button
            variant="secondary"
            disabled={download.busy}
            onClick={() =>
              selected.size
                ? download.run(exportPostPath(websiteId, auditId), `${type}-selected.csv`, { type, ids: [...selected.keys()], includeIgnored: showIgnored })
                : download.run(exportUrl(websiteId, auditId, type), `${type}.csv`)
            }
          >
            {selected.size ? "Export selected" : "Export this issue"}
          </Button>
        </div>
      </div>
      {!showIgnored && canEdit && <p className="-mt-2 text-[11.5px] text-ink3">Ignored pages stay ignored in future audits of this website and do not count in the score.</p>}

      {data && check && (
        <section className="overflow-x-auto rounded-lg border border-line bg-card">
          {data.grouped ? (
            <GroupedTable data={data} check={check} selected={selected} toggle={toggle} setMany={setMany} onFix={setFixFor} />
          ) : (
            <FlatTable rows={data.items} check={check} selected={selected} toggle={toggle} allOnPage={allOnPage} setMany={setMany} onFix={setFixFor} />
          )}
          {rows.length === 0 && <p className="p-[15px] text-[13px] text-ink2">{showIgnored ? "Nothing is ignored for this issue." : search ? "No rows match the search." : "Nothing to fix here."}</p>}
        </section>
      )}

      {data && <Pager page={page} pageSize={PAGE_SIZE} total={data.grouped ? data.totalGroups : data.total} onPage={setPage} />}

      {check && check.handledByCanonical.length > 0 && !showIgnored && (
        <Card title={`Handled by canonical (${check.handledByCanonical.length})`}>
          <p className="mb-2 text-[12.5px] text-ink2">These pages share the value but point their canonical tag at another page, so search engines treat them as one. They are not counted above.</p>
          <ul className="space-y-1 text-[12.5px]">
            {check.handledByCanonical.slice(0, 100).map((h, i) => (
              <li key={`${h.url}-${i}`} className="flex flex-wrap gap-2">
                <ExternalUrl url={h.url} /> <span className="text-ink3">→ canonical</span> <ExternalUrl url={h.canonical} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      {check?.skipped && check.skipped.count > 0 && <SkippedCard skipped={check.skipped} />}

      {explain && check && <ExplanationPanel check={check} onClose={() => setExplain(false)} />}
      {fixFor && check && (
        <ExplanationPanel check={check} websiteId={websiteId} auditId={auditId} issueId={fixRow?.id ?? fixFor} onClose={() => setFixFor(null)} />
      )}
    </div>
  );
}

function SkippedCard({ skipped }: { skipped: NonNullable<IssueCheckMeta["skipped"]> }) {
  const [all, setAll] = useState(false);
  const items = all ? skipped.items : skipped.items.slice(0, 10);
  return (
    <Card
      title={`Could not be checked (${fmtInt(skipped.count)})`}
      action={skipped.items.length > 10 ? <Button variant="secondary" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${skipped.items.length}`}</Button> : null}
    >
      <p className="mb-2 text-[12.5px] text-ink2">The audit could not decide these, so they are not counted as problems.</p>
      <ul className="space-y-1 text-[12.5px]">
        {items.map((s, i) => (
          <li key={`${s.url}-${i}`}><ExternalUrl url={s.url} /> <span className="text-ink3">— {s.reason}</span></li>
        ))}
      </ul>
      {skipped.count > skipped.items.length && <p className="mt-2 text-[11.5px] text-ink3">Showing the first {fmtInt(skipped.items.length)}.</p>}
    </Card>
  );
}

const TH = "bg-rail px-[11px] py-2 text-left text-[11.5px] font-normal text-ink3";
const TD = "border-t border-line2 px-[11px] py-2 align-top text-[12.5px]";

interface TableProps {
  check: IssueCheckMeta;
  selected: Map<string, AuditIssueRow>;
  toggle: (r: AuditIssueRow) => void;
  setMany: (rows: AuditIssueRow[], on: boolean) => void;
  onFix: (id: string) => void;
}

function RowCells({ r, check, selected, toggle, onFix }: Omit<TableProps, "setMany"> & { r: AuditIssueRow }) {
  return (
    <>
      <td className={`${TD} w-8`}>
        <input type="checkbox" aria-label={`Select ${r.url}`} checked={selected.has(r.id)} onChange={() => toggle(r)} />
      </td>
      <td className={`${TD} max-w-[420px]`}>
        <ExternalUrl url={r.url} />
        {r.ignored && <span className="ml-2 text-[11px] text-ink3">ignored</span>}
      </td>
      {check.columns.map((c) => (
        <td key={c.key} className={`${TD} max-w-[320px]`}>
          <Cell col={c} value={r.details?.[c.key]} />
        </td>
      ))}
      <td className={`${TD} text-right`}>
        <Button variant="secondary" className="whitespace-nowrap px-2 py-1 text-[12px]" onClick={() => onFix(r.id)}>Fix it</Button>
      </td>
    </>
  );
}

function FlatTable({ rows, allOnPage, ...p }: TableProps & { rows: AuditIssueRow[]; allOnPage: boolean }) {
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr>
          <th className={`${TH} w-8`}>
            <input type="checkbox" aria-label="Select all rows on this page" checked={allOnPage} onChange={(e) => p.setMany(rows, e.target.checked)} />
          </th>
          <th className={TH}>URL</th>
          {p.check.columns.map((c) => <th key={c.key} className={TH}>{c.label}</th>)}
          <th className={TH} />
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="hover:bg-hover"><RowCells r={r} {...p} /></tr>
        ))}
      </tbody>
    </table>
  );
}

function GroupedTable({ data, ...p }: TableProps & { data: Extract<NonNullable<ReturnType<typeof useAuditIssues>["data"]>, { grouped: true }> }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const label = p.check.groupBy?.label ?? "Value";
  const extra = p.check.columns.filter((c) => c.key !== p.check.groupBy?.field);
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr>
          <th className={`${TH} w-8`} />
          <th className={TH}>{label}</th>
          <th className={`${TH} w-[120px]`}>Pages</th>
        </tr>
      </thead>
      <tbody>
        {data.groups.map((g) => {
          const isOpen = open.has(g.key);
          const all = g.items.every((r) => p.selected.has(r.id));
          return (
            <Fragment key={g.key}>
              <tr className="hover:bg-hover">
                <td className={`${TD} w-8`}>
                  <input type="checkbox" aria-label={`Select all ${g.count} pages in this group`} checked={all} onChange={(e) => p.setMany(g.items, e.target.checked)} />
                </td>
                <td className={`${TD} text-[13px] text-ink`}>{g.label || <span className="text-ink3">(empty)</span>}</td>
                <td className={TD}>
                  <button
                    aria-expanded={isOpen}
                    onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n; })}
                    className="cursor-pointer whitespace-nowrap rounded-full border border-line bg-hover px-2.5 py-0.5 text-[12px] font-medium text-ink hover:border-ink3"
                  >
                    {g.count} pages {isOpen ? "▴" : "▾"}
                  </button>
                </td>
              </tr>
              {isOpen && (
                <tr>
                  <td className="border-t border-line2 bg-rail" />
                  <td colSpan={2} className="border-t border-line2 bg-rail px-[11px] py-2">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr>
                          <th className={`${TH} w-8 bg-transparent`} />
                          <th className={`${TH} bg-transparent`}>URL</th>
                          {extra.map((c) => <th key={c.key} className={`${TH} bg-transparent`}>{c.label}</th>)}
                          <th className={`${TH} bg-transparent`} />
                        </tr>
                      </thead>
                      <tbody>
                        {g.items.map((r) => (
                          <tr key={r.id}><RowCells r={r} {...p} check={{ ...p.check, columns: extra }} /></tr>
                        ))}
                      </tbody>
                    </table>
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
