/*
 * Recovers one automatic-renewal subscription whose payment Razorpay collected but RankFix never recorded (checkout
 * confirmation and webhook both missed). Reads our database and Razorpay, shows every check and the exact changes,
 * and changes nothing unless --apply is given. It never creates a payment, subscription, plan or refund at Razorpay,
 * and it grants nothing by hand: --apply runs the same verified path as the billing worker.
 *
 *   npm run billing:reconcile-subscription -- sub_XXXXXXXX            # dry run (default)
 *   npm run billing:reconcile-subscription -- sub_XXXXXXXX --apply    # apply the changes shown by the dry run
 */
import type { Subscription } from '@prisma/client';
import { prisma } from '../config/database.js';
import { getEntitlements } from '../services/billing/entitlements.js';
import { billingStatus } from '../services/billing/config.js';
import { paymentProvider } from '../services/billing/provider/index.js';
import { applySubscriptionReconciliation, planSubscriptionReconciliation, type SubscriptionReconcilePlan } from '../services/billing/subscription-reconcile.js';

const argv = process.argv.slice(2);
const apply = argv.includes('--apply');
const providerSubscriptionId = argv.find((a) => /^sub_[A-Za-z0-9]{6,40}$/.test(a));

const d = (x: Date | null | undefined) => (x ? x.toISOString() : '—');
const inr = (minor: number | null | undefined, cur?: string | null) => (minor == null ? '—' : `${(minor / 100).toFixed(2)} ${cur ?? ''}`.trim());
const LIMIT_KEYS = ['projects', 'websites', 'site_audits', 'content_crawls', 'gsc_syncs'] as const;

async function printEntitlements(label: string, organizationId: string) {
  const ent = await getEntitlements(organizationId);
  const limits = LIMIT_KEYS.map((k) => `${k} ${ent.features[k]?.limit ?? '—'}`).join(' · ');
  console.log(`${label}: plan ${ent.plan.name} (${ent.plan.id}) — ${limits}`);
}

async function printDatabase(sub: Subscription) {
  console.log('\nDatabase');
  console.log(`  subscription ${sub.id}  org ${sub.organizationId}`);
  console.log(`    plan ${sub.planId} / ${sub.priceId} / ${sub.interval}  ${inr(sub.amountMinor, sub.currency)}  ${sub.renewalMode} ${sub.source} ${sub.mode}`);
  console.log(`    status ${sub.status}  provider status ${sub.providerStatus ?? '—'}  period ${d(sub.currentPeriodStart)} → ${d(sub.currentPeriodEnd)}  created ${d(sub.createdAt)}`);
  if (sub.endedReason) console.log(`    ended ${d(sub.endedAt)} (${sub.endedReason})`);
  const others = await prisma.subscription.findMany({ where: { organizationId: sub.organizationId, id: { not: sub.id }, status: { in: ['ACTIVE', 'PAST_DUE', 'INCOMPLETE'] } } });
  for (const o of others) console.log(`  other open subscription ${o.id}: ${o.planId} ${o.status} ${o.renewalMode} ${o.mode} ${o.providerSubscriptionId ?? ''} until ${d(o.currentPeriodEnd)}`);
  const payments = await prisma.payment.findMany({ where: { subscriptionId: sub.id }, orderBy: { createdAt: 'asc' } });
  console.log(`  payments recorded for it: ${payments.length}`);
  for (const p of payments) console.log(`    ${p.providerPaymentId} ${inr(p.amountMinor, p.currency)} ${p.status} ${d(p.periodStart)} → ${d(p.periodEnd)} receipt ${p.receiptNumber ?? '—'}`);
  const audit = await prisma.billingAuditLog.findMany({ where: { entityId: sub.id }, orderBy: { createdAt: 'asc' }, take: 30 });
  console.log(`  audit log: ${audit.map((a) => `${a.action}@${a.createdAt.toISOString().slice(11, 19)}`).join(', ') || 'none'}`);
  const hooks = await prisma.webhookEvent.findMany({ where: { payload: { path: ['payload', 'subscription', 'entity', 'id'], equals: sub.providerSubscriptionId! } }, orderBy: { receivedAt: 'asc' } });
  console.log(`  webhook events stored for it: ${hooks.length}`);
  for (const h of hooks) console.log(`    ${h.eventType} ${h.status} attempts ${h.attempts} received ${d(h.receivedAt)}${h.error ? ` — ${h.error.slice(0, 120)}` : ''}`);
  await printEntitlements('  access now', sub.organizationId);
}

function printProvider(plan: SubscriptionReconcilePlan) {
  const ps = plan.providerSubscription;
  console.log('\nRazorpay (read-only)');
  if (ps) console.log(`  ${ps.id} plan ${ps.planId} status ${ps.status} paid_count ${ps.paidCount ?? '—'} current ${d(ps.currentStart)} → ${d(ps.currentEnd)}`);
  for (const i of plan.invoices) console.log(`  invoice ${i.id} ${i.status} ${inr(i.amountPaidMinor, i.currency)}/${inr(i.amountMinor, i.currency)} payment ${i.paymentId ?? '—'} period ${d(i.billingStart)} → ${d(i.billingEnd)}`);
  console.log('\nChecks');
  for (const c of plan.checks) console.log(`  ${c.ok ? '✓' : '✗'} ${c.name}: ${c.detail}`);
  for (const c of plan.charges) {
    const p = c.payment;
    console.log(`  ✓ ${p.id}: ${p.status}, ${inr(p.amountMinor, p.currency)}, refunded ${p.amountRefundedMinor}, invoice ${p.invoiceId}, method ${p.method ?? '—'}`);
  }
  for (const a of plan.alreadyRecorded) console.log(`  • ${a.paymentId} (invoice ${a.invoiceId}) is already recorded`);
  for (const s of plan.skipped) console.log(`  ✗ ${s.paymentId ?? s.invoiceId}: not applied — ${s.reason}`);
}

async function printProposal(plan: SubscriptionReconcilePlan) {
  const sub = plan.subscription;
  console.log('\nProposed changes');
  if (!plan.eligible) return console.log('  none: a check above failed, so nothing will be applied.');
  if (!plan.charges.length) return console.log('  none: no verified charge is missing from the database.');
  const last = plan.charges.at(-1)!;
  const newEnd = sub.currentPeriodEnd && sub.currentPeriodEnd > last.periodEnd ? sub.currentPeriodEnd : last.periodEnd;
  const newStart = newEnd === last.periodEnd ? last.periodStart : sub.currentPeriodStart;
  console.log(`  Subscription ${sub.id}`);
  console.log(`    status              ${sub.status} → ACTIVE`);
  console.log(`    currentPeriodStart  ${d(sub.currentPeriodStart)} → ${d(newStart)}`);
  console.log(`    currentPeriodEnd    ${d(sub.currentPeriodEnd)} → ${d(newEnd)}`);
  console.log(`    providerStatus      ${sub.providerStatus ?? '—'} → ${plan.providerSubscription?.status}`);
  if (sub.graceUntil || sub.endedAt) console.log('    graceUntil, endedAt, endedReason → cleared');
  for (const c of plan.charges) {
    console.log(`  New Payment row: ${c.payment.id}  ${inr(c.payment.amountMinor, c.payment.currency)}  CAPTURED  ${c.payment.method ?? ''}  period ${d(c.periodStart)} → ${d(c.periodEnd)}  receipt number assigned on apply`);
  }
  const others = await prisma.subscription.findMany({ where: { organizationId: sub.organizationId, id: { not: sub.id }, status: { in: ['ACTIVE', 'PAST_DUE'] } } });
  for (const o of others) console.log(`  Other subscription ${o.id} (${o.planId} ${o.status}) → ended as replaced${o.renewalMode === 'AUTO' && o.providerSubscriptionId && !o.cancelAtPeriodEnd ? `, and ${o.providerSubscriptionId} cancelled at Razorpay` : ''}`);
  if (!others.length) console.log('  No other subscription of this organization is affected.');
  console.log(`  Audit log: ${sub.status === 'INCOMPLETE' ? 'subscription.started' : 'subscription.renewed'} + subscription.reconciled`);
}

async function main() {
  if (!providerSubscriptionId) throw new Error('Usage: npm run billing:reconcile-subscription -- sub_XXXXXXXX [--apply]');
  const status = billingStatus();
  if (!status.enabled) throw new Error(`Billing is not enabled or configured (${status.reason}).`);
  const provider = paymentProvider();
  console.log(`Razorpay ${provider.mode} mode — ${apply ? 'APPLY' : 'dry run (nothing is changed; pass --apply to apply)'}`);

  const sub = await prisma.subscription.findUnique({ where: { providerSubscriptionId } });
  if (!sub) throw new Error(`No subscription with provider id ${providerSubscriptionId} in this database.`);
  await printDatabase(sub);
  const plan = await planSubscriptionReconciliation(sub, provider);
  printProvider(plan);
  await printProposal(plan);
  if (!plan.eligible) process.exitCode = 1;
  if (!apply || !plan.eligible || !plan.charges.length) return;

  console.log('\nApplying…');
  const res = await applySubscriptionReconciliation(plan, { auditRefusal: true });
  for (const a of res.applied) console.log(`  ${a.paymentId}: ${a.result}`);
  console.log(`  result: ${res.status}`);
  await printDatabase(await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } }));
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
