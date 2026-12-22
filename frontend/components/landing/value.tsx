import { VALUE } from "./landing-content";
import { Container, Heading } from "./primitives";

export function Value() {
  return (
    <section aria-labelledby="value-title" className="border-t border-lp-line">
      <Container className="py-24 text-center sm:py-32">
        <div data-reveal>
          <Heading id="value-title" className="mx-auto max-w-[17ch]">{VALUE.title}</Heading>
          <div className="mx-auto mt-7 max-w-[36rem] space-y-1 text-[16px] leading-[1.65] text-lp-ink2 sm:text-[17px]">
            {VALUE.body.map((l) => <p key={l}>{l}</p>)}
          </div>
        </div>
      </Container>
    </section>
  );
}
