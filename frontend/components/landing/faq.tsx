import { FAQ } from "./landing-content";
import { Container, Heading, Section } from "./primitives";

/** Native <details> accordion: works without JavaScript and is keyboard accessible. */
export function Faq() {
  return (
    <Section id="faq" labelledBy="faq-title">
      <Container className="lp-lane grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1fr)] lg:gap-[8%]">
        <Heading id="faq-title">{FAQ.title}</Heading>
        <div className="border-t border-lp-line">
          {FAQ.items.map((f) => (
            <details key={f.q} className="group border-b border-lp-line">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-6 text-[clamp(17px,1.42vw,22px)] font-[500] leading-[1.34] tracking-[-0.028em] text-lp-ink transition-colors hover:text-lp-ink2 [&::-webkit-details-marker]:hidden">
                {f.q}
                <span aria-hidden="true" className="relative h-3.5 w-3.5 shrink-0 transition-transform duration-300 group-open:rotate-45">
                  <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-current" />
                  <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-current" />
                </span>
              </summary>
              <p className="lp-body max-w-[36em] pb-7 pr-6">{f.a}</p>
            </details>
          ))}
        </div>
      </Container>
    </Section>
  );
}
