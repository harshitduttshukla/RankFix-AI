/**
 * Monochrome line-art illustrations (server components, inline SVG).
 * Motion uses only opacity and transform (classes in globals.css) and stops under prefers-reduced-motion
 * or inside a [data-paused] ancestor.
 */

const QUERIES = ["seo pricing guide", "how much does seo cost", "seo retainer price", "seo agency rates", "local seo cost"];

/** Hero: many query lines converge into one page, which a magnifier scans. */
export function QueryFlowArt({ label }: { label: string }) {
  const n = 26;
  const lines = Array.from({ length: n }, (_, i) => {
    const y = 28 + (i * 464) / (n - 1);
    const ty = 196 + (i * 96) / (n - 1);
    return `M0 ${y.toFixed(1)} C 170 ${y.toFixed(1)}, 230 ${ty.toFixed(1)}, 352 ${ty.toFixed(1)}`;
  });
  return (
    <svg viewBox="0 0 560 520" role="img" aria-label={label} className="h-auto w-full">
      <defs>
        <pattern id="qf-hatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="currentColor" strokeWidth="0.7" />
        </pattern>
        <pattern id="qf-hatch-fine" patternUnits="userSpaceOnUse" width="3" height="3" patternTransform="rotate(-30)">
          <line x1="0" y1="0" x2="0" y2="3" stroke="currentColor" strokeWidth="0.5" />
        </pattern>
        <linearGradient id="qf-fade" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="white" stopOpacity="0" />
          <stop offset="0.25" stopColor="white" stopOpacity="1" />
        </linearGradient>
        <mask id="qf-mask">
          <rect width="560" height="520" fill="url(#qf-fade)" />
        </mask>
      </defs>

      {/* Query lines */}
      <g className="text-lp-ink" mask="url(#qf-mask)" fill="none">
        {lines.map((d, i) => (
          <path key={i} d={d} stroke="currentColor" strokeOpacity="0.16" strokeWidth="0.8" />
        ))}
        {lines.map((d, i) =>
          i % 2 === 0 ? (
            <path key={`p${i}`} d={d} stroke="currentColor" strokeOpacity="0.75" strokeWidth="1" className="lp-pulse" style={{ animationDelay: `${(i * 0.37) % 4.8}s` }} />
          ) : null,
        )}
      </g>

      {/* A few query labels */}
      <g className="fill-lp-ink3" style={{ font: "10px var(--font-geist-mono)" }} aria-hidden="true">
        {QUERIES.map((q, i) => (
          <text key={q} x="8" y={62 + i * 96}>
            {q}
          </text>
        ))}
      </g>

      {/* The page, drifting gently */}
      <g className="lp-drift text-lp-ink">
        <rect x="366" y="132" width="168" height="232" rx="6" fill="url(#qf-hatch)" opacity="0.22" />
        <rect x="352" y="118" width="168" height="232" rx="6" className="fill-lp-bg" stroke="currentColor" strokeOpacity="0.7" />
        <g stroke="currentColor" strokeLinecap="round">
          <line x1="370" y1="140" x2="470" y2="140" strokeOpacity="0.85" strokeWidth="3" />
          <line x1="370" y1="152" x2="436" y2="152" strokeOpacity="0.4" strokeWidth="2" />
          {[176, 186, 196, 206, 216, 236, 246, 256, 266, 286, 296, 306, 316, 326].map((y, i) => (
            <line key={y} x1="370" y1={y} x2={i % 4 === 3 ? 446 : 502} y2={y} strokeOpacity="0.22" strokeWidth="1" />
          ))}
        </g>
        <rect x="470" y="232" width="34" height="40" fill="url(#qf-hatch-fine)" opacity="0.5" />

        {/* Magnifier scanning the page */}
        <g className="lp-scan">
          <circle cx="486" cy="190" r="30" className="fill-lp-bg" fillOpacity="0.55" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="486" cy="190" r="24" fill="none" stroke="currentColor" strokeOpacity="0.3" />
          <path d="M466 176 A 24 24 0 0 1 490 166" fill="none" stroke="currentColor" strokeOpacity="0.6" strokeLinecap="round" />
          <line x1="507" y1="212" x2="530" y2="236" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
        </g>
      </g>

      {/* Position marker: the page moving up */}
      <g style={{ font: "11px var(--font-geist-mono)" }}>
        <text x="352" y="392" className="fill-lp-ink3">position</text>
        <text x="420" y="392" className="fill-lp-ink2">11.4</text>
        <text x="452" y="392" className="fill-lp-ink3">→</text>
        <text x="470" y="392" className="fill-lp-good lp-pulse" style={{ animationDuration: "6s" }}>fix drafted</text>
      </g>
    </svg>
  );
}

/** Timeline / audit: one site fans out into many pages being checked. */
export function FanOutArt({ label, broken = [3, 9] }: { label: string; broken?: number[] }) {
  const n = 12;
  return (
    <svg viewBox="0 0 400 260" role="img" aria-label={label} className="h-auto w-full">
      <g className="text-lp-ink" fill="none" stroke="currentColor">
        <circle cx="40" cy="130" r="16" strokeOpacity="0.8" />
        <ellipse cx="40" cy="130" rx="7" ry="16" strokeOpacity="0.4" />
        <line x1="24" y1="130" x2="56" y2="130" strokeOpacity="0.4" />
        {Array.from({ length: n }, (_, i) => {
          const y = 14 + (i * 232) / (n - 1);
          const d = `M56 130 C 160 130, 200 ${y}, 320 ${y}`;
          const bad = broken.includes(i);
          return (
            <g key={i}>
              <path d={d} strokeOpacity={bad ? 0.5 : 0.18} strokeDasharray={bad ? "3 4" : undefined} strokeWidth="0.9" />
              <path d={d} strokeOpacity="0.8" className="lp-pulse" style={{ animationDelay: `${i * 0.3}s` }} />
              <rect x="322" y={y - 7} width="18" height="14" rx="2" strokeOpacity={bad ? 0.9 : 0.5} />
              {bad ? (
                <path d={`M350 ${y - 4} l8 8 M358 ${y - 4} l-8 8`} className="text-lp-bad" stroke="currentColor" strokeWidth="1.4" />
              ) : (
                <path d={`M349 ${y} l3 3 l6 -6`} strokeOpacity="0.55" strokeWidth="1.2" />
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

/**
 * Safety: an engraved padlock in front of a page. Everything is centred on one axis (CX): the page, the shackle, the body, the keyhole
 * and the rings, which are centred on the whole lock and fit inside the viewBox. The shackle legs run
 * down behind the body so the lock never shows a gap while the shackle drifts.
 */
export function LockArt({ label }: { label: string }) {
  const CX = 200;
  // Body 150 x 124 (about 6:5), shackle 64% of the body width.
  const body = { x: CX - 75, y: 200, w: 150, h: 124 };
  const ARC_Y = 152; // centre of the shackle's arc
  const shackle = (r: number) => `M${CX - r} ${body.y + 16} V ${ARC_Y} A ${r} ${r} 0 0 1 ${CX + r} ${ARC_Y} V ${body.y + 16}`;
  const lockCY = (ARC_Y - 48 + body.y + body.h) / 2; // middle of shackle top to body bottom
  const key = { cy: body.y + body.h / 2 - 10 };
  return (
    <svg viewBox="0 0 440 420" role="img" aria-label={label} className="h-auto w-full">
      <defs>
        <pattern id="lk-hatch" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(35)">
          <line x1="0" y1="0" x2="0" y2="4" stroke="currentColor" strokeWidth="0.6" />
        </pattern>
        <clipPath id="lk-body">
          <rect x={body.x} y={body.y} width={body.w} height={body.h} rx="14" />
        </clipPath>
      </defs>
      <g className="text-lp-ink" fill="none" stroke="currentColor">
        {/* Page behind */}
        <rect x={CX - 115} y="44" width="230" height="300" rx="6" strokeOpacity="0.25" />
        {[68, 80, 108, 120, 132, 144, 172, 184].map((y, i) => (
          <line key={y} x1={CX - 93} y1={y} x2={i % 3 === 2 ? CX + 25 : CX + 93} y2={y} strokeOpacity="0.15" />
        ))}
        {/* Concentric guard lines, centred on the lock */}
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <circle key={i} cx={CX} cy={lockCY} r={112 + i * 14} strokeOpacity={0.1 - i * 0.012} />
        ))}
        {/* Shackle: a 14px tube between an outer and an inner edge */}
        <g className="lp-drift">
          <path d={shackle(41)} strokeWidth="15" className="stroke-lp-bg" />
          <path d={shackle(41)} strokeWidth="14" strokeOpacity="0.12" />
          <path d={shackle(48)} strokeWidth="1.2" strokeOpacity="0.85" />
          <path d={shackle(34)} strokeWidth="1" strokeOpacity="0.5" />
        </g>
        {/* Body with engraved hatching */}
        <rect x={body.x} y={body.y} width={body.w} height={body.h} rx="14" className="fill-lp-bg" strokeOpacity="0.9" strokeWidth="1.2" />
        <g clipPath="url(#lk-body)">
          <rect x={CX} y={body.y} width={body.w / 2} height={body.h} fill="url(#lk-hatch)" stroke="none" opacity="0.35" />
          {Array.from({ length: 8 }, (_, i) => (
            <line key={i} x1={body.x} y1={body.y + 14 + i * 14} x2={body.x + body.w} y2={body.y + 14 + i * 14} strokeOpacity="0.07" />
          ))}
        </g>
        {/* Keyhole, centred on the body */}
        <circle cx={CX} cy={key.cy} r="11" strokeOpacity="0.9" />
        <path d={`M${CX - 5} ${key.cy + 9} L ${CX - 7} ${key.cy + 34} H ${CX + 7} L ${CX + 5} ${key.cy + 9}`} strokeOpacity="0.9" />
      </g>
      <g style={{ font: "10px var(--font-geist-mono)" }} className="fill-lp-ink3">
        <text x={CX + 127} y="64">approved_by</text>
        <text x={CX + 127} y="80">page_version</text>
        <text x={CX + 127} y="96">recrawl: match</text>
      </g>
    </svg>
  );
}
