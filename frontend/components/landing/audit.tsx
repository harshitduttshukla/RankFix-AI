import { BAND_COLOR, BAND_TEXT, bandOf } from "../score";
import { AUDIT } from "./landing-content";
import { Bars, Container, Eyebrow, Heading, Lead, MonoLabel, Section, Window } from "./primitives";

export function Audit() {
  const s = AUDIT.score;
  return (
    <Section id={AUDIT.id} labelledBy="audit-title">
      <Container className="lp-lane grid grid-cols-1 gap-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-[7%]">
        <div data-reveal>
          <Eyebrow>{AUDIT.eyebrow}</Eyebrow>
          <Heading id="audit-title" className="mt-5">{AUDIT.title}</Heading>
          <Lead className="mt-5">{AUDIT.body}</Lead>
          <ul className="mt-9 border-t border-lp-line">
            {AUDIT.points.map((p) => (
              <li key={p} className="flex gap-3.5 border-b border-lp-line py-3.5 text-[clamp(15px,1.1vw,17px)] tracking-[-0.015em] text-lp-ink2">
                <span aria-hidden="true" className="mt-[0.72em] h-px w-3 shrink-0 bg-lp-ink3" />
                {p}
              </li>
            ))}
          </ul>
        </div>

        <figure data-reveal>
          <Window url="Site audit · example.com">
            <div className="flex flex-wrap items-center gap-6 border-b border-lp-line p-6">
              <ScoreDial from={s.from} to={s.to} />
              <div>
                <MonoLabel>Site health</MonoLabel>
                <p className={`mt-1 text-[20px] font-[540] tracking-[-0.03em] ${BAND_TEXT[bandOf(s.to)]}`}>{s.band}</p>
                <p className="mt-1 font-lp-mono text-[13px] text-lp-ink2">
                  {s.from} → {s.to} <span className="text-lp-good">(+{s.to - s.from})</span>
                </p>
              </div>
            </div>
            <ul className="divide-y divide-lp-line">
              {AUDIT.rows.map((r) => (
                <li key={r.label} className="grid grid-cols-2 gap-x-4 gap-y-2 px-6 py-3.5 sm:grid-cols-[minmax(0,1fr)_100px_90px] sm:items-center sm:gap-4">
                  <span className="col-span-2 text-[14.5px] text-lp-ink2 sm:col-span-1">
                    <strong className="font-[600] text-lp-ink">{r.count}</strong> {r.label}
                  </span>
                  <Bars level={r.difficulty} label="Difficulty" />
                  <Bars level={r.impact} label="Impact" />
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-4 border-t border-lp-line px-6 py-3.5 font-lp-mono text-[11.5px] text-lp-ink3" aria-hidden="true">
              <span className="text-lp-ink3">difficulty · impact</span>
              <span className="ml-auto rounded border border-lp-line px-2 py-1 text-lp-ink2">{AUDIT.actions[0]} ↓</span>
              <span className="rounded border border-lp-line px-2 py-1 text-lp-ink2">{AUDIT.actions[1]}</span>
            </div>
          </Window>
          <figcaption className="sr-only">
            Example audit: health score up from {s.from} to {s.to}. Issues: {AUDIT.rows.map((r) => `${r.count} ${r.label}`).join("; ")}.
          </figcaption>
        </figure>
      </Container>
    </Section>
  );
}

/** Score ring in the colour of its band (as in the app): the earlier score faded, the gain since then at full strength. */
function ScoreDial({ from, to }: { from: number; to: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const arc = (v: number) => `${(c * 0.75 * v) / 100} ${c}`;
  return (
    <svg width="88" height="88" viewBox="0 0 88 88" aria-hidden="true">
      <g transform="rotate(135 44 44)" fill="none" strokeLinecap="round">
        <circle cx="44" cy="44" r={r} stroke="var(--track)" strokeWidth="5" strokeDasharray={arc(100)} />
        <circle cx="44" cy="44" r={r} stroke={BAND_COLOR[bandOf(to)]} strokeWidth="5" strokeDasharray={arc(to)} />
        <circle cx="44" cy="44" r={r} stroke="var(--card)" strokeOpacity="0.55" strokeWidth="5" strokeDasharray={arc(from)} />
      </g>
      <text x="44" y="50" textAnchor="middle" className="fill-lp-ink" style={{ font: "540 24px var(--font-geist)", letterSpacing: "-0.04em" }}>
        {to}
      </text>
    </svg>
  );
}
