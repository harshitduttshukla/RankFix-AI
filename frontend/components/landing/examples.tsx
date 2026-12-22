import { EXAMPLES } from "./landing-content";
import { ExamplesTabs } from "./examples-tabs";
import { Container, Eyebrow, Heading, Section } from "./primitives";

export function Examples() {
  return (
    <Section labelledBy="examples-title">
      <Container className="py-24 sm:py-28">
        <div data-reveal>
          <Eyebrow>{EXAMPLES.eyebrow}</Eyebrow>
          <Heading id="examples-title" className="mt-5">{EXAMPLES.title}</Heading>
        </div>
        <div className="mt-12">
          <ExamplesTabs />
        </div>
      </Container>
    </Section>
  );
}
