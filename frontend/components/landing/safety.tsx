import { LockArt } from "./art";
import { SAFETY } from "./landing-content";
import { MotionFrame } from "./motion-frame";
import { Container, Eyebrow, Heading, Lead, Section } from "./primitives";

export function Safety() {
  return (
    <Section id={SAFETY.id} labelledBy="safety-title">
      <Container className="grid grid-cols-1 items-center gap-14 py-24 sm:py-28 lg:grid-cols-2 lg:gap-16">
        <div data-reveal>
          <Eyebrow>{SAFETY.eyebrow}</Eyebrow>
          <Heading id="safety-title" className="mt-5">{SAFETY.title}</Heading>
          <Lead className="mt-5 max-w-[30rem]">{SAFETY.body}</Lead>
          <dl className="mt-10 grid gap-x-8 gap-y-7 sm:grid-cols-2">
            {SAFETY.points.map((p) => (
              <div key={p.title} className="border-t border-lp-line pt-4">
                <dt className="text-[15.5px] text-lp-ink">{p.title}</dt>
                <dd className="mt-1.5 text-[14px] leading-relaxed text-lp-ink2">{p.body}</dd>
              </div>
            ))}
          </dl>
        </div>
        <MotionFrame name="padlock" className="mx-auto w-full max-w-[460px] pb-12">
          <LockArt label={SAFETY.artLabel} />
        </MotionFrame>
      </Container>
    </Section>
  );
}
