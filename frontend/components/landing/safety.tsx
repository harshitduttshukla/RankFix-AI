import { LockArt } from "./art";
import { SAFETY } from "./landing-content";
import { MotionFrame } from "./motion-frame";
import { Container, Eyebrow, Heading, Lead, Section } from "./primitives";

export function Safety() {
  return (
    <Section id={SAFETY.id} labelledBy="safety-title">
      <Container className="lp-lane grid grid-cols-1 items-center gap-14 lg:grid-cols-2 lg:gap-[7%]">
        <div data-reveal>
          <Eyebrow>{SAFETY.eyebrow}</Eyebrow>
          <Heading id="safety-title" className="mt-5">{SAFETY.title}</Heading>
          <Lead className="mt-5 max-w-[30rem]">{SAFETY.body}</Lead>
          <dl className="mt-10 grid gap-x-8 gap-y-7 sm:grid-cols-2">
            {SAFETY.points.map((p) => (
              <div key={p.title} className="border-t border-lp-line pt-4">
                <dt className="text-[17px] font-[560] tracking-[-0.03em] text-lp-ink">{p.title}</dt>
                <dd className="mt-2 text-[15px] leading-[1.6] tracking-[-0.012em] text-lp-ink3">{p.body}</dd>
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
