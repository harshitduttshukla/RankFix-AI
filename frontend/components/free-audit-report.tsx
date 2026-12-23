"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ApiError, api } from "@/lib/api";
import { freeAuditPath, type FreeAudit, type FreeAuditReport, type FreeCategory, type FreeRule, type FreeStatus, type Grade } from "@/lib/free-audit";
import { BAND_COLOR, BAND_TEXT, BandLegend, StatusIcon, TINT, bandOf, type BandKey, type StatusKind } from "./score";
import { FreeAuditForm } from "./landing/free-audit-form";
import { Wordmark } from "./landing/logo";
import { ThemeToggle } from "./theme-toggle";

const PENDING = new Set(["QUEUED", "RUNNING"]);

export function FreeAuditReportView({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["free-audit", id],
    queryFn: () => api<FreeAudit>(freeAuditPath(id)),
    refetchInterval: (query) => (query.state.data && PENDING.has(query.state.data.status) ? 2000 : false),
    staleTime: 0,
  });
  const a = q.data;

  return (
    <div className="lp-root min-h-screen bg-lp-bg font-lp-sans text-lp-ink antialiased print:bg-white">
      <header className="border-b border-lp-line print:hidden">
        <div className="lp-wrap flex h-16 items-center gap-4">
          <Link href="/" className="no-underline" aria-label="RankFix AI home">
            <Wordmark accent="text-brand" />
          </Link>
          <ThemeToggle className="ml-auto text-lp-ink2 transition-colors hover:bg-lp-raised hover:text-lp-ink" />
          <Link href="/login" className="hidden rounded-md px-3 py-2 text-[14.5px] text-lp-ink2 no-underline hover:text-lp-ink sm:inline-flex">
            Sign in
          </Link>
          <Link href="/register" className="inline-flex h-9 items-center rounded-full bg-brand-btn px-4 text-[14px] font-[560] text-on-brand no-underline hover:brightness-110">
            Create account
          </Link>
        </div>
      </header>
      <main id="main" className="lp-wrap pb-24 pt-10 print:w-full print:pt-0">
        {q.isPending ? (
          <Pending url={null} ahead={0} startedAt={null} />
        ) : q.isError ? (
          <Problem
            title={q.error instanceof ApiError && q.error.status === 404 ? "This report doesn't exist" : "Couldn't load the report"}
            body={q.error instanceof ApiError && q.error.status === 404 ? "The link may be mistyped. Run a new check below." : "Check your connection and reload the page."}
          />
        ) : a && PENDING.has(a.status) ? (
          <Pending url={a.url} ahead={a.ahead} startedAt={a.status === "RUNNING" ? a.startedAt : null} />
        ) : a?.status === "FAILED" || !a?.report ? (
          <Problem title={`We couldn't check ${hostOf(a?.url)}`} body={a?.error?.message ?? "The check failed."} />
        ) : (
          <Report id={id} r={a.report} />
        )}
      </main>
    </div>
  );
}

/* ───────────────────────── waiting and errors ───────────────────────── */

function Pending({ url, ahead, startedAt }: { url: string | null; ahead: number; startedAt: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const elapsed = startedAt ? Math.max(0, Math.round((now - new Date(startedAt).getTime()) / 1000)) : null;
  return (
    <section aria-live="polite" className="mx-auto max-w-[40rem] py-16">
      <p className="lp-eyebrow">Free SEO check</p>
      <h1 className="lp-h2 mt-4 text-[clamp(30px,3.2vw,46px)]">{url ? `Checking ${hostOf(url)}` : "Loading report"}</h1>
      {url && <p className="mt-3 break-all font-lp-mono text-[13px] text-lp-ink3">{url}</p>}
      <div className="mt-10 h-1 overflow-hidden rounded-full bg-lp-track" aria-hidden="true">
        <div className="h-full w-1/3 animate-[lp-indeterminate_1.4s_ease-in-out_infinite] rounded-full bg-brand" />
      </div>
      <p className="mt-4 text-[15px] text-lp-ink2">
        {elapsed !== null
          ? `Running 297 checks in a phone browser · ${elapsed}s`
          : ahead > 0
            ? `Waiting in line: ${ahead} ${ahead === 1 ? "check" : "checks"} ahead of yours`
            : "Starting…"}
      </p>
      <p className="mt-1 text-[14px] text-lp-ink3">Usually 10 to 30 seconds. You can leave this page open; it updates by itself.</p>
    </section>
  );
}

function Problem({ title, body }: { title: string; body: string }) {
  return (
    <section className="mx-auto max-w-[40rem] py-16">
      <p className="lp-eyebrow">Free SEO check</p>
      <h1 className="lp-h2 mt-4 text-[clamp(30px,3.2vw,46px)]">{title}</h1>
      <p className="lp-lead mt-4">{body}</p>
      <FreeAuditForm className="mt-10" />
    </section>
  );
}

/* ───────────────────────── the report ───────────────────────── */

type Tab = "fail" | "warn" | "pass" | "na";
const TABS: { id: Tab; label: string }[] = [
  { id: "fail", label: "Failed" },
  { id: "warn", label: "Warnings" },
  { id: "pass", label: "Passed" },
  { id: "na", label: "Not measured" },
];
/** Result → status colour and icon, the same language as the app's site audit. "Not measured" stays neutral. */
const STATUS_LOOK: Record<FreeStatus, { tint: string; text: string; icon: StatusKind | null; label: string }> = {
  fail: { tint: TINT.red, text: "text-red", icon: "critical", label: "Failed" },
  warn: { tint: TINT.amber, text: "text-amber", icon: "warning", label: "Warning" },
  pass: { tint: TINT.green, text: "text-green", icon: "passed", label: "Passed" },
  na: { tint: "border-dashed border-lp-ink/30 text-lp-ink3", text: "text-lp-ink3", icon: null, label: "Not measured" },
};

function Report({ id, r }: { id: string; r: FreeAuditReport }) {
  const [tab, setTab] = useState<Tab>(r.totals.failed ? "fail" : r.totals.warnings ? "warn" : "pass");
  const [cat, setCat] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const byStatus = useMemo(() => {
    const order = new Map(r.categories.map((c, i) => [c.id, i]));
    const sorted = [...r.rules].sort((a, b) => b.weight - a.weight || (order.get(a.cat) ?? 0) - (order.get(b.cat) ?? 0));
    const out: Record<Tab, FreeRule[]> = { fail: [], warn: [], pass: [], na: [] };
    for (const rule of sorted) if (!cat || rule.cat === cat) out[rule.status].push(rule);
    return out;
  }, [r, cat]);
  const catName = (cid: string) => r.categories.find((c) => c.id === cid)?.name ?? cid;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked: nothing to do */
    }
  };

  return (
    <article aria-labelledby="report-title">
      {/* Summary: score, page, screenshot */}
      <div className="grid grid-cols-1 gap-10 border-b border-lp-line pb-10 lg:grid-cols-[minmax(0,1fr)_240px] lg:gap-14">
        <div className="min-w-0">
          <p className="lp-eyebrow">Free SEO check · {fmtDate(r.fetchedAt)}</p>
          <h1 id="report-title" className="mt-3 break-words text-[clamp(26px,2.6vw,40px)] font-[560] leading-[1.1] tracking-[-0.045em]">
            {hostOf(r.finalUrl)}
          </h1>
          <p className="mt-2 break-all font-lp-mono text-[12.5px] text-lp-ink3">
            {r.finalUrl} · HTTP {r.status} · checked in {(r.durationMs / 1000).toFixed(1)} s
          </p>

          <ScoreMeter score={r.score} grade={r.grade} />

          {r.caps.length > 0 && (
            <p role="note" className="mt-6 rounded-lg border border-amber-br bg-amber-bg px-4 py-3 text-[14.5px] text-lp-ink2">
              <strong className="font-[600] text-lp-ink">Score capped at {Math.min(...r.caps.map((c) => c.ceiling))}.</strong> {r.caps.map((c) => c.reason).join(" ")} Without
              the cap this page would score {r.uncappedScore}.
            </p>
          )}

          <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-lp-line bg-lp-line sm:grid-cols-4">
            <Tally label="Failed" value={r.totals.failed} tone={r.totals.failed ? "red" : "green"} />
            <Tally label="Warnings" value={r.totals.warnings} tone="amber" />
            <Tally label="Passed" value={r.totals.passed} tone="green" />
            <Tally label="Not measured" value={r.totals.notApplicable} />
          </dl>

          <div className="mt-6 flex flex-wrap items-center gap-3 print:hidden">
            <button type="button" onClick={() => window.print()} className="inline-flex h-10 items-center gap-2 rounded-full border border-lp-line px-5 text-[14.5px] font-[520] text-lp-ink hover:bg-lp-raised">
              Download PDF
            </button>
            <button type="button" onClick={copy} className="inline-flex h-10 items-center rounded-full border border-lp-line px-5 text-[14.5px] font-[520] text-lp-ink hover:bg-lp-raised">
              {copied ? "Link copied" : "Copy link"}
            </button>
            <Link href="/register" className="ml-1 text-[14.5px] font-[560] text-brand no-underline hover:underline hover:underline-offset-4">
              Audit every page of this site →
            </Link>
          </div>
        </div>

        <Phone id={id} has={r.hasScreenshot} host={hostOf(r.finalUrl)} />
      </div>

      {/* Page facts */}
      <Block title="What Google sees" id="page">
        <dl className="grid grid-cols-1 gap-x-10 sm:grid-cols-[140px_minmax(0,1fr)]">
          <Fact k="Title" v={r.page.title} note={r.page.title ? `${r.page.title.length} characters` : undefined} />
          <Fact k="Description" v={r.page.description} note={r.page.description ? `${r.page.description.length} characters` : undefined} />
          <Fact k="H1" v={r.page.h1} />
          <Fact k="Words" v={r.page.words.toLocaleString("en")} />
          <Fact k="Language" v={r.page.lang} />
        </dl>
      </Block>

      {/* Speed */}
      <Speed r={r} />

      {/* Categories */}
      <Block title="Scores by category" id="categories" aside={<span className="font-lp-mono text-[12px] text-lp-ink3 print:hidden">Click a row to filter the checks below</span>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-left">
            <thead>
              <tr className="border-b border-lp-ink/25 font-lp-mono text-[11.5px] uppercase tracking-[0.08em] text-lp-ink3">
                <th scope="col" className="py-2.5 font-[450]">Category</th>
                <th scope="col" className="w-[56px] py-2.5 font-[450]">Grade</th>
                <th scope="col" className="w-[38%] py-2.5 font-[450]">Score</th>
                <th scope="col" className="w-[150px] py-2.5 text-right font-[450]">Fail · warn · pass</th>
              </tr>
            </thead>
            <tbody>
              {r.categories.map((c) => (
                <CategoryRow key={c.id} c={c} active={cat === c.id} onPick={() => setCat(cat === c.id ? null : c.id)} />
              ))}
            </tbody>
          </table>
        </div>
      </Block>

      {/* Checks */}
      <section aria-labelledby="checks-title" className="mt-14">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-lp-line pb-4">
          <h2 id="checks-title" className="text-[clamp(22px,2vw,30px)] font-[560] tracking-[-0.04em]">
            All {r.totals.checks} checks{cat ? ` · ${catName(cat)}` : ""}
          </h2>
          {cat && (
            <button type="button" onClick={() => setCat(null)} className="font-lp-mono text-[12.5px] text-lp-ink2 underline underline-offset-4 print:hidden">
              Show every category
            </button>
          )}
        </div>
        <div role="tablist" aria-label="Filter checks by result" className="mt-4 flex flex-wrap gap-2 print:hidden">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`inline-flex h-9 items-center gap-2 rounded-full border px-4 text-[14px] font-[520] transition-colors ${
                tab === t.id ? (t.id === "na" ? "border-lp-ink/40 bg-lp-raised text-lp-ink" : STATUS_LOOK[t.id].tint) : "border-lp-line text-lp-ink2 hover:text-lp-ink"
              }`}
            >
              {STATUS_LOOK[t.id].icon && <StatusIcon kind={STATUS_LOOK[t.id].icon!} className={`size-[14px] ${tab === t.id ? "" : STATUS_LOOK[t.id].text}`} />}
              {t.label}
              <span className="font-lp-mono text-[12px] tabular-nums opacity-75">{byStatus[t.id].length}</span>
            </button>
          ))}
        </div>
        {TABS.map((t) => (
          <div
            key={t.id}
            role="tabpanel"
            id={`panel-${t.id}`}
            aria-labelledby={`tab-${t.id}`}
            hidden={tab !== t.id && !(t.id === "fail" || t.id === "warn")}
            className={tab === t.id ? "mt-4" : "mt-8 hidden print:block"}
          >
            <h3 className="hidden pb-2 pt-4 text-[18px] font-[600] print:block">
              {t.label} ({byStatus[t.id].length})
            </h3>
            {byStatus[t.id].length === 0 ? (
              <p className="py-10 text-center text-[15px] text-lp-ink3">{t.id === "fail" ? "Nothing failed. Nice." : "None here."}</p>
            ) : (
              <ul className="divide-y divide-lp-line border-y border-lp-line">
                {byStatus[t.id].map((rule) => (
                  <Check key={rule.id} rule={rule} category={catName(rule.cat)} />
                ))}
              </ul>
            )}
          </div>
        ))}
      </section>

      {/* Upsell */}
      <section aria-labelledby="next-title" className="mt-20 grid grid-cols-1 gap-8 rounded-2xl bg-lp-ink p-[clamp(28px,4vw,56px)] text-lp-bg lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end print:hidden">
        <div>
          <h2 id="next-title" className="text-[clamp(26px,2.8vw,42px)] font-[540] leading-[1.08] tracking-[-0.045em]">
            This was one page. Your site has more.
          </h2>
          <p className="mt-4 max-w-[36em] text-[16.5px] leading-relaxed opacity-75">
            A free account crawls every page, saves each audit so you can see the score move, and finds the pages close to ranking in Search Console, with an AI-drafted fix you approve.
          </p>
        </div>
        <Link href="/register" className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-brand-btn px-6 text-[15.5px] font-[580] text-on-brand no-underline hover:brightness-110">
          Create free account <span aria-hidden="true">→</span>
        </Link>
      </section>
      <p className="mt-6 text-[13px] text-lp-ink3">
        Checked {fmtDate(r.fetchedAt)} from a phone browser with no throttling. Results can change as the page changes. Run a{" "}
        <Link href="/#free-check" className="font-[520] text-brand underline-offset-4 hover:underline">
          new check
        </Link>
        .
      </p>
    </article>
  );
}

/* ───────────────────────── pieces ───────────────────────── */

const BANDS: { g: Grade; from: number; to: number }[] = [
  { g: "F", from: 0, to: 50 },
  { g: "D", from: 50, to: 70 },
  { g: "C", from: 70, to: 80 },
  { g: "B", from: 80, to: 90 },
  { g: "A", from: 90, to: 100 },
];

/** Grade scale segments take the band colour of their range (F, D red · C, B amber · A green). */
const GRADE_BAND = (g: Grade): BandKey => (g === "A" ? "sound" : g === "B" || g === "C" ? "quick_fixes" : "structural");
const BAND_LABEL: Record<BandKey, string> = { structural: "Structural problems", quick_fixes: "Quick fixes left", sound: "Sound" };

/** Score ring coloured by band (number in the text colour), the grade, and a 0–100 grade scale with a marker at the score. */
function ScoreMeter({ score, grade }: { score: number; grade: Grade }) {
  const band = bandOf(score);
  const r = 70;
  const c = 2 * Math.PI * r;
  const arc = 0.75; // 270° gauge, as in the app
  return (
    <div className="mt-8 flex flex-wrap items-center gap-x-10 gap-y-6">
      <svg width="176" height="176" viewBox="0 0 176 176" aria-hidden="true" className="shrink-0">
        <circle cx="88" cy="88" r={r} fill="none" stroke="var(--track)" strokeWidth="13" strokeLinecap="round" strokeDasharray={`${c * arc} ${c}`} transform="rotate(135 88 88)" />
        <circle cx="88" cy="88" r={r} fill="none" stroke={BAND_COLOR[band]} strokeWidth="13" strokeLinecap="round" strokeDasharray={`${c * arc * (score / 100)} ${c}`} transform="rotate(135 88 88)" />
        <text x="88" y="98" textAnchor="middle" className="fill-lp-ink" style={{ font: "600 54px var(--font-geist)", letterSpacing: "-0.06em" }}>
          {score}
        </text>
        <text x="88" y="124" textAnchor="middle" className="fill-lp-ink3" style={{ font: "13px var(--font-geist)" }}>
          / 100
        </text>
      </svg>
      <div className="min-w-[260px] flex-1">
        <div className="flex items-end gap-6">
          <p className="flex flex-col">
            <span className="font-lp-mono text-[11px] uppercase tracking-[0.1em] text-lp-ink3">Grade</span>
            <span className="mt-1 text-[40px] font-[620] leading-none tracking-[-0.04em]">{grade}</span>
          </p>
          <p className={`mb-1 text-[20px] font-[560] tracking-[-0.03em] ${BAND_TEXT[band]}`}>{BAND_LABEL[band]}</p>
        </div>
        <div className="relative mt-5 max-w-[460px]" aria-hidden="true">
          <div className="flex h-2 gap-[3px]">
            {BANDS.map((b) => (
              <span
                key={b.g}
                className="h-full rounded-[2px]"
                style={{ width: `${b.to - b.from}%`, background: BAND_COLOR[GRADE_BAND(b.g)], opacity: b.g === grade ? 1 : 0.28 }}
              />
            ))}
          </div>
          <span className="absolute -top-1.5 h-5 w-[3px] -translate-x-1/2 rounded-full bg-lp-ink ring-2 ring-lp-bg" style={{ left: `${Math.min(99.5, Math.max(0.5, score))}%` }} />
          <div className="mt-2 flex font-lp-mono text-[11px] text-lp-ink3">
            {BANDS.map((b) => (
              <span key={b.g} style={{ width: `${b.to - b.from}%` }}>
                {b.g}
              </span>
            ))}
          </div>
        </div>
        <BandLegend className="mt-4" bar={false} />
      </div>
      <p className="sr-only">
        Score {score} out of 100, grade {grade}: {BAND_LABEL[band].toLowerCase()}.
      </p>
    </div>
  );
}

const TALLY_TONE = { red: "text-red", amber: "text-amber", green: "text-green" } as const;

function Tally({ label, value, tone }: { label: string; value: number; tone?: keyof typeof TALLY_TONE }) {
  return (
    <div className="bg-lp-panel px-4 py-3.5">
      <dt className="font-lp-mono text-[11.5px] text-lp-ink3">{label}</dt>
      <dd className={`mt-1 text-[26px] font-[600] tabular-nums tracking-[-0.04em] ${tone ? TALLY_TONE[tone] : "text-lp-ink"}`}>{value}</dd>
    </div>
  );
}

function Phone({ id, has, host }: { id: string; has: boolean; host: string }) {
  return (
    <figure className="mx-auto w-full max-w-[240px] lg:mx-0">
      <div className="rounded-[30px] border border-lp-line bg-lp-panel p-2 shadow-lp-window">
        <div className="aspect-[393/852] overflow-hidden rounded-[23px] bg-lp-raised">
          {has ? (
            // eslint-disable-next-line @next/next/no-img-element -- served by our API, already sized
            <img src={`${freeAuditPath(id)}/screenshot.jpg`} alt={`${host} as it loads on a phone`} className="h-full w-full object-cover object-top" />
          ) : (
            <p className="flex h-full items-center justify-center px-6 text-center text-[13px] text-lp-ink3">No screenshot: the page could not be shown in the browser.</p>
          )}
        </div>
      </div>
      <figcaption className="mt-3 text-center font-lp-mono text-[11.5px] text-lp-ink3">Phone view · 393 × 852</figcaption>
    </figure>
  );
}

function Block({ title, id, aside, children }: { title: string; id: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} className="mt-14 break-inside-avoid">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-lp-line pb-4">
        <h2 id={`${id}-title`} className="text-[clamp(22px,2vw,30px)] font-[560] tracking-[-0.04em]">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Fact({ k, v, note }: { k: string; v: string | null; note?: string }) {
  return (
    <>
      <dt className="pt-3 font-lp-mono text-[12px] text-lp-ink3 sm:pb-3">{k}</dt>
      <dd className="border-b border-lp-line pb-3 pt-1 text-[15.5px] text-lp-ink sm:pt-3">
        {v ? <span className="break-words">{v}</span> : <span className="text-lp-bad">Missing</span>}
        {note && <span className="ml-2 font-lp-mono text-[12px] text-lp-ink3">{note}</span>}
      </dd>
    </>
  );
}

function CategoryRow({ c, active, onPick }: { c: FreeCategory; active: boolean; onPick: () => void }) {
  return (
    <tr className={`cursor-pointer border-b border-lp-line transition-colors hover:bg-lp-raised/60 ${active ? "bg-lp-raised" : ""}`} onClick={onPick}>
      <th scope="row" className="py-3 pr-4 font-normal">
        <button type="button" onClick={(e) => (e.stopPropagation(), onPick())} aria-pressed={active} className="text-left text-[15px] font-[560] tracking-[-0.02em] text-lp-ink">
          {c.name}
        </button>
        <span className="ml-2 font-lp-mono text-[11.5px] text-lp-ink3">{c.weight}%</span>
      </th>
      <td className="py-3 text-[17px] font-[620] tracking-[-0.03em]">{c.grade ?? "–"}</td>
      <td className="py-3 pr-6">
        {c.score === null ? (
          <span className="font-lp-mono text-[12px] text-lp-ink3">not measured</span>
        ) : (
          <span className="flex items-center gap-3">
            <span className="h-1.5 flex-1 rounded-full bg-lp-track" aria-hidden="true">
              <span className="block h-full rounded-full" style={{ width: `${c.score}%`, background: BAND_COLOR[bandOf(c.score)] }} />
            </span>
            <span className="w-8 text-right font-lp-mono text-[13px] tabular-nums text-lp-ink">{c.score}</span>
          </span>
        )}
      </td>
      <td className="py-3 text-right font-lp-mono text-[12.5px] tabular-nums text-lp-ink2">
        <span className={c.failed ? "text-red" : ""}>{c.failed}</span> · <span className={c.warnings ? "text-amber" : ""}>{c.warnings}</span> · <span className="text-green">{c.passed}</span>
      </td>
    </tr>
  );
}

const IMPACT = (w: number) => (w >= 20 ? "High impact" : w >= 10 ? "Medium impact" : "Low impact");

function Check({ rule, category }: { rule: FreeRule; category: string }) {
  const [open, setOpen] = useState(false);
  const canOpen = rule.status !== "pass" || rule.items.length > 0;
  const shown = rule.items.slice(0, 12);
  return (
    <li className="break-inside-avoid">
      <button
        type="button"
        onClick={() => canOpen && setOpen(!open)}
        aria-expanded={canOpen ? open : undefined}
        className={`grid w-full grid-cols-[22px_minmax(0,1fr)_auto] items-start gap-3 py-4 text-left ${canOpen ? "cursor-pointer" : "cursor-default"}`}
      >
        <Glyph s={rule.status} />
        <span className="min-w-0">
          <span className="block text-[15.5px] font-[560] tracking-[-0.02em] text-lp-ink">{rule.name}</span>
          <span className="mt-0.5 block text-[14.5px] text-lp-ink2">{rule.message}</span>
        </span>
        <span className="flex items-center gap-3 pt-0.5">
          <span className="hidden font-lp-mono text-[11.5px] text-lp-ink3 md:inline">{category}</span>
          {rule.status !== "pass" && rule.status !== "na" && <span className="hidden font-lp-mono text-[11.5px] text-lp-ink3 lg:inline">· {IMPACT(rule.weight)}</span>}
          {canOpen && (
            <span aria-hidden="true" className={`text-lp-ink3 transition-transform print:hidden ${open ? "rotate-180" : ""}`}>
              ⌄
            </span>
          )}
        </span>
      </button>
      {canOpen && (
        <div className={`pb-5 pl-[34px] ${open ? "" : "hidden print:block"}`}>
          {shown.length > 0 && (
            <ul className="mb-4 space-y-1 rounded-lg bg-lp-raised/70 px-4 py-3 font-lp-mono text-[12.5px] text-lp-ink2">
              {shown.map((it, i) => (
                <li key={i} className="break-all">
                  {it}
                </li>
              ))}
              {rule.items.length > shown.length && <li className="text-lp-ink3">+ {rule.items.length - shown.length} more</li>}
            </ul>
          )}
          {rule.status !== "pass" && rule.fix && (
            <p className="max-w-[60em] text-[14.5px] leading-relaxed text-lp-ink2">
              <span className="mr-2 font-lp-mono text-[11.5px] uppercase tracking-[0.08em] text-lp-ink">How to fix</span>
              {rule.fix}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

function Glyph({ s }: { s: FreeStatus }) {
  const m = STATUS_LOOK[s];
  return (
    <span className={`mt-0.5 inline-flex h-[22px] w-[22px] items-center justify-center rounded-full border ${m.tint}`}>
      {m.icon ? <StatusIcon kind={m.icon} className="size-[13px]" /> : <span aria-hidden="true" className="text-[11px] font-[700]">–</span>}
      <span className="sr-only">{m.label}</span>
    </span>
  );
}

/* ───────────────────────── speed ───────────────────────── */

type Metric = { k: string; v: number | null; fmt: (n: number) => string; good: number; poor: number };

function Speed({ r }: { r: FreeAuditReport }) {
  const lh = r.lighthouse;
  const m = lh.metrics;
  const lab = r.lab;
  const metrics: Metric[] = [
    { k: "Largest Contentful Paint", v: m?.lcpMs ?? lab?.lcpMs ?? null, fmt: ms, good: 2500, poor: 4000 },
    { k: "Cumulative Layout Shift", v: m?.cls ?? lab?.cls ?? null, fmt: (n) => n.toFixed(3), good: 0.1, poor: 0.25 },
    { k: "First Contentful Paint", v: m?.fcpMs ?? lab?.fcpMs ?? null, fmt: ms, good: 1800, poor: 3000 },
    { k: "Total Blocking Time", v: m?.tbtMs ?? lab?.tbtMs ?? null, fmt: ms, good: 200, poor: 600 },
    { k: "Time to First Byte", v: m?.ttfbMs ?? lab?.ttfbMs ?? null, fmt: ms, good: 800, poor: 1800 },
  ];
  if (m?.speedIndexMs != null) metrics.push({ k: "Speed Index", v: m.speedIndexMs, fmt: ms, good: 3400, poor: 5800 });

  const scores = [
    { k: "Performance", v: lh.performance },
    { k: "Accessibility", v: lh.accessibility },
    { k: "Best practices", v: lh.bestPractices },
    { k: "SEO", v: lh.seo },
  ];
  return (
    <Block
      title="Speed and Core Web Vitals"
      id="speed"
      aside={
        <span className="font-lp-mono text-[12px] text-lp-ink3">
          {lh.source === "pagespeed" ? "Google PageSpeed Insights · mobile" : "Estimated from our phone-browser run · not a Lighthouse run"}
        </span>
      }
    >
      <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-lp-line bg-lp-line md:grid-cols-4">
        {scores.map((s) => (
          <li key={s.k} className="bg-lp-panel px-5 py-5">
            <span className="block font-lp-mono text-[11.5px] text-lp-ink3">{s.k}</span>
            <span className={`mt-1 block text-[40px] font-[600] leading-none tracking-[-0.05em] tabular-nums ${s.v === null ? "text-lp-ink3" : scoreTone(s.v)}`}>{s.v ?? "–"}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-6 grid grid-cols-1 gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
        {metrics.map((x) => (
          <div key={x.k} className="flex items-baseline justify-between gap-4 border-b border-lp-line py-3">
            <dt className="text-[14.5px] text-lp-ink2">{x.k}</dt>
            <dd className="flex items-center gap-2 font-lp-mono text-[14px] tabular-nums text-lp-ink">
              {x.v === null ? "–" : x.fmt(x.v)}
              {x.v !== null && <Rating v={x.v} good={x.good} poor={x.poor} />}
            </dd>
          </div>
        ))}
        {lab && (
          <div className="flex items-baseline justify-between gap-4 border-b border-lp-line py-3">
            <dt className="text-[14.5px] text-lp-ink2">Page weight</dt>
            <dd className="font-lp-mono text-[14px] tabular-nums text-lp-ink">
              {bytes(lab.pageBytes)} · {lab.requests} requests
            </dd>
          </div>
        )}
      </dl>
      {lh.field && (
        <p className="mt-5 text-[14px] text-lp-ink2">
          <span className="font-[600] text-lp-ink">Real Chrome users ({lh.field.scope === "url" ? "this page" : "whole site"}):</span> LCP {lh.field.lcpMs !== null ? ms(lh.field.lcpMs) : "–"} · INP{" "}
          {lh.field.inpMs !== null ? ms(lh.field.inpMs) : "–"} · CLS {lh.field.cls !== null ? lh.field.cls.toFixed(2) : "–"}
        </p>
      )}
    </Block>
  );
}

function Rating({ v, good, poor }: { v: number; good: number; poor: number }) {
  const [t, c] = v <= good ? ["Good", "bg-green"] : v <= poor ? ["Needs work", "bg-amber"] : ["Poor", "bg-red"];
  return (
    <span className="inline-flex items-center gap-1.5 text-[11.5px] text-lp-ink3">
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${c}`} />
      {t}
    </span>
  );
}

/* ───────────────────────── formatting ───────────────────────── */

function hostOf(u?: string | null) {
  try {
    return u ? new URL(u).hostname.replace(/^www\./, "") : "this page";
  } catch {
    return u ?? "this page";
  }
}
const ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(2)} s` : `${Math.round(n)} ms`);
const bytes = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.round(n / 1000)} KB`);
const fmtDate = (s: string) => new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
/** Lighthouse's own bands: 0–49 poor, 50–89 needs work, 90–100 good. */
const scoreTone = (s: number) => (s >= 90 ? "text-green" : s >= 50 ? "text-amber" : "text-red");
