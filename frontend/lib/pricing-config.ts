/**
 * Landing-page price estimate. All price logic lives here.
 *
 * ⚠️ PLACEHOLDER PRICES. These numbers are NOT real and were chosen only to make the calculator work.
 * Set real values (and flip `isPlaceholder` to false) before launch; the page shows a "placeholder" badge while it is true.
 */
export const PRICING = {
  isPlaceholder: true,
  currency: "USD",
  pages: { min: 100, max: 10_000, step: 100, default: 500 },
  /** Base price per month includes `includedPages` per website. */
  plans: [
    { id: "solo", label: "Solo", websites: 1, basePrice: 19, includedPages: 500 }, // PLACEHOLDER
    { id: "team", label: "Team", websites: 5, basePrice: 59, includedPages: 1_000 }, // PLACEHOLDER
    { id: "agency", label: "Agency", websites: 25, basePrice: 199, includedPages: 2_000 }, // PLACEHOLDER
  ],
  /** Price per extra block of pages, per website, per month. */
  extraBlockPages: 500,
  extraBlockPrice: 5, // PLACEHOLDER
} as const;

export type PlanId = (typeof PRICING.plans)[number]["id"];

export interface Estimate {
  monthly: number;
  base: number;
  extra: number;
  extraBlocks: number;
  websites: number;
  includedPages: number;
}

/** Monthly estimate for one plan at a given page count per website. */
export function estimateMonthly(planId: PlanId, pages: number): Estimate {
  const plan = PRICING.plans.find((p) => p.id === planId) ?? PRICING.plans[0];
  const over = Math.max(0, pages - plan.includedPages);
  const extraBlocks = Math.ceil(over / PRICING.extraBlockPages);
  const extra = extraBlocks * PRICING.extraBlockPrice * plan.websites;
  return { monthly: plan.basePrice + extra, base: plan.basePrice, extra, extraBlocks, websites: plan.websites, includedPages: plan.includedPages };
}

export const formatPrice = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: PRICING.currency, maximumFractionDigits: 0 }).format(n);
