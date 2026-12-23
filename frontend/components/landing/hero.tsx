import { QueryFlowArt } from "./art";
import { HERO } from "./landing-content";
import { MotionFrame } from "./motion-frame";
import { FreeAuditForm } from "./free-audit-form";
import { ArrowLink, Container, Eyebrow, Lead } from "./primitives";

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden">
      <Container className="grid grid-cols-1 items-center gap-14 pb-20 pt-12 sm:pt-20 lg:min-h-[min(820px,calc(100svh-76px))] lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:gap-12 lg:pb-24 lg:pt-16">
        <div>
          <Eyebrow>{HERO.eyebrow}</Eyebrow>
          <h1 id="hero-title" className="lp-h1 mt-7">
            {HERO.line1}
            <br />
            <em className="italic text-brand">
              <NoBreakLastWord text={HERO.line2} />
            </em>
          </h1>
          <Lead className="mt-7 max-w-[29em]">{HERO.sub}</Lead>
          <div className="mt-10 max-w-[34rem]">
            <p className="mb-3 text-[14.5px] font-[540] tracking-[-0.015em] text-lp-ink">{HERO.formLabel}</p>
            <FreeAuditForm size="lg" />
          </div>
          <div className="mt-7 flex flex-wrap items-center gap-x-7 gap-y-3">
            <ArrowLink href={HERO.cta.href}>{HERO.cta.label}</ArrowLink>
            <a href={HERO.secondary.href} className="group inline-flex items-center gap-1.5 text-[15.5px] font-[500] tracking-[-0.015em] text-lp-ink2 no-underline transition-colors hover:text-lp-ink">
              {HERO.secondary.label}
              <span aria-hidden="true" className="inline-block transition-transform duration-200 group-hover:translate-y-0.5">↓</span>
            </a>
          </div>
        </div>
        <MotionFrame name="search queries flowing into a page" className="pb-12">
          <QueryFlowArt label={HERO.artLabel} />
        </MotionFrame>
      </Container>
    </section>
  );
}

/** Keeps the last word (e.g. a hyphenated one) from breaking across lines. */
function NoBreakLastWord({ text }: { text: string }) {
  const i = text.lastIndexOf(" ");
  if (i < 0) return <span className="whitespace-nowrap">{text}</span>;
  return (
    <>
      {text.slice(0, i + 1)}
      <span className="whitespace-nowrap">{text.slice(i + 1)}</span>
    </>
  );
}
