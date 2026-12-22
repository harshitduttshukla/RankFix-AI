import { FINAL_CTA } from "./landing-content";
import { ArrowLink, Container, Section } from "./primitives";

export function FinalCta() {
  return (
    <Section labelledBy="final-title">
      <Container className="py-28 sm:py-36">
        <h2 id="final-title" className="text-[40px] font-[360] leading-[1.02] tracking-[-0.06em] text-lp-ink sm:text-[60px] lg:text-[76px]" data-reveal>
          {FINAL_CTA.line1}
          <br />
          <em className="font-[320] italic text-lp-ink2">{FINAL_CTA.line2}</em>
        </h2>
        <div className="mt-10">
          <ArrowLink href={FINAL_CTA.cta.href} size="lg">{FINAL_CTA.cta.label}</ArrowLink>
        </div>
      </Container>
    </Section>
  );
}
