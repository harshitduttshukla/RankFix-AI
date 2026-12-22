import { TIMELINE } from "./landing-content";
import { Container, Eyebrow, Heading, Lead, Section } from "./primitives";
import { TimelinePlayer } from "./timeline";

export function TimelineSection() {
  return (
    <Section id={TIMELINE.id} labelledBy="timeline-title">
      <Container className="py-24 sm:py-28">
        <div className="max-w-[40rem]" data-reveal>
          <Eyebrow>{TIMELINE.eyebrow}</Eyebrow>
          <Heading id="timeline-title" className="mt-5">{TIMELINE.title}</Heading>
          <Lead className="mt-5">{TIMELINE.body}</Lead>
        </div>
        <div className="mt-14">
          <TimelinePlayer />
        </div>
      </Container>
    </Section>
  );
}
