import { PRICING_COPY } from "./landing-content";
import { PricingCalculator } from "./pricing-calculator";
import { Container, Eyebrow, Heading, Lead, Section } from "./primitives";

export function Pricing() {
  return (
    <Section id={PRICING_COPY.id} labelledBy="pricing-title">
      <Container className="py-24 sm:py-28">
        <div className="max-w-[40rem]" data-reveal>
          <Eyebrow>{PRICING_COPY.eyebrow}</Eyebrow>
          <Heading id="pricing-title" className="mt-5">{PRICING_COPY.title}</Heading>
          <Lead className="mt-5">{PRICING_COPY.body}</Lead>
        </div>
        <div className="mt-12">
          <PricingCalculator />
        </div>
      </Container>
    </Section>
  );
}
