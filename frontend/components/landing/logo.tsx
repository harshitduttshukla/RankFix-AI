/** RankFix AI mark: three rising bars, the last one a check (opportunity found, fix approved). Monochrome. */
export function LogoMark({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <rect x="0.5" y="0.5" width="31" height="31" rx="8" fill="none" stroke="currentColor" strokeOpacity="0.35" />
      <rect x="7" y="17" width="4" height="8" rx="1.5" fill="currentColor" opacity="0.45" />
      <rect x="14" y="12" width="4" height="13" rx="1.5" fill="currentColor" opacity="0.7" />
      <path d="M20.5 13.5l2.6 2.6 5-6.1" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="21" y="18" width="4" height="7" rx="1.5" fill="currentColor" />
    </svg>
  );
}

/** `accent` colours "AI" (every page passes text-brand); without it the wordmark is one colour. */
export function Wordmark({ className = "", size = "md", accent }: { className?: string; size?: "md" | "lg"; accent?: string }) {
  return (
    <span className={`inline-flex items-center ${size === "lg" ? "gap-2.5" : "gap-2"} ${className || "text-lp-ink"}`}>
      <LogoMark className={size === "lg" ? "h-7 w-7" : "h-6 w-6"} />
      <span className={`${size === "lg" ? "text-[20px]" : "text-[16.5px]"} font-[600] tracking-[-0.045em]`}>
        RankFix <span className={accent ?? "opacity-55"}>AI</span>
      </span>
    </span>
  );
}
