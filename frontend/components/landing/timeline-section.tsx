import { TIMELINE } from "./landing-content";
import { Container, Section, SectionIntro } from "./primitives";
import { TimelinePlayer } from "./timeline";

export function TimelineSection() {
  return (
    <Section id={TIMELINE.id} labelledBy="timeline-title">
      <Container className="lp-lane">
        <SectionIntro eyebrow={TIMELINE.eyebrow} title={TIMELINE.title} titleId="timeline-title" body={TIMELINE.body} />
        <div className="mt-14 lg:mt-20">
          <TimelinePlayer />
        </div>
      </Container>
    </Section>
  );
}
