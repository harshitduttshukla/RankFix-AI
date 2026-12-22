import { QueryFlowArt } from "./art";
import { HERO } from "./landing-content";
import { MotionFrame } from "./motion-frame";
import { ArrowLink, Container, Eyebrow, Lead } from "./primitives";

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden">
      <Container className="grid grid-cols-1 items-center gap-12 pb-20 pt-14 sm:pt-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-10 lg:pb-28 lg:pt-24">
        <div>
          <Eyebrow>{HERO.eyebrow}</Eyebrow>
          <h1 id="hero-title" className="mt-6 text-[40px] font-[380] leading-[1.02] tracking-[-0.06em] text-lp-ink sm:text-[52px] lg:text-[62px]">
            {HERO.line1}
            <br />
            <em className="font-[340] italic text-lp-ink2">
              <NoBreakLastWord text={HERO.line2} />
            </em>
          </h1>
          <Lead className="mt-7 max-w-[30rem]">{HERO.sub}</Lead>
          <div className="mt-9 flex flex-wrap items-center gap-x-8 gap-y-4">
            <ArrowLink href={HERO.cta.href} size="lg">{HERO.cta.label}</ArrowLink>
            <a href={HERO.secondary.href} className="text-[15px] text-lp-ink3 no-underline transition-colors hover:text-lp-ink">
              {HERO.secondary.label}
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
