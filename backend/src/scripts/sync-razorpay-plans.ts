/*
 * Creates the Razorpay recurring plans for every active paid price and records their ids (automatic renewal only).
 * Idempotent: a plan already recorded, or found at Razorpay with our rankfix_price_id note, is reused, never duplicated.
 * A price with a plan configured in RAZORPAY_<PLAN>_<INTERVAL>_PLAN_ID is never created here: use billing:link-plans.
 *
 *   npm run billing:sync-plans            # uses PAYMENT_MODE (test by default)
 *   npm run billing:sync-plans -- --live  # required as well when PAYMENT_MODE=live
 *   npm run billing:sync-plans -- --dry-run
 */
import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { billingStatus } from '../services/billing/config.js';
import { configuredPlanId } from '../services/billing/plan-links.js';
import { paymentProvider } from '../services/billing/provider/index.js';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');

async function main() {
  const status = billingStatus();
  if (!status.enabled) throw new Error(`Billing is not enabled or configured (${status.reason}). Set BILLING_ENABLED=true and the Razorpay keys.`);
  if (env.PAYMENT_MODE === 'live' && !args.has('--live')) throw new Error('PAYMENT_MODE=live: pass --live to confirm creating LIVE Razorpay plans.');
  const provider = paymentProvider();
  console.log(`Razorpay ${provider.mode} mode${dryRun ? ' (dry run)' : ''}`);

  const prices = await prisma.planPrice.findMany({ where: { isActive: true, currency: 'INR', plan: { isFree: false, isActive: true } }, include: { plan: true, providerRefs: true } });
  const remote = await provider.listPlans();
  for (const price of prices) {
    const label = `${price.plan.name} ${price.interval === 'YEAR' ? 'yearly' : 'monthly'} v${price.version} (₹${price.amountMinor / 100})`;
    if (price.providerRefs.some((r) => r.provider === provider.name && r.mode === provider.mode)) {
      console.log(`  ✓ ${label}: already mapped`);
      continue;
    }
    const configured = configuredPlanId(price.planId, price.interval);
    if (configured?.id) {
      console.log(`  ! ${label}: ${configured.envName} is set; not creating a plan. Run npm run billing:link-plans -- --apply`);
      continue;
    }
    const period = price.interval === 'YEAR' ? 'yearly' : 'monthly';
    const found = remote.find((p) => p.notes.rankfix_price_id === price.id && p.amountMinor === price.amountMinor && p.currency === price.currency && p.period === period && p.interval === 1);
    let providerPlanId = found?.id;
    if (!providerPlanId) {
      if (dryRun) {
        console.log(`  + ${label}: would create`);
        continue;
      }
      providerPlanId = (
        await provider.createPlan({ name: `RankFix ${price.plan.name} (${period})`, description: price.plan.tagline, amountMinor: price.amountMinor, currency: price.currency, interval: price.interval, notes: { rankfix_price_id: price.id, rankfix_plan_id: price.planId } })
      ).id;
      console.log(`  + ${label}: created ${providerPlanId}`);
    } else {
      console.log(`  ✓ ${label}: found existing ${providerPlanId}`);
    }
    if (!dryRun) {
      await prisma.planPriceProviderRef.create({ data: { priceId: price.id, provider: provider.name, mode: provider.mode, providerPlanId } });
      await prisma.billingAuditLog.create({ data: { action: 'provider_plan.mapped', entityType: 'PlanPrice', entityId: price.id, after: { provider: provider.name, mode: provider.mode, providerPlanId } } });
    }
  }
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
