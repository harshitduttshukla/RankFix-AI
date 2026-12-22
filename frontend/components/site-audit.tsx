"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Chip, ErrorText, Field } from "@/components/ui";
import { useAuditSettings, useFixGuide, useSaveAuditSettings } from "@/hooks/use-site-audit";
import { fmtInt } from "@/lib/format";
import type { AuditCheck, AuditDifficulty, AuditImpact, AuditSettings, AuditSeverity, CheckColumn } from "@/lib/types";

export const SEVERITY_LABEL: Record<AuditSeverity, string> = { CRITICAL: "Critical error", WARNING: "Warning", RECOMMENDATION: "Recommendation" };
const SEVERITY_CLASS: Record<AuditSeverity, string> = {
  CRITICAL: "bg-coral-bg text-coral border-coral-br",
  WARNING: "bg-amber-bg text-amber border-amber-br",
  RECOMMENDATION: "bg-rest-bg text-rest border-rest-br",
};
const SEVERITY_ICON: Record<AuditSeverity, string> = { CRITICAL: "●", WARNING: "▲", RECOMMENDATION: "◆" };

export function SeverityChip({ severity }: { severity: AuditSeverity }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11.5px] ${SEVERITY_CLASS[severity]}`}>
      <span aria-hidden>{SEVERITY_ICON[severity]}</span>
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

export const LEVEL: Record<AuditDifficulty | AuditImpact, string> = { EASY: "Easy", MODERATE: "Moderate", HARD: "Hard", LOW: "Low", MEDIUM: "Medium", HIGH: "High" };
const BARS: Record<AuditDifficulty | AuditImpact, number> = { EASY: 1, LOW: 1, MODERATE: 2, MEDIUM: 2, HARD: 3, HIGH: 3 };

/** Difficulty / impact: three bars + the word, never color alone. */
export function Level({ value }: { value: AuditDifficulty | AuditImpact }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] text-ink2">
      <span aria-hidden className="inline-flex items-end gap-[2px]">
        {[1, 2, 3].map((i) => (
          <span key={i} className={`w-[3px] rounded-sm ${i <= BARS[value] ? "bg-ink2" : "bg-line"}`} style={{ height: 4 + i * 3 }} />
        ))}
      </span>
      {LEVEL[value]}
    </span>
  );
}

/** "+12 / −30" change against the previous audit. */
export function Delta({ added, removed }: { added: number | null; removed: number | null }) {
  if (added === null || removed === null) return <span className="text-[12px] text-ink3">—</span>;
  if (!added && !removed) return <span className="text-[12px] text-ink3">no change</span>;
  return (
    <span className="whitespace-nowrap font-mono text-[12px]">
      <span className={added ? "text-coral" : "text-ink3"} title="New since the previous audit">+{fmtInt(added)}</span>
      <span className="text-ink3"> / </span>
      <span className={removed ? "text-teal" : "text-ink3"} title="Fixed since the previous audit">−{fmtInt(removed)}</span>
    </span>
  );
}

const UNIT: Record<AuditCheck["unit"], [string, string]> = { page: ["page", "pages"], link: ["link", "links"], image: ["image", "images"], url: ["URL", "URLs"], site: ["", ""] };

export function IssueTitle({ check, count }: { check: Pick<AuditCheck, "unit" | "label">; count: number }) {
  if (check.unit === "site") return <span>{capitalize(check.label)}</span>;
  return (
    <span>
      <strong className="font-semibold">
        {fmtInt(count)} {UNIT[check.unit][count === 1 ? 0 : 1]}
      </strong>{" "}
      {check.label}
    </span>
  );
}
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const BAND_COLOR = { sound: "var(--teal)", quick_fixes: "var(--amber)", structural: "var(--coral)" } as const;

/** Health score ring with the 70 / 90 band boundaries marked; the band is also written out. */
export function ScoreDial({ score, band, previous }: { score: number; band: { key: keyof typeof BAND_COLOR; label: string }; previous: number | null }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const arc = 0.75; // 270° gauge
  const tick = (v: number) => {
    const a = (135 + 270 * (v / 100)) * (Math.PI / 180);
    return { x1: 64 + Math.cos(a) * 44, y1: 64 + Math.sin(a) * 44, x2: 64 + Math.cos(a) * 60, y2: 64 + Math.sin(a) * 60 };
  };
  return (
    <div className="flex items-center gap-5">
      <svg width="128" height="128" viewBox="0 0 128 128" role="img" aria-label={`Site health ${score} out of 100: ${band.label}`}>
        <circle cx="64" cy="64" r={r} fill="none" stroke="var(--line2)" strokeWidth="10" strokeDasharray={`${c * arc} ${c}`} strokeLinecap="round" transform="rotate(135 64 64)" />
        <circle
          cx="64" cy="64" r={r} fill="none" stroke={BAND_COLOR[band.key]} strokeWidth="10" strokeLinecap="round" transform="rotate(135 64 64)"
          strokeDasharray={`${c * arc * (score / 100)} ${c}`}
        />
        {[70, 90].map((v) => (
          <line key={v} {...tick(v)} stroke="var(--card)" strokeWidth="2" />
        ))}
        <text x="64" y="66" textAnchor="middle" className="fill-ink" style={{ font: "600 32px var(--font-sans)" }}>
          {score}
        </text>
        <text x="64" y="86" textAnchor="middle" className="fill-ink3" style={{ font: "11px var(--font-sans)" }}>
          / 100
        </text>
      </svg>
      <div>
        <div className="text-[12px] text-ink3">Site health</div>
        <div className="mt-0.5 text-[15px] font-medium text-ink">{band.label}</div>
        {previous !== null && (
          <div className="mt-1 font-mono text-[12.5px] text-ink2">
            {previous} → {score}{" "}
            <span className={score >= previous ? "text-teal" : "text-coral"}>
              ({score >= previous ? "+" : ""}
              {score - previous})
            </span>
          </div>
        )}
        <div className="mt-2 text-[11.5px] text-ink3">0–69 structural · 70–89 quick fixes · 90–100 sound</div>
      </div>
    </div>
  );
}

/** Score over past audits: one 2px line, 8px markers with hover/focus tooltips, and a text list for screen readers. */
export function ScoreHistory({ points }: { points: { id: string; score: number; createdAt: string }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return <p className="text-[12px] text-ink3">The history chart appears after two audits.</p>;
  const W = 280;
  const H = 130;
  const pad = { l: 26, r: 8, t: 8, b: 18 };
  const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / (points.length - 1);
  const y = (s: number) => pad.t + ((100 - s) * (H - pad.t - pad.b)) / 100;
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.score).toFixed(1)}`).join(" ");
  const date = (s: string) => new Date(s).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return (
    <figure className="relative">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
        {[0, 50, 70, 90].map((g) => (
          <g key={g}>
            <line x1={pad.l} x2={W - pad.r} y1={y(g)} y2={y(g)} stroke="var(--line2)" strokeWidth="1" strokeDasharray={g === 70 || g === 90 ? "3 3" : undefined} />
            <text x={pad.l - 4} y={y(g) + 3} textAnchor="end" className="fill-ink3" style={{ font: "10px var(--font-mono)" }}>
              {g}
            </text>
          </g>
        ))}
        <path d={d} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
        {points.map((p, i) => (
          <g key={p.id}>
            <circle cx={x(i)} cy={y(p.score)} r="4" fill="var(--ink)" stroke="var(--card)" strokeWidth="2" />
            <rect x={x(i) - 12} y={0} width={24} height={H} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
          </g>
        ))}
        <text x={pad.l} y={H - 4} className="fill-ink3" style={{ font: "10px var(--font-mono)" }}>{date(points[0]!.createdAt)}</text>
        <text x={W - pad.r} y={H - 4} textAnchor="end" className="fill-ink3" style={{ font: "10px var(--font-mono)" }}>{date(points[points.length - 1]!.createdAt)}</text>
      </svg>
      {hover !== null && (
        <div className="pointer-events-none absolute rounded border border-line bg-card px-2 py-1 text-[11.5px] text-ink shadow-sm" style={{ left: Math.min(x(hover) + 8, W - 90), top: Math.max(y(points[hover]!.score) - 30, 0) }}>
          <span className="font-mono font-medium">{points[hover]!.score}</span> · {new Date(points[hover]!.createdAt).toLocaleString()}
        </div>
      )}
      <figcaption className="sr-only">
        Site health by audit: {points.map((p) => `${date(p.createdAt)}: ${p.score}`).join(", ")}
      </figcaption>
    </figure>
  );
}

export function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div>
      <div className="mb-1 flex justify-between text-[12px] text-ink2">
        <span>{label}</span>
        <span className="font-mono">{pct}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-line2" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className="h-full rounded-full bg-ink transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** A detail value, formatted by its column type. */
/** A list entry: "https://… (anchor) – 404" links only the URL and shows the rest as text. */
function ListItem({ value }: { value: string }) {
  if (!value.startsWith("http")) return value;
  const cut = value.search(/\s/);
  if (cut < 0) return <ExternalUrl url={value} />;
  return (
    <>
      <ExternalUrl url={value.slice(0, cut)} /> <span className="break-normal text-ink2">{value.slice(cut + 1)}</span>
    </>
  );
}

export function Cell({ col, value }: { col: CheckColumn; value: unknown }): ReactNode {
  if (value === null || value === undefined || value === "") return <span className="text-ink3">—</span>;
  switch (col.format) {
    case "ms":
      return <span className="font-mono">{(Number(value) / 1000).toFixed(2)} s</span>;
    case "bytes": {
      const n = Number(value);
      return <span className="font-mono">{n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`}</span>;
    }
    case "percent":
      return <span className="font-mono">{(Number(value) * 100).toFixed(Number(value) < 0.1 ? 1 : 0)}%</span>;
    case "number":
      return <span className="font-mono">{fmtInt(Number(value))}</span>;
    case "url":
      return <ExternalUrl url={String(value)} />;
    case "list": {
      const items = Array.isArray(value) ? value : [value];
      return (
        <ul className="space-y-0.5">
          {items.slice(0, 5).map((v, i) => (
            <li key={i} className="break-all">
              <ListItem value={String(v)} />
            </li>
          ))}
          {items.length > 5 && <li className="text-ink3">+{items.length - 5} more</li>}
        </ul>
      );
    }
    default:
      return <span className="break-words">{String(value)}</span>;
  }
}

export function ExternalUrl({ url, label }: { url: string; label?: string }) {
  return (
    <a href={url} target="_blank" rel="noreferrer noopener" className="break-all text-ink underline decoration-line underline-offset-2 hover:decoration-ink">
      {label ?? shortUrl(url)}
      <span aria-hidden className="ml-0.5 text-ink3">↗</span>
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

export const shortUrl = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}` || "/";
  } catch {
    return url;
  }
};

/** Right-hand side panel: "What is this and how do I fix it?", plus page-specific steps when an issue row is given. */
export function ExplanationPanel({
  check,
  websiteId,
  auditId,
  issueId,
  onClose,
}: {
  check: Pick<AuditCheck, "type" | "label" | "unit" | "explanation" | "severity" | "difficulty" | "impact">;
  websiteId?: string;
  auditId?: string;
  issueId?: string | null;
  onClose: () => void;
}) {
  const guide = useFixGuide(websiteId ?? "", auditId ?? "", issueId ?? null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus();
    };
  }, [onClose]);
  const e = check.explanation;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-scrim" onClick={onClose}>
      <aside
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="explain-title"
        className="h-full w-full max-w-[460px] overflow-y-auto border-l border-line bg-card p-6 shadow-xl outline-none"
        onClick={(ev) => ev.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="explain-title" className="text-[16px] font-medium">
            {issueId ? "Fix it" : "What is this and how do I fix it?"}
          </h2>
          <button onClick={onClose} className="cursor-pointer rounded px-2 text-[18px] leading-none text-ink3 hover:bg-hover hover:text-ink" aria-label="Close">
            ×
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <SeverityChip severity={check.severity} />
          <span className="text-[12px] text-ink3">Difficulty</span> <Level value={check.difficulty} />
          <span className="text-[12px] text-ink3">Impact</span> <Level value={check.impact} />
        </div>

        {issueId && (
          <section className="mt-5 rounded-lg border border-line2 bg-rail p-4">
            <h3 className="text-[13px] font-medium">This page</h3>
            {guide.isLoading && <p className="mt-2 text-[12.5px] text-ink3">Loading…</p>}
            <ErrorText error={guide.error} />
            {guide.data && (
              <>
                <p className="mt-1 break-all text-[12px]"><ExternalUrl url={guide.data.url} /></p>
                <ul className="mt-2 space-y-1 text-[13px] text-ink">
                  {guide.data.current.map((c) => <li key={c}>{c}</li>)}
                </ul>
                <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[13px] text-ink2">
                  {guide.data.steps.slice(0, Math.max(1, guide.data.steps.length - e.fix.length)).map((s) => <li key={s}>{s}</li>)}
                </ol>
                {/* Phase 2 hook: AI suggestions (via the approval flow) attach here when guide.ai.available is true. */}
                <p className="mt-3 text-[11.5px] text-ink3" data-ai-hook={guide.data.ai.available ? "on" : "off"}>{guide.data.ai.reason}</p>
              </>
            )}
          </section>
        )}

        <section className="mt-5 space-y-4 text-[13.4px] leading-relaxed">
          <div>
            <h3 className="text-[13px] font-medium text-ink">What it means</h3>
            <p className="mt-1 text-ink2">{e.what}</p>
          </div>
          <div>
            <h3 className="text-[13px] font-medium text-ink">Why it matters</h3>
            <p className="mt-1 text-ink2">{e.why}</p>
          </div>
          <div>
            <h3 className="text-[13px] font-medium text-ink">How to fix it</h3>
            <ol className="mt-1 list-decimal space-y-1.5 pl-5 text-ink2">
              {e.fix.map((f) => <li key={f}>{f}</li>)}
            </ol>
          </div>
        </section>
      </aside>
    </div>
  );
}

/** Per-website crawl settings, used by every audit and "Recrawl website". */
export function SettingsDialog({ websiteId, onClose, canEdit }: { websiteId: string; onClose: () => void; canEdit: boolean }) {
  const q = useAuditSettings(websiteId);
  const save = useSaveAuditSettings(websiteId);
  const [draft, setDraft] = useState<AuditSettings | null>(null);
  const s = draft ?? q.data?.settings ?? null;
  const limits = q.data?.limits;
  const set = (patch: Partial<AuditSettings>) => s && setDraft({ ...s, ...patch });
  const preset = [100, 500, 1000].filter((n) => !limits || n <= limits.maxPages);
  const lines = (v: string) => v.split("\n").map((x) => x.trim()).filter(Boolean);
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-scrim p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="settings-title" className="max-h-[90vh] w-full max-w-[520px] overflow-y-auto rounded-lg border border-line bg-card p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h2 id="settings-title" className="text-[16px] font-medium">Crawl settings</h2>
        <p className="mt-1 text-[12.5px] text-ink3">Saved for this website and used by every audit, including “Recrawl website”.</p>
        {!s ? (
          <p className="mt-4 text-[13px] text-ink3">Loading…</p>
        ) : (
          <form
            className="mt-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(s, { onSuccess: onClose });
            }}
          >
            <fieldset disabled={!canEdit} className="space-y-4">
              <div>
                <span className="text-[12.5px] font-medium text-ink2">Max pages</span>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {preset.map((n) => (
                    <button type="button" key={n} onClick={() => set({ maxPages: n })} className={`cursor-pointer rounded-md border px-3 py-1 text-[13px] ${s.maxPages === n ? "border-ink bg-ink text-card" : "border-line bg-card text-ink"}`}>
                      {n}
                    </button>
                  ))}
                  <input aria-label="Custom max pages" type="number" min={1} max={limits?.maxPages} value={s.maxPages} onChange={(e) => set({ maxPages: Number(e.target.value) })} className="w-24 rounded-[5px] border border-line px-2 py-1 text-[13px]" />
                  <span className="text-[11.5px] text-ink3">up to {limits?.maxPages}</span>
                </div>
              </div>
              <label className="block space-y-1">
                <span className="text-[12.5px] font-medium text-ink2">Only crawl URLs containing (one per line, * wildcard)</span>
                <textarea rows={2} defaultValue={s.includePatterns.join("\n")} onChange={(e) => set({ includePatterns: lines(e.target.value) })} className="w-full rounded-[5px] border border-line px-2.5 py-1.5 font-mono text-[12.5px]" placeholder="/blog/" />
              </label>
              <label className="block space-y-1">
                <span className="text-[12.5px] font-medium text-ink2">Never crawl URLs containing</span>
                <textarea rows={2} defaultValue={s.excludePatterns.join("\n")} onChange={(e) => set({ excludePatterns: lines(e.target.value) })} className="w-full rounded-[5px] border border-line px-2.5 py-1.5 font-mono text-[12.5px]" placeholder={"/wp-admin/\n?q="} />
              </label>
              <div className="grid gap-2 text-[13px]">
                <label className="flex items-center gap-2"><input type="checkbox" checked={s.respectRobots} onChange={(e) => set({ respectRobots: e.target.checked })} /> Respect robots.txt</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={s.ignoreParams} onChange={(e) => set({ ignoreParams: e.target.checked })} /> Ignore URL parameters (treat ?q=… variants as one URL)</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={s.speedTest} onChange={(e) => set({ speedTest: e.target.checked })} /> Measure site speed on mobile and desktop</label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[12.5px] font-medium text-ink2">Crawl as</span>
                  <select value={s.device} onChange={(e) => set({ device: e.target.value as AuditSettings["device"] })} className="w-full rounded-[5px] border border-line bg-card px-2 py-1.5 text-[13px]">
                    <option value="desktop">Desktop user agent</option>
                    <option value="mobile">Mobile user agent</option>
                  </select>
                </label>
                <Field label="Speed sample (pages)" type="number" min={0} max={limits?.maxSpeedSample} value={s.speedSampleSize} onChange={(e) => set({ speedSampleSize: Number(e.target.value) })} disabled={!s.speedTest} />
              </div>
            </fieldset>
            <ErrorText error={save.error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={onClose}>Close</Button>
              {canEdit && <Button type="submit" disabled={save.isPending}>Save settings</Button>}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export const CAUSE_LABEL: Record<string, string> = {
  big_images: "Big images",
  render_blocking_scripts: "Render-blocking scripts/CSS",
  no_compression: "No compression",
  slow_server: "Slow server (TTFB)",
  heavy_page: "Heavy page",
};

export function CauseChips({ causes }: { causes: string[] }) {
  if (!causes.length) return <span className="text-[12px] text-ink3">No obvious cause</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {causes.map((c) => <Chip key={c} tone="rest">{CAUSE_LABEL[c] ?? c}</Chip>)}
    </span>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (last === 1) return null;
  return (
    <div className="flex items-center justify-end gap-2 text-[12.5px] text-ink2">
      <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
      <span>Page {page} of {last}</span>
      <Button variant="secondary" disabled={page >= last} onClick={() => onPage(page + 1)}>Next</Button>
    </div>
  );
}
