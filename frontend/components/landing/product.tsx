import { PRODUCT } from "./landing-content";
import { Container, MonoLabel, Section, SectionIntro, Window } from "./primitives";

export function Product() {
  const w = PRODUCT.window;
  return (
    <Section id={PRODUCT.id} labelledBy="product-title" tone="back">
      <Container className="lp-lane">
        <SectionIntro eyebrow={PRODUCT.eyebrow} title={PRODUCT.title} titleId="product-title" body={PRODUCT.body} />

        <figure className="mt-14 lg:mt-20" data-reveal>
          <Window url={w.url}>
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              {/* Evidence */}
              <div className="border-b border-lp-line p-6 sm:p-8 lg:border-b-0 lg:border-r">
                <MonoLabel>Opportunity · low CTR on page two</MonoLabel>
                <p className="mt-3 font-lp-mono text-[15px] font-[500] text-lp-ink">{w.page}</p>
                <p className="mt-1 text-[14px] text-lp-ink2">
                  Query <span className="font-lp-mono text-lp-ink">“{w.query}”</span>
                </p>
                <dl className="mt-6 grid grid-cols-2 gap-x-4 gap-y-5">
                  {w.stats.map((s) => (
                    <div key={s.label}>
                      <dt className="text-[12.5px] text-lp-ink3">{s.label}</dt>
                      <dd className="mt-0.5 text-[30px] font-[500] tabular-nums tracking-[-0.045em] text-lp-ink">{s.value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-6 border-t border-lp-line pt-4 text-[14px] leading-relaxed text-lp-ink2">{w.reason}</p>
              </div>
              {/* Suggested change */}
              <div className="p-6 sm:p-8">
                <MonoLabel>Suggested change · AI draft</MonoLabel>
                <div className="mt-4 space-y-5">
                  <Diff label="Title" before={w.before} after={w.after} />
                  <Diff label="Meta description" before={w.metaBefore} after={w.metaAfter} />
                </div>
                <div className="mt-7 flex flex-wrap items-center gap-2" aria-hidden="true">
                  <span className="rounded-lg border border-lp-ink/70 bg-lp-ink px-4 py-2 text-[13.5px] font-[550] text-lp-bg">Approve</span>
                  <span className="rounded-lg border border-lp-line px-4 py-2 text-[13.5px] font-[500] text-lp-ink2">Edit</span>
                  <span className="rounded-lg border border-lp-line px-4 py-2 text-[13.5px] font-[500] text-lp-ink2">Reject</span>
                  <span className="ml-auto font-lp-mono text-[11px] text-lp-ink3">nothing is published until you do it</span>
                </div>
              </div>
            </div>
          </Window>
          <figcaption className="sr-only">
            Example opportunity: {w.page} ranks at position 11.4 for “{w.query}” with 8,420 impressions and 0.9% CTR. Suggested title: {w.after}.
          </figcaption>
        </figure>

        <ul className="mt-16 grid gap-10 md:grid-cols-3 md:gap-[6%] lg:mt-20">
          {PRODUCT.features.map((f, i) => (
            <li key={f.title} data-reveal>
              <MonoLabel>0{i + 1}</MonoLabel>
              <h3 className="lp-h3 mt-3">{f.title}</h3>
              <p className="lp-body mt-3 max-w-[30em]">{f.body}</p>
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
      <p className="text-[12.5px] text-lp-ink3">{label}</p>
      <div className="mt-1.5 overflow-hidden rounded-lg border border-lp-line font-lp-mono text-[13px] leading-relaxed">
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
