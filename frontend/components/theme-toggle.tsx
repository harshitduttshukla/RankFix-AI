"use client";

import { useTheme } from "next-themes";
import { useCallback, useEffect, useSyncExternalStore } from "react";

const subscribe = () => () => {};
/** True once hydrated: the theme is only known in the browser, so render a placeholder until then. */
const useMounted = () => useSyncExternalStore(subscribe, () => true, () => false);

type Props = { className?: string };

/**
 * Light / dark switch. Same behaviour as harshitshukla.dev: the new theme wipes in from the side
 * (View Transitions API, where supported) and the D key toggles it outside text fields.
 */
export function ThemeToggle({ className = "" }: Props) {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useMounted();
  const isDark = resolvedTheme === "dark";
  const next = isDark ? "light" : "dark";

  const toggle = useCallback(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduce) return setTheme(next);
    const clipPath = isDark
      ? ["inset(0 100% 0 0)", "inset(0 0 0 0)"] // to light: left → right
      : ["inset(0 0 0 100%)", "inset(0 0 0 0)"]; // to dark: right → left
    document
      .startViewTransition(() => setTheme(next))
      .ready.then(() =>
        document.documentElement.animate(
          { clipPath },
          { duration: 550, easing: "cubic-bezier(0.83, 0, 0.17, 1)", pseudoElement: "::view-transition-new(root)" },
        ),
      )
      .catch(() => {});
  }, [isDark, next, setTheme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key.toLowerCase() !== "d" || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (t?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName ?? "")) return;
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  const base = `inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${className}`;
  if (!mounted) return <span className={base} aria-hidden="true" />;

  return (
    <button
      type="button"
      onClick={toggle}
      className={`${base} cursor-pointer`}
      aria-label={`Switch to ${next} mode (D)`}
      title={`Switch to ${next} mode (D)`}
    >
      {isDark ? (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
        </svg>
      )}
    </button>
  );
}
