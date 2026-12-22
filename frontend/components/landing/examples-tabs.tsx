"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { EXAMPLES } from "./landing-content";

/** Accessible tabs (arrow keys move between tabs) showing input → output examples. */
export function ExamplesTabs() {
  const tabs = EXAMPLES.tabs;
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const t = tabs[active];

  const onKey = (e: KeyboardEvent) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = (active + d + tabs.length) % tabs.length;
    setActive(next);
    refs.current[next]?.focus();
  };

  return (
    <div>
      <div role="tablist" aria-label="Examples" className="flex gap-1 overflow-x-auto border-b border-lp-line" onKeyDown={onKey}>
        {tabs.map((tab, i) => (
          <button
            key={tab.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            id={`ex-tab-${tab.id}`}
            role="tab"
            type="button"
            aria-selected={i === active}
            aria-controls={`ex-panel-${tab.id}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            className={`-mb-px shrink-0 cursor-pointer border-b px-4 py-3 text-[14.5px] transition-colors ${
              i === active ? "border-lp-ink text-lp-ink" : "border-transparent text-lp-ink3 hover:text-lp-ink2"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div id={`ex-panel-${t.id}`} role="tabpanel" aria-labelledby={`ex-tab-${t.id}`} className="grid gap-4 pt-8 md:grid-cols-[1fr_auto_1fr] md:items-stretch">
        <figure className="rounded-lg border border-lp-line bg-lp-panel p-5">
          <figcaption className="font-lp-mono text-[11.5px] uppercase tracking-[0.1em] text-lp-ink3">Input · {t.inputLabel}</figcaption>
          <pre className="mt-3 overflow-x-auto whitespace-pre font-lp-mono text-[12.5px] leading-[1.9] text-lp-ink2">{t.input.join("\n")}</pre>
        </figure>
        <div aria-hidden="true" className="flex items-center justify-center font-lp-mono text-lp-ink3 md:px-2">
          <span className="md:hidden">↓</span>
          <span className="hidden md:inline">→</span>
        </div>
        <figure className="rounded-lg border border-lp-ink/25 bg-lp-raised p-5">
          <figcaption className="font-lp-mono text-[11.5px] uppercase tracking-[0.1em] text-lp-ink3">Output · {t.outputLabel}</figcaption>
          <div className="mt-3 space-y-1.5 text-[15px] leading-relaxed text-lp-ink">
            {t.output.map((o) => <p key={o}>{o}</p>)}
          </div>
        </figure>
      </div>
      <p className="mt-5 text-[14px] text-lp-ink3">{t.note}</p>
    </div>
  );
}
