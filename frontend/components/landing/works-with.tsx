import type { ReactNode } from "react";
import { WORKS_WITH } from "./landing-content";
import { Container } from "./primitives";

const ICONS: Record<string, ReactNode> = {
  chart: <path d="M4 19V11M10 19V5M16 19v-6M22 19H2" />,
  brackets: <path d="M8 5L3 12l5 7M16 5l5 7-5 7M13.5 4l-3 16" />,
  page: <path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
    </>
  ),
};

export function WorksWith() {
  return (
    <section aria-label={WORKS_WITH.label} className="border-t border-lp-line">
      <Container className="py-11 lg:py-12">
        <div className="grid items-center gap-8 lg:grid-cols-[150px_1fr]">
          <p className="lp-eyebrow">{WORKS_WITH.label}</p>
          <ul className="grid grid-cols-1 gap-x-8 gap-y-7 min-[480px]:grid-cols-2 lg:grid-cols-4">
            {WORKS_WITH.items.map((it) => (
              <li key={it.name} className="flex items-center gap-3.5">
                <svg viewBox="0 0 24 24" className="h-7 w-7 shrink-0 text-lp-ink2" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {ICONS[it.icon]}
                </svg>
                <span>
                  <span className="block text-[clamp(16px,1.25vw,19px)] font-[540] tracking-[-0.035em] text-lp-ink">{it.name}</span>
                  <span className="mt-0.5 block font-lp-mono text-[11.5px] text-lp-ink3">{it.note}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="mt-9 text-[14px] text-lp-ink3 lg:pl-[182px]">{WORKS_WITH.footnote}</p>
      </Container>
    </section>
  );
}
