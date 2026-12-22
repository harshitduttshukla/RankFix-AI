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
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16" data-paused={isPaused ? "" : undefined}>
      <div>
        <ol className="relative">
          {steps.map((s, i) => {
            const on = i === active;
            return (
              <li key={s.time} className="relative border-l border-lp-line pl-5">
                {on && (
                  <span
                    key={active}
                    aria-hidden="true"
                    className="lp-progress-y absolute -left-px top-0 h-full w-px bg-lp-ink"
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
                  className="block w-full cursor-pointer py-3 text-left"
                >
                  <span className={`block font-lp-mono text-[12px] ${on ? "text-lp-ink" : "text-lp-ink3"}`}>{s.time}</span>
                  <span className={`mt-0.5 block text-[16px] transition-colors ${on ? "text-lp-ink" : "text-lp-ink3 hover:text-lp-ink2"}`}>{s.title}</span>
                  {on && <span className="mt-1 block text-[14px] leading-relaxed text-lp-ink2">{s.detail}</span>}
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
          className="mt-6 inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-lp-line px-3.5 font-lp-mono text-[11.5px] text-lp-ink2 transition-colors hover:border-lp-ink/40 hover:text-lp-ink"
        >
          <span aria-hidden="true">{isPaused ? "▶" : "❚❚"}</span>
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
