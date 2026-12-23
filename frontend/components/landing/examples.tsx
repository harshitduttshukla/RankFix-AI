import { EXAMPLES } from "./landing-content";
import { ExamplesTabs } from "./examples-tabs";
import { Container, Section, SectionIntro } from "./primitives";

export function Examples() {
  return (
    <Section labelledBy="examples-title">
      <Container className="lp-lane">
        <SectionIntro eyebrow={EXAMPLES.eyebrow} title={EXAMPLES.title} titleId="examples-title" />
        <div className="mt-12 lg:mt-16">
          <ExamplesTabs />
        </div>
      </Container>
    </Section>
  );
}
