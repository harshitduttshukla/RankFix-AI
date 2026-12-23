import { FanOutArt } from "./art";
import { MonoLabel, Pill } from "./primitives";

/** Right-hand visuals for each timeline step. Numbers are example data. */
export function TimelineVisual({ kind }: { kind: string }) {
  switch (kind) {
    case "crawl":
      return (
        <div>
          <FanOutArt label="One website fanning out into the pages being crawled; two of them are broken." />
          <div className="mt-4 flex flex-wrap gap-2">
            <Pill>412 pages</Pill>
            <Pill>robots.txt found</Pill>
            <Pill>2 sitemaps</Pill>
          </div>
        </div>
      );
    case "issues":
      return (
        <div className="space-y-px overflow-hidden rounded-xl border border-lp-line text-[13.5px]">
          <div className="flex justify-between bg-lp-raised px-4 py-2.5">
            <span className="text-lp-ink"><strong className="font-[550]">12 links</strong> broken internal links</span>
            <MonoLabel>Critical</MonoLabel>
          </div>
          {[
            ["/blog/getting-started", "/docs/install-v1", "404"],
            ["/pricing", "/case-studies/acme", "404"],
            ["/blog/seo-basics", "/tools/old-checker", "500"],
          ].map(([from, to, code]) => (
            <div key={to} className="grid grid-cols-[1fr_1fr_auto] gap-3 bg-lp-panel px-4 py-2.5 font-lp-mono text-[12px]">
              <span className="truncate text-lp-ink2">{from}</span>
              <span className="truncate text-lp-ink">→ {to}</span>
              <span className="text-lp-bad">{code}</span>
            </div>
          ))}
          <div className="bg-lp-panel px-4 py-2 font-lp-mono text-[11.5px] text-lp-ink3">+ 9 more</div>
        </div>
      );
    case "gsc":
      return (
        <div className="rounded-xl border border-lp-line bg-lp-panel p-6">
          <MonoLabel>Search Console · last 28 days</MonoLabel>
          <p className="mt-2 font-lp-mono text-[14.5px] font-[500] text-lp-ink">/pricing-guide</p>
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[["Position", "11.4"], ["Impressions", "8,420"], ["Clicks", "76"], ["CTR", "0.9%"]].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[12px] text-lp-ink3">{k}</dt>
                <dd className="mt-0.5 text-[26px] font-[500] tabular-nums tracking-[-0.045em] text-lp-ink">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-[13px] text-lp-ink2">Ranks on page two for “seo pricing guide”. A better title could earn more of those clicks.</p>
        </div>
      );
    case "draft":
      return <TitleDiff before="Pricing Guide | Acme" after="SEO Pricing Guide: What Agencies Charge per Month | Acme" />;
    case "approve":
      return (
        <div className="rounded-xl border border-lp-line bg-lp-panel p-6 text-[13px]">
          <TitleDiff before="Pricing Guide | Acme" after="SEO Pricing Guide: What Agencies Charge per Month | Acme" compact />
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <span className="rounded-md border border-lp-ink/50 px-3 py-1.5 text-lp-ink">✓ Approved by you</span>
            <MonoLabel>Tue 10:05</MonoLabel>
          </div>
          <div className="mt-3 flex items-center gap-2 font-lp-mono text-[12px]">
            <span className="h-1.5 w-1.5 rounded-full bg-lp-good" aria-hidden="true" />
            <span className="text-lp-good">Recrawl: the new title is live</span>
          </div>
        </div>
      );
    case "measure":
      return (
        <div className="rounded-xl border border-lp-line bg-lp-panel p-6">
          <MonoLabel>Clicks · 14 days before vs after</MonoLabel>
          <div className="mt-5 space-y-4">
            {[
              { label: "Before", value: 38, width: "29%" },
              { label: "After", value: 131, width: "100%" },
            ].map((b) => (
              <div key={b.label} className="grid grid-cols-[56px_1fr_40px] items-center gap-3">
                <span className="text-[12.5px] text-lp-ink3">{b.label}</span>
                <span className="h-2 rounded-full bg-lp-ink/10">
                  <span className="block h-2 rounded-full bg-lp-ink/70" style={{ width: b.width }} />
                </span>
                <span className="text-right font-lp-mono text-[13px] text-lp-ink">{b.value}</span>
              </div>
            ))}
          </div>
          <p className="mt-5 text-[12.5px] text-lp-ink3">Example data. Results are observed, not guaranteed: rankings also move for other reasons.</p>
        </div>
      );
    default:
      return null;
  }
}

export function TitleDiff({ before, after, compact = false }: { before: string; after: string; compact?: boolean }) {
  return (
    <div className={compact ? "space-y-2" : "space-y-3 rounded-xl border border-lp-line bg-lp-panel p-6"}>
      <div>
        <MonoLabel>− current title</MonoLabel>
        <p className="mt-1 text-[15px] text-lp-ink3 line-through decoration-lp-ink3/60">{before}</p>
      </div>
      <div>
        <MonoLabel>+ suggested title</MonoLabel>
        <p className="mt-1 text-[17px] font-[500] tracking-[-0.025em] text-lp-ink">{after}</p>
      </div>
      {!compact && <p className="text-[12.5px] text-lp-ink3">Grounded in 14 queries this page already ranks for.</p>}
    </div>
  );
}
