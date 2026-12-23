import { FINAL_CTA } from "./landing-content";
import { Container, PrimaryLink, Section } from "./primitives";

export function FinalCta() {
  return (
    <Section labelledBy="final-title">
      <Container className="py-[clamp(96px,10vw,176px)] text-center">
        <h2 id="final-title" className="lp-h2 mx-auto max-w-[16em] text-[clamp(40px,4.8vw,78px)]" data-reveal>
          {FINAL_CTA.line1}
          <br />
          <em className="italic">{FINAL_CTA.line2}</em>
        </h2>
        <div className="mt-11">
          <PrimaryLink href={FINAL_CTA.cta.href}>{FINAL_CTA.cta.label}</PrimaryLink>
        </div>
      </Container>
    </Section>
  );
}
