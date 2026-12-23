"use client";

import { useState } from "react";
import { TIMELINE } from "./landing-content";
import { useReducedMotion } from "./motion-frame";
import { TimelineVisual } from "./timeline-visuals";

const STEP_SECONDS = 4.5;

/** Auto-advancing timeline. The progress bar's CSS animation drives the advance, so pausing it pauses everything. */
export function TimelinePlayer() {
  const steps = TIMELINE.steps;
  const reduced = useReducedMotion();
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState<boolean | null>(null);
  const isPaused = paused ?? reduced;
  const step = steps[active];

  return (
    <div className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-[7%]" data-paused={isPaused ? "" : undefined}>
      <div>
        <ol className="border-b border-lp-line">
          {steps.map((s, i) => {
            const on = i === active;
            return (
              <li key={s.time} className="relative border-t border-lp-line">
                {on && (
                  <span
                    key={active}
                    aria-hidden="true"
                    className="lp-progress absolute -top-px left-0 h-px w-full bg-lp-ink"
                    style={{ ["--lp-step" as string]: `${STEP_SECONDS}s` }}
                    onAnimationEnd={() => setActive((a) => (a + 1) % steps.length)}
                  />
                )}
                <button
                  type="button"
                  aria-current={on ? "step" : undefined}
                  onClick={() => {
                    setActive(i);
                    setPaused(true);
                  }}
                  className="group grid w-full cursor-pointer grid-cols-[76px_minmax(0,1fr)_16px] items-baseline gap-x-4 py-[18px] text-left sm:grid-cols-[92px_minmax(0,1fr)_16px]"
                >
                  <span className={`font-lp-mono text-[12.5px] transition-colors ${on ? "text-lp-ink" : "text-lp-ink3"}`}>{s.time}</span>
                  <span
                    className={`text-[clamp(17px,1.4vw,21px)] leading-[1.3] tracking-[-0.03em] transition-colors ${
                      on ? "font-[540] text-lp-ink" : "font-[450] text-lp-ink3 group-hover:text-lp-ink2"
                    }`}
                  >
                    {s.title}
                  </span>
                  <span aria-hidden="true" className={`text-[15px] transition-colors ${on ? "text-lp-ink" : "text-lp-ink3/70"}`}>
                    {on ? "•" : "›"}
                  </span>
                  {on && <span className="lp-body col-start-2 mt-2 block text-[15px]">{s.detail}</span>}
                </button>
              </li>
            );
          })}
        </ol>
        {!reduced && (
          <button
            type="button"
            onClick={() => setPaused(!isPaused)}
            aria-pressed={isPaused}
            className="mt-6 inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-lp-line px-4 text-[14px] font-[500] tracking-[-0.01em] text-lp-ink2 transition-colors hover:border-lp-ink/40 hover:text-lp-ink"
          >
            <span aria-hidden="true" className="text-[11px]">{isPaused ? "▶" : "❚❚"}</span>
            {isPaused ? "Play timeline" : "Pause timeline"}
          </button>
        )}
      </div>
      <div className="lg:pt-3">
        <div key={step.visual} className="animate-[lp-fade_400ms_ease-out]">
          <TimelineVisual kind={step.visual} />
        </div>
      </div>
    </div>
  );
}
