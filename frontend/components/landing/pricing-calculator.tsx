"use client";

import { useId, useState } from "react";
import { estimateMonthly, formatPrice, PRICING, type PlanId } from "@/lib/pricing-config";
import { PRICING_COPY } from "./landing-content";
import { ArrowLink } from "./primitives";

export function PricingCalculator() {
  const id = useId();
  const [pages, setPages] = useState<number>(PRICING.pages.default);
  const [plan, setPlan] = useState<PlanId>("team");
  const est = estimateMonthly(plan, pages);
  const pct = ((pages - PRICING.pages.min) / (PRICING.pages.max - PRICING.pages.min)) * 100;

  return (
    <div className="grid gap-10 rounded-2xl border border-lp-line bg-lp-panel p-6 shadow-lp-window sm:p-10 lg:grid-cols-[3fr_2fr] lg:gap-14">
      <div className="space-y-8">
        <div>
          <div className="flex items-baseline justify-between gap-4">
            <label htmlFor={`${id}-pages`} className="text-[15px] font-[500] text-lp-ink2">{PRICING_COPY.pagesLabel}</label>
            <output htmlFor={`${id}-pages`} className="text-[26px] font-[540] tabular-nums tracking-[-0.04em] text-lp-ink">{pages.toLocaleString("en-US")}</output>
          </div>
          <input
            id={`${id}-pages`}
            type="range"
            min={PRICING.pages.min}
            max={PRICING.pages.max}
            step={PRICING.pages.step}
            value={pages}
            onChange={(e) => setPages(Number(e.target.value))}
            className="lp-range mt-4 w-full"
            style={{ ["--lp-fill" as string]: `${pct}%` }}
          />
          <div className="mt-2 flex justify-between font-lp-mono text-[11px] text-lp-ink3" aria-hidden="true">
            <span>{PRICING.pages.min}</span>
            <span>{PRICING.pages.max.toLocaleString("en-US")}</span>
          </div>
        </div>
        <fieldset>
          <legend className="text-[15px] font-[500] text-lp-ink2">{PRICING_COPY.planLabel}</legend>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {PRICING.plans.map((p) => (
              <label
                key={p.id}
                className={`cursor-pointer rounded-xl border px-4 py-3.5 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-lp-ink ${
                  plan === p.id ? "border-lp-ink/60 bg-lp-raised" : "border-lp-line hover:border-lp-ink/30"
                }`}
              >
                <input type="radio" name={`${id}-plan`} value={p.id} checked={plan === p.id} onChange={() => setPlan(p.id)} className="sr-only" />
                <span className="block text-[16px] font-[550] tracking-[-0.025em] text-lp-ink">{p.label}</span>
                <span className="mt-0.5 block font-lp-mono text-[11px] text-lp-ink3">
                  {p.websites} {p.websites === 1 ? "site" : "sites"}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <div className="flex flex-col justify-between gap-8 border-t border-lp-line pt-8 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-[500] text-lp-ink2">Estimated price</span>
            {PRICING.isPlaceholder && (
              <span className="rounded border border-lp-bad/50 px-1.5 py-0.5 font-lp-mono text-[10.5px] uppercase tracking-[0.08em] text-lp-bad">placeholder</span>
            )}
          </div>
          <p className="mt-3 text-[clamp(52px,5.4vw,84px)] font-[480] leading-none tabular-nums tracking-[-0.06em] text-lp-ink" aria-live="polite">
            {formatPrice(est.monthly)}
            <span className="ml-2 text-[15px] font-[450] tracking-[-0.01em] text-lp-ink3">{PRICING_COPY.perMonth}</span>
          </p>
          <dl className="mt-6 space-y-2 font-lp-mono text-[12.5px] text-lp-ink3">
            <div className="flex justify-between"><dt>Base, {est.includedPages.toLocaleString("en-US")} pages per site</dt><dd>{formatPrice(est.base)}</dd></div>
            <div className="flex justify-between">
              <dt>Extra pages × {est.websites} {est.websites === 1 ? "site" : "sites"}</dt>
              <dd>{formatPrice(est.extra)}</dd>
            </div>
          </dl>
        </div>
        <ArrowLink href={PRICING_COPY.cta.href}>{PRICING_COPY.cta.label}</ArrowLink>
      </div>
    </div>
  );
}
