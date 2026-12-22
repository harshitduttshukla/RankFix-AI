import { PRODUCT } from "./landing-content";
import { Container, Eyebrow, Heading, Lead, MonoLabel, Section, Window } from "./primitives";

export function Product() {
  const w = PRODUCT.window;
  return (
    <Section id={PRODUCT.id} labelledBy="product-title">
      <Container className="py-24 sm:py-28">
        <div className="max-w-[40rem]" data-reveal>
          <Eyebrow>{PRODUCT.eyebrow}</Eyebrow>
          <Heading id="product-title" className="mt-5">{PRODUCT.title}</Heading>
          <Lead className="mt-5">{PRODUCT.body}</Lead>
        </div>

        <figure className="mt-14" data-reveal>
          <Window url={w.url}>
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              {/* Evidence */}
              <div className="border-b border-lp-line p-6 lg:border-b-0 lg:border-r">
                <MonoLabel>Opportunity · low CTR on page two</MonoLabel>
                <p className="mt-3 font-lp-mono text-[14px] text-lp-ink">{w.page}</p>
                <p className="mt-1 text-[13.5px] text-lp-ink2">
                  Query <span className="font-lp-mono text-lp-ink">“{w.query}”</span>
                </p>
                <dl className="mt-6 grid grid-cols-2 gap-x-4 gap-y-5">
                  {w.stats.map((s) => (
                    <div key={s.label}>
                      <dt className="text-[12px] text-lp-ink3">{s.label}</dt>
                      <dd className="mt-0.5 font-lp-mono text-[24px] font-[300] text-lp-ink">{s.value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-6 border-t border-lp-line pt-4 text-[13px] leading-relaxed text-lp-ink2">{w.reason}</p>
              </div>
              {/* Suggested change */}
              <div className="p-6">
                <MonoLabel>Suggested change · AI draft</MonoLabel>
                <div className="mt-4 space-y-5">
                  <Diff label="Title" before={w.before} after={w.after} />
                  <Diff label="Meta description" before={w.metaBefore} after={w.metaAfter} />
                </div>
                <div className="mt-7 flex flex-wrap items-center gap-2" aria-hidden="true">
                  <span className="rounded-md border border-lp-ink/70 bg-lp-ink px-3.5 py-1.5 text-[13px] text-lp-bg">Approve</span>
                  <span className="rounded-md border border-lp-line px-3.5 py-1.5 text-[13px] text-lp-ink2">Edit</span>
                  <span className="rounded-md border border-lp-line px-3.5 py-1.5 text-[13px] text-lp-ink2">Reject</span>
                  <span className="ml-auto font-lp-mono text-[11px] text-lp-ink3">nothing is published until you do it</span>
                </div>
              </div>
            </div>
          </Window>
          <figcaption className="sr-only">
            Example opportunity: {w.page} ranks at position 11.4 for “{w.query}” with 8,420 impressions and 0.9% CTR. Suggested title: {w.after}.
          </figcaption>
        </figure>

        <ul className="mt-16 grid gap-10 border-t border-lp-line pt-10 md:grid-cols-3 md:gap-8">
          {PRODUCT.features.map((f, i) => (
            <li key={f.title} data-reveal>
              <MonoLabel>0{i + 1}</MonoLabel>
              <h3 className="mt-3 text-[18px] font-[450] tracking-[-0.02em] text-lp-ink">{f.title}</h3>
              <p className="mt-2 text-[14.5px] leading-relaxed text-lp-ink2">{f.body}</p>
            </li>
          ))}
        </ul>
      </Container>
    </Section>
  );
}

function Diff({ label, before, after }: { label: string; before: string; after: string }) {
  return (
    <div>
      <p className="text-[12px] text-lp-ink3">{label}</p>
      <div className="mt-1.5 overflow-hidden rounded-md border border-lp-line font-lp-mono text-[12.5px] leading-relaxed">
        <p className="flex gap-3 bg-lp-bad/[0.06] px-3 py-2 text-lp-ink3">
          <span aria-hidden="true">−</span>
          <span className="line-through decoration-lp-ink3/50">{before}</span>
        </p>
        <p className="flex gap-3 border-t border-lp-line bg-lp-good/[0.06] px-3 py-2 text-lp-ink">
          <span aria-hidden="true" className="text-lp-good">+</span>
          <span>{after}</span>
        </p>
      </div>
    </div>
  );
}
