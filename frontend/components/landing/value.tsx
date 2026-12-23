import { VALUE } from "./landing-content";
import { Container, Heading } from "./primitives";

export function Value() {
  return (
    <section aria-labelledby="value-title" className="border-t border-lp-line">
      <Container className="lp-lane text-center">
        <div data-reveal>
          <Heading id="value-title" className="mx-auto max-w-[15em]">{VALUE.title}</Heading>
          <div className="lp-lead mx-auto mt-7 max-w-[34em] space-y-1 text-balance">
            {VALUE.body.map((l) => <p key={l}>{l}</p>)}
          </div>
        </div>
      </Container>
    </section>
  );
}
