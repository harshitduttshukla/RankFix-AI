/*
 * Checks the Razorpay plans configured in RAZORPAY_<PLAN>_<MONTHLY|YEARLY>_PLAN_ID against the database prices
 * (amount in paise, INR, period, interval 1) through the Razorpay API, and records the matching ones so automatic
 * renewal can use them. Read-only at Razorpay: it never creates, edits or deletes a plan.
 *
 *   npm run billing:link-plans              # check only
 *   npm run billing:link-plans -- --apply   # check and record matching plans
 *   npm run billing:link-plans -- --apply --replace   # also switch prices already linked to another plan
 */
import { prisma } from '../config/database.js';
import { billingStatus } from '../services/billing/config.js';
import { linkConfiguredPlans } from '../services/billing/plan-links.js';
import { paymentProvider } from '../services/billing/provider/index.js';

const args = new Set(process.argv.slice(2));

async function main() {
  const status = billingStatus();
  if (!status.enabled) throw new Error(`Billing is not enabled or configured (${status.reason}).`);
  const provider = paymentProvider();
  console.log(`Razorpay ${provider.mode} mode${args.has('--apply') ? '' : ' (check only; pass --apply to record)'}`);
  const results = await linkConfiguredPlans(provider, { apply: args.has('--apply'), replace: args.has('--replace') });
  let bad = 0;
  for (const r of results) {
    const label = `${r.planId} ${r.interval === 'YEAR' ? 'yearly' : 'monthly'} ₹${r.amountMinor / 100}`;
    const remote = r.remote ? ` [${r.remote.name ?? ''} · ${r.remote.amountMinor} paise ${r.remote.currency} · ${r.remote.period} × ${r.remote.interval}]` : '';
    const ok = ['linked', 'already_linked', 'would_link'].includes(r.status);
    if (!ok) bad++;
    console.log(`  ${ok ? '✓' : '✗'} ${label.padEnd(22)} ${r.envName} = ${r.providerPlanId ?? '(not set)'}: ${r.status}${remote}${r.issues.length ? ` — ${r.issues.join('; ')}` : ''}`);
  }
  if (bad) {
    process.exitCode = 1;
    console.log(`${bad} plan(s) need attention. Nothing was created at Razorpay.`);
  }
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
