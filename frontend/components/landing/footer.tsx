import Link from "next/link";
import { FOOTER, SITE } from "./landing-content";
import { Wordmark } from "./logo";
import { Container } from "./primitives";

export function Footer() {
  return (
    <footer className="border-t border-lp-line">
      <Container className="grid gap-10 py-16 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr] lg:py-20">
        <div>
          <Wordmark size="lg" accent="text-brand" />
          <p className="mt-5 max-w-[20rem] text-[15px] leading-relaxed text-lp-ink3">{FOOTER.tagline}</p>
        </div>
        {FOOTER.groups.map((g) => (
          <nav key={g.title} aria-label={g.title}>
            <h2 className="lp-eyebrow text-[11.5px]">{g.title}</h2>
            <ul className="mt-5 space-y-3">
              {g.links.map((l) => (
                <li key={l.label}>
                  {"external" in l && l.external ? (
                    <a href={l.href} target="_blank" rel="noopener noreferrer" className="text-[15px] tracking-[-0.015em] text-lp-ink2 no-underline transition-colors hover:text-lp-ink">
                      {l.label} <span aria-hidden="true">↗</span>
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : l.href.startsWith("#") ? (
                    <a href={l.href} className="text-[15px] tracking-[-0.015em] text-lp-ink2 no-underline transition-colors hover:text-lp-ink">{l.label}</a>
                  ) : (
                    <Link href={l.href} className="text-[15px] tracking-[-0.015em] text-lp-ink2 no-underline transition-colors hover:text-lp-ink">{l.label}</Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </Container>
      <Container className="flex flex-wrap justify-between gap-4 border-t border-lp-line py-6 font-lp-mono text-[12px] text-lp-ink3">
        <span>© {new Date().getFullYear()} {SITE.name}</span>
        <span>Read-only Search Console access · nothing published without approval</span>
      </Container>
    </footer>
  );
}
