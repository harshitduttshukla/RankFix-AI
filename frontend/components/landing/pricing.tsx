import { PRICING_COPY } from "./landing-content";
import { PricingCalculator } from "./pricing-calculator";
import { Container, Section, SectionIntro } from "./primitives";

export function Pricing() {
  return (
    <Section id={PRICING_COPY.id} labelledBy="pricing-title" tone="back">
      <Container className="lp-lane">
        <SectionIntro eyebrow={PRICING_COPY.eyebrow} title={PRICING_COPY.title} titleId="pricing-title" body={PRICING_COPY.body} />
        <div className="mt-14 lg:mt-20">
          <PricingCalculator />
        </div>
      </Container>
    </Section>
  );
}
