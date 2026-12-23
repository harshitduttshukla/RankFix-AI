import Link from "next/link";
import type { ReactNode } from "react";

/** Shared landing building blocks (server components). */

/** Page-width column: up to 1380px, with side padding that scales with the viewport (see .lp-wrap). */
export function Container({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`lp-wrap ${className}`}>{children}</div>;
}

/** A full-width band separated from the one above by a 1px line. `back` gives it the slightly raised band colour. */
export function Section({
  id,
  labelledBy,
  children,
  className = "",
  tone = "plain",
}: {
  id?: string;
  labelledBy: string;
  children: ReactNode;
  className?: string;
  tone?: "plain" | "back";
}) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={`scroll-mt-20 border-t border-lp-line ${tone === "back" ? "bg-lp-back" : ""} ${className}`}>
      {children}
    </section>
  );
}

export function Eyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`lp-eyebrow ${className}`}>{children}</p>;
}

/** Section headline: large, medium weight, tightly tracked (see .lp-h2). */
export function Heading({ id, children, className = "", as: Tag = "h2" }: { id?: string; children: ReactNode; className?: string; as?: "h1" | "h2" | "h3" }) {
  return (
    <Tag id={id} className={`lp-h2 ${className}`}>
      {children}
    </Tag>
  );
}

export function Lead({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`lp-lead ${className}`}>{children}</p>;
}

/** Section opening: eyebrow and headline on the left, the lead paragraph on the right (stacked on small screens). */
export function SectionIntro({ eyebrow, title, titleId, body, aside }: { eyebrow?: string; title: ReactNode; titleId: string; body?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="lp-intro" data-reveal>
      <div>
        {eyebrow && <Eyebrow className="mb-5">{eyebrow}</Eyebrow>}
        <Heading id={titleId} className="max-w-[13em]">{title}</Heading>
      </div>
      {(body || aside) && (
        <div className="lg:pb-1.5">
          {body && <Lead className="max-w-[31em]">{body}</Lead>}
          {aside}
        </div>
      )}
    </div>
  );
}

/** Solid pill button for the one main action in a view (hero, closing call to action). */
export function PrimaryLink({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link
      href={href}
      className={`group inline-flex h-12 items-center gap-2.5 rounded-full bg-brand-btn pl-6 pr-5 text-[15.5px] font-[560] tracking-[-0.015em] text-on-brand no-underline shadow-[inset_0_1px_0_oklch(1_0_0/0.18),0_1px_2px_oklch(0_0_0/0.2)] transition-[filter,transform] duration-200 hover:brightness-110 active:scale-[0.98] ${className}`}
    >
      {children}
      <span aria-hidden="true" className="inline-block transition-transform duration-200 group-hover:translate-x-0.5">
        →
      </span>
    </Link>
  );
}

/** Text link with a ↗ arrow, for secondary actions. The main action in a view uses PrimaryLink. */
export function ArrowLink({ href, children, external = false, size = "md", className = "" }: { href: string; children: ReactNode; external?: boolean; size?: "md" | "lg"; className?: string }) {
  const cls = `group inline-flex items-center gap-1.5 border-b border-lp-ink/30 pb-0.5 font-[520] tracking-[-0.015em] text-lp-ink no-underline transition-colors hover:border-lp-ink ${
    size === "lg" ? "text-[17px]" : "text-[15.5px]"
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
        <span className="mx-auto min-w-0 truncate rounded-md bg-lp-bg/60 px-3 py-0.5 font-lp-mono text-[11.5px] text-lp-ink3">{url}</span>
        <span className="w-[42px]" />
      </div>
      {children}
    </div>
  );
}

export function MonoLabel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`font-lp-mono text-[12px] tracking-[0.01em] text-lp-ink3 ${className}`}>{children}</span>;
}

/** Small outlined chip; `good` uses the green status colour. */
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
          <span key={i} className={`w-[3px] rounded-sm ${i <= n ? "bg-lp-ink" : "bg-lp-track"}`} style={{ height: 3 + i * 3 }} />
        ))}
      </span>
      {level}
    </span>
  );
}
