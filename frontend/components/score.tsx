/** Shared status language for the app's site audit and the public free-check report: score bands and status icons. */

export type BandKey = "structural" | "quick_fixes" | "sound";

/** Score bands: 0–69 red, 70–89 amber, 90–100 green. Rings use --ring-amber (a deeper amber in light mode). */
export const BAND_COLOR: Record<BandKey, string> = { sound: "var(--green)", quick_fixes: "var(--ring-amber)", structural: "var(--red)" };
export const BAND_TEXT: Record<BandKey, string> = { sound: "text-green", quick_fixes: "text-amber", structural: "text-red" };
export const BANDS = [
  { key: "structural", range: "0–69", label: "structural", width: 69 },
  { key: "quick_fixes", range: "70–89", label: "quick fixes", width: 20 },
  { key: "sound", range: "90–100", label: "sound", width: 11 },
] as const;
export const bandOf = (score: number): BandKey => (score >= 90 ? "sound" : score >= 70 ? "quick_fixes" : "structural");

/** Small band bar plus a dot legend, shown under the band label. `bar={false}` when a scale is already drawn above it. */
export function BandLegend({ className = "", bar = true }: { className?: string; bar?: boolean }) {
  return (
    <div className={className}>
      <div className={bar ? "flex gap-[5px]" : "hidden"} aria-hidden>
        {BANDS.map((b) => (
          <span key={b.key} className="h-[5px] rounded-full" style={{ width: b.width, background: BAND_COLOR[b.key] }} />
        ))}
      </div>
      <ul className={`${bar ? "mt-2" : ""} flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-ink3`}>
        {BANDS.map((b) => (
          <li key={b.key} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full" style={{ background: BAND_COLOR[b.key] }} />
            {b.range} {b.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 24px-grid stroke icons, drawn in currentColor so they take the colour of the pill or text around them. */
const ICON_PATH = {
  critical: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m15 9-6 6M9 9l6 6" />
    </>
  ),
  warning: <path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />,
  recommendation: <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" />,
  passed: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
};
export type StatusKind = keyof typeof ICON_PATH;

export function StatusIcon({ kind, className = "size-[13px]" }: { kind: StatusKind; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden="true">
      {ICON_PATH[kind]}
    </svg>
  );
}

/** Tinted status pill classes: colour-tint background, stronger tint border, bright text. Never a solid fill. */
export const TINT = {
  red: "bg-red-bg text-red border-red-br",
  amber: "bg-amber-bg text-amber border-amber-br",
  blue: "bg-blue-bg text-blue border-blue-br",
  green: "bg-green-bg text-green border-green-br",
} as const;
