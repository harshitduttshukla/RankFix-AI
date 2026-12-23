import { FreeAuditForm } from "./free-audit-form";
import { FREE_AUDIT } from "./landing-content";
import { ArrowLink, Container, Eyebrow, Heading, Lead, Section } from "./primitives";

/** The free one-page check: what it gives, the 16 categories it covers, and the URL field again. */
export function FreeCheck() {
  const f = FREE_AUDIT;
  const max = Math.max(...f.categories.map((c) => c.weight));
  return (
    <Section id={f.id} labelledBy="free-title" tone="back">
      <Container className="lp-lane">
        <div className="lp-intro" data-reveal>
          <div>
            <Eyebrow className="mb-5">{f.eyebrow}</Eyebrow>
            <Heading id="free-title" className="max-w-[13em]">{f.title}</Heading>
          </div>
          <div className="lg:pb-1.5">
            <Lead className="max-w-[31em]">{f.body}</Lead>
            <FreeAuditForm className="mt-8 max-w-[34rem]" />
          </div>
        </div>

        <div className="mt-[clamp(56px,6vw,96px)] grid grid-cols-1 gap-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-[7%]">
          <ol className="grid content-start gap-0 border-t border-lp-line" data-reveal>
            {f.gets.map((g, i) => (
              <li key={g.title} className="grid grid-cols-[44px_1fr] border-b border-lp-line py-6">
                <span className="pt-1 font-lp-mono text-[12px] text-lp-ink3" aria-hidden="true">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span>
                  <span className="lp-h3 block text-[clamp(18px,1.4vw,22px)]">{g.title}</span>
                  <span className="lp-body mt-1.5 block">{g.body}</span>
                </span>
              </li>
            ))}
          </ol>

          <figure data-reveal className="min-w-0">
            <figcaption className="lp-eyebrow mb-4">{f.ledgerLabel}</figcaption>
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-lp-ink/25 font-lp-mono text-[11.5px] uppercase tracking-[0.08em] text-lp-ink3">
                  <th scope="col" className="py-2.5 font-[450]">{f.ledgerHead[0]}</th>
                  <th scope="col" className="w-[70px] py-2.5 text-right font-[450]">{f.ledgerHead[1]}</th>
                  <th scope="col" className="w-[30%] py-2.5 pl-6 font-[450]">{f.ledgerHead[2]}</th>
                </tr>
              </thead>
              <tbody>
                {f.categories.map((c) => (
                  <tr key={c.name} className="border-b border-lp-line align-top">
                    <th scope="row" className="py-3 pr-4 font-normal">
                      <span className="block text-[15px] font-[560] tracking-[-0.02em] text-lp-ink">{c.name}</span>
                      <span className="mt-0.5 hidden text-[13px] text-lp-ink3 sm:block">{c.sample}</span>
                    </th>
                    <td className="py-3 text-right font-lp-mono text-[13px] tabular-nums text-lp-ink2">{c.checks}</td>
                    <td className="py-3 pl-6">
                      <span className="flex items-center gap-2.5 pt-1">
                        <span className="h-1.5 flex-1 rounded-full bg-lp-ink/[0.08]" aria-hidden="true">
                          <span className="block h-full rounded-full bg-lp-ink/70" style={{ width: `${(c.weight / max) * 100}%` }} />
                        </span>
                        <span className="w-8 text-right font-lp-mono text-[12px] tabular-nums text-lp-ink3">{c.weight}%</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-lp-mono text-[12.5px] text-lp-ink2">
                  <td className="py-3">Total</td>
                  <td className="py-3 text-right tabular-nums">{f.categories.reduce((a, c) => a + c.checks, 0)}</td>
                  <td className="py-3 pl-6 text-right tabular-nums">100%</td>
                </tr>
              </tfoot>
            </table>
          </figure>
        </div>

        <p className="mt-12 flex flex-wrap items-center gap-x-4 gap-y-2 text-[16px] text-lp-ink2">
          {f.upsell.lead}
          <ArrowLink href={f.upsell.href}>{f.upsell.label}</ArrowLink>
        </p>
      </Container>
    </Section>
  );
}
