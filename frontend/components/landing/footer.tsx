import Link from "next/link";
import { FOOTER, SITE } from "./landing-content";
import { Wordmark } from "./logo";
import { Container } from "./primitives";

export function Footer() {
  return (
    <footer className="border-t border-lp-line">
      <Container className="grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr]">
        <div>
          <Wordmark />
          <p className="mt-4 max-w-[18rem] text-[13.5px] leading-relaxed text-lp-ink3">{FOOTER.tagline}</p>
        </div>
        {FOOTER.groups.map((g) => (
          <nav key={g.title} aria-label={g.title}>
            <h2 className="font-lp-mono text-[11.5px] uppercase tracking-[0.12em] text-lp-ink3">{g.title}</h2>
            <ul className="mt-4 space-y-2.5">
              {g.links.map((l) => (
                <li key={l.label}>
                  {"external" in l && l.external ? (
                    <a href={l.href} target="_blank" rel="noopener noreferrer" className="text-[14px] text-lp-ink2 no-underline hover:text-lp-ink">
                      {l.label} <span aria-hidden="true">↗</span>
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : l.href.startsWith("#") ? (
                    <a href={l.href} className="text-[14px] text-lp-ink2 no-underline hover:text-lp-ink">{l.label}</a>
                  ) : (
                    <Link href={l.href} className="text-[14px] text-lp-ink2 no-underline hover:text-lp-ink">{l.label}</Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </Container>
      <Container className="flex flex-wrap justify-between gap-4 border-t border-lp-line py-6 font-lp-mono text-[11.5px] text-lp-ink3">
        <span>© {new Date().getFullYear()} {SITE.name}</span>
        <span>Read-only Search Console access · nothing published without approval</span>
      </Container>
    </footer>
  );
}
