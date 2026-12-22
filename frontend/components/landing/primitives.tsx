import Link from "next/link";
import type { ReactNode } from "react";

/** Shared landing building blocks (server components). */

export function Container({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-[1200px] px-5 sm:px-8 ${className}`}>{children}</div>;
}

/** A full-width band separated from the one above by a 1px line. */
export function Section({ id, labelledBy, children, className = "" }: { id?: string; labelledBy: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={`scroll-mt-16 border-t border-lp-line ${className}`}>
      {children}
    </section>
  );
}

export function Eyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`font-lp-mono text-[12px] uppercase tracking-[0.12em] text-lp-ink3 ${className}`}>{children}</p>;
}

/** Large, light, tightly tracked headline. */
export function Heading({ id, children, className = "", as: Tag = "h2" }: { id?: string; children: ReactNode; className?: string; as?: "h1" | "h2" | "h3" }) {
  return (
    <Tag id={id} className={`text-balance text-[34px] font-[380] leading-[1.08] tracking-[-0.035em] text-lp-ink sm:text-[46px] lg:text-[52px] ${className}`}>
      {children}
    </Tag>
  );
}

export function Lead({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`text-pretty text-[16px] leading-[1.6] text-lp-ink2 sm:text-[17px] ${className}`}>{children}</p>;
}

/** Text link with a ↗ arrow; the primary CTA style too (no filled buttons on the landing page). */
export function ArrowLink({ href, children, external = false, size = "md", className = "" }: { href: string; children: ReactNode; external?: boolean; size?: "md" | "lg"; className?: string }) {
  const cls = `group inline-flex items-center gap-1.5 border-b border-lp-ink/30 pb-0.5 font-[450] text-lp-ink no-underline transition-colors hover:border-lp-ink ${
    size === "lg" ? "text-[17px]" : "text-[15px]"
  } ${className}`;
  const arrow = (
    <span aria-hidden="true" className="inline-block transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5">
      ↗
    </span>
  );
  if (external || href.startsWith("http")) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
        {children}
        {arrow}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    );
  }
  if (href.startsWith("#")) {
    return (
      <a href={href} className={cls}>
        {children}
        {arrow}
      </a>
    );
  }
  return (
    <Link href={href} className={cls}>
      {children}
      {arrow}
    </Link>
  );
}

/** Dark app window frame for product mockups. Decorative chrome is hidden from assistive tech. */
export function Window({ url, children, className = "" }: { url: string; children: ReactNode; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-xl bg-lp-panel shadow-lp-window ${className}`}>
      <div className="flex items-center gap-3 border-b border-lp-line px-4 py-2.5" aria-hidden="true">
        <span className="flex gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-lp-ink/15" />
          <span className="h-2.5 w-2.5 rounded-full bg-lp-ink/15" />
          <span className="h-2.5 w-2.5 rounded-full bg-lp-ink/15" />
        </span>
        <span className="mx-auto min-w-0 truncate rounded-md bg-lp-bg/60 px-3 py-0.5 font-lp-mono text-[11px] text-lp-ink3">{url}</span>
        <span className="w-[42px]" />
      </div>
      {children}
    </div>
  );
}

export function MonoLabel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`font-lp-mono text-[11.5px] text-lp-ink3 ${className}`}>{children}</span>;
}

/** Small outlined chip; `good` uses the single accent colour. */
export function Pill({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "good" }) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 font-lp-mono text-[11px] ${
        tone === "good" ? "border-lp-good/40 text-lp-good" : "border-lp-line text-lp-ink2"
      }`}
    >
      {children}
    </span>
  );
}

/** Difficulty / impact as three bars plus the word. */
export function Bars({ level, label }: { level: string; label: string }) {
  const n = { Easy: 1, Low: 1, Moderate: 2, Medium: 2, Hard: 3, High: 3 }[level] ?? 1;
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-lp-ink2">
      <span className="sr-only">{label}: </span>
      <span aria-hidden="true" className="inline-flex items-end gap-[2px]">
        {[1, 2, 3].map((i) => (
          <span key={i} className={`w-[3px] rounded-sm ${i <= n ? "bg-lp-ink2" : "bg-lp-ink/15"}`} style={{ height: 3 + i * 3 }} />
        ))}
      </span>
      {level}
    </span>
  );
}
