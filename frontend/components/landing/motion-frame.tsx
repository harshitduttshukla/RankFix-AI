"use client";

import { useEffect, useSyncExternalStore, useState, type ReactNode } from "react";

const query = "(prefers-reduced-motion: reduce)";
const subscribe = (cb: () => void) => {
  const m = window.matchMedia(query);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
/** True when the visitor asked for reduced motion (false during SSR). */
export function useReducedMotion() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

/** Delay before animations start, so the first paint settles (keeps Speed Index and LCP low). */
const START_DELAY_MS = 4000;

/** Wraps an animated illustration with a pause/play control. Paused state stops every animation inside via [data-paused]. */
export function MotionFrame({ children, name, className = "" }: { children: ReactNode; name: string; className?: string }) {
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState<boolean | null>(null);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setStarted(true), START_DELAY_MS);
    return () => window.clearTimeout(t);
  }, []);
  const isPaused = paused ?? reduced;
  return (
    <div className={`relative ${className}`} data-paused={isPaused || !started ? "" : undefined}>
      {children}
      {!reduced && (
        <button
          type="button"
          onClick={() => setPaused(!isPaused)}
          aria-pressed={isPaused}
          className="absolute bottom-0 right-0 inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-lp-line bg-lp-bg/80 px-3.5 text-[13px] font-[500] tracking-[-0.01em] text-lp-ink2 backdrop-blur-sm transition-colors hover:border-lp-ink/40 hover:text-lp-ink"
        >
          <span aria-hidden="true" className="text-[10px]">{isPaused ? "▶" : "❚❚"}</span>
          {isPaused ? "Play animation" : "Pause animation"}
          <span className="sr-only">: {name}</span>
        </button>
      )}
    </div>
  );
}
