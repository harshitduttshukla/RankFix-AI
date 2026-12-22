import { FAQ } from "./landing-content";
import { Container, Heading, Section } from "./primitives";

/** Native <details> accordion: works without JavaScript and is keyboard accessible. */
export function Faq() {
  return (
    <Section id="faq" labelledBy="faq-title">
      <Container className="grid grid-cols-1 gap-12 py-24 sm:py-28 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]">
        <Heading id="faq-title">{FAQ.title}</Heading>
        <div className="border-t border-lp-line">
          {FAQ.items.map((f) => (
            <details key={f.q} className="group border-b border-lp-line">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-[16.5px] text-lp-ink [&::-webkit-details-marker]:hidden">
                {f.q}
                <span aria-hidden="true" className="font-lp-mono text-[18px] text-lp-ink3 transition-transform duration-200 group-open:rotate-45">+</span>
              </summary>
              <p className="max-w-[38rem] pb-6 text-[15px] leading-relaxed text-lp-ink2">{f.a}</p>
            </details>
          ))}
        </div>
      </Container>
    </Section>
  );
}
