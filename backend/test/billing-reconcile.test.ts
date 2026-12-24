/**
 * Recovery of automatic-renewal charges that Razorpay collected but RankFix never heard about: the checkout
 * confirmation failed and the webhook was rejected or lost in Test Mode.
 * Razorpay is FakeRazorpay (real signature and parsing code, no network, no money).
 */
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/database.js';
import { env } from '../src/config/env.js';
import { closeRedis } from '../src/config/redis.js';
import { closeCrawlQueue } from '../src/queues/crawl.queue.js';
import { closeSiteAuditQueue } from '../src/queues/site-audit.queue.js';
import { getEntitlements } from '../src/services/billing/entitlements.js';
import { runBillingMaintenance } from '../src/services/billing/maintenance.js';
import { addInterval } from '../src/services/billing/periods.js';
import { linkConfiguredPlans } from '../src/services/billing/plan-links.js';
import { setPaymentProviderForTests } from '../src/services/billing/provider/index.js';
import { ProviderError } from '../src/services/billing/provider/types.js';
import { planSubscriptionReconciliation, reconcileSubscription } from '../src/services/billing/subscription-reconcile.js';
import { createLogger } from '../src/utils/logger.js';
import { FakeRazorpay, subscriptionSignature, TEST_KEY_ID, TEST_KEY_SECRET, TEST_WEBHOOK_SECRET, webhookBody, webhookSignature } from './fake-razorpay.js';
import { app, clientWithProject, resetDb } from './helpers.js';

type C = Awaited<ReturnType<typeof clientWithProject>>;
let fake: FakeRazorpay;

const PLANS = {
  RAZORPAY_BASIC_MONTHLY_PLAN_ID: { id: 'plan_BasicMonthly01', amountMinor: 9_900, period: 'monthly' },
  RAZORPAY_BASIC_YEARLY_PLAN_ID: { id: 'plan_BasicYearly001', amountMinor: 99_900, period: 'yearly' },
  RAZORPAY_PRO_MONTHLY_PLAN_ID: { id: 'plan_ProMonthly0001', amountMinor: 99_900, period: 'monthly' },
  RAZORPAY_PRO_YEARLY_PLAN_ID: { id: 'plan_ProYearly00001', amountMinor: 999_900, period: 'yearly' },
  RAZORPAY_AGENCY_MONTHLY_PLAN_ID: { id: 'plan_AgencyMonthly1', amountMinor: 249_900, period: 'monthly' },
  RAZORPAY_AGENCY_YEARLY_PLAN_ID: { id: 'plan_AgencyYearly01', amountMinor: 2_499_900, period: 'yearly' },
} as const;

function configure(overrides: Partial<typeof env> = {}) {
  Object.assign(env, {
    BILLING_ENABLED: true, PAYMENT_MODE: 'test', RAZORPAY_KEY_ID: TEST_KEY_ID, RAZORPAY_KEY_SECRET: TEST_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    RAZORPAY_SUBSCRIPTIONS_ENABLED: true, AI_FEATURES_ENABLED: false, BILLING_GRACE_DAYS: 3, BILLING_REFUND_REVOKES_ACCESS: true,
    ...Object.fromEntries(Object.entries(PLANS).map(([k, v]) => [k, v.id])),
    ...overrides,
  });
}

beforeEach(async () => {
  await resetDb();
  configure();
  fake = new FakeRazorpay();
  for (const v of Object.values(PLANS)) fake.plans.push({ id: v.id, name: 'RankFix', period: v.period, interval: 1, amountMinor: v.amountMinor, currency: 'INR', notes: {} });
  setPaymentProviderForTests(fake);
  await linkConfiguredPlans(fake, { apply: true });
});

afterEach(() => setPaymentProviderForTests(null));

afterAll(async () => {
  Object.assign(env, { BILLING_ENABLED: false, RAZORPAY_SUBSCRIPTIONS_ENABLED: false, PAYMENT_MODE: 'test' });
  for (const k of Object.keys(PLANS)) Object.assign(env, { [k]: undefined });
  await closeCrawlQueue();
  await closeSiteAuditQueue();
  await closeRedis();
  await prisma.$disconnect();
});

const orgOf = (c: C) => c.project.organizationId;
const planOf = async (c: C) => (await getEntitlements(orgOf(c))).plan.id;
const maintain = (now = new Date()) => runBillingMaintenance(now, { reconcilePauseMs: 0 });
const subRow = (sid: string) => prisma.subscription.findUniqueOrThrow({ where: { providerSubscriptionId: sid } });
const paymentsOf = (sid: string) => prisma.payment.findMany({ where: { subscription: { providerSubscriptionId: sid } }, orderBy: { periodStart: 'asc' } });
const hook = (raw: string, eventId: string) =>
  request(app).post('/api/billing/webhooks/razorpay').set('content-type', 'application/json').set('x-razorpay-signature', webhookSignature(raw)).set('x-razorpay-event-id', eventId).send(raw);
const flipFirst = (hex: string) => (hex[0] === '0' ? '1' : '0') + hex.slice(1);
const ago = (ms: number, from = new Date()) => new Date(from.getTime() - ms);
const MIN = 60_000;
const HOUR = 60 * MIN;

/** Starts a subscription checkout through the API. Razorpay has not charged anything yet. */
async function startCheckout(c: C, planId = 'basic') {
  const checkout = (await c.post('/api/billing/create-subscription', { planId, interval: 'MONTH' }).expect(201)).body;
  const sid = checkout.subscriptionId as string;
  // Older than the 2-minute settling window the maintenance job waits for.
  await prisma.subscription.update({ where: { providerSubscriptionId: sid }, data: { createdAt: ago(10 * MIN) } });
  return { checkout, sid };
}

/** Razorpay collected the first ₹99 charge; neither the checkout callback nor any webhook reached us. */
async function paidButUnrecorded(c: C) {
  const { sid } = await startCheckout(c);
  const start = ago(8 * MIN);
  const charge = fake.chargeSubscription(sid, { amountMinor: 9_900, start, end: addInterval(start, 'MONTH') });
  return { sid, start, ...charge };
}

describe('missed first charge', () => {
  it('the maintenance job activates a paid subscription whose checkout confirmation and webhook were both missed', async () => {
    const c = await clientWithProject('missed');
    const { sid, start, payment } = await paidButUnrecorded(c);
    expect(await planOf(c)).toBe('free');

    const report = await maintain();
    expect(report).toMatchObject({ subscriptionsReconciled: 1, abandoned: 0 });

    expect(await planOf(c)).toBe('basic');
    const ent = await getEntitlements(orgOf(c));
    expect([ent.features.projects!.limit, ent.features.websites!.limit, ent.features.site_audits!.limit, ent.features.content_crawls!.limit, ent.features.gsc_syncs!.limit]).toEqual([3, 3, 20, 20, 60]);
    const sub = await subRow(sid);
    expect(sub).toMatchObject({ status: 'ACTIVE', providerStatus: 'active', currentPeriodStart: start, currentPeriodEnd: addInterval(start, 'MONTH') });
    const pays = await paymentsOf(sid);
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ providerPaymentId: payment.id, amountMinor: 9_900, currency: 'INR', status: 'CAPTURED', mode: 'TEST', organizationId: orgOf(c) });
    expect(pays[0]!.receiptNumber).toMatch(/^RF-/);
    expect(await prisma.billingAuditLog.count({ where: { entityId: sub.id, action: 'subscription.reconciled' } })).toBe(1);

    // Again, and then Razorpay's late webhook for the same charge: still exactly one payment, nothing moves.
    expect((await maintain()).subscriptionsReconciled).toBe(0);
    const late = webhookBody('subscription.charged', { payment, subscription: fake.subscriptions.get(sid)! });
    expect((await hook(late, 'evt_late_charge').expect(200)).body.status).toBe('PROCESSED');
    expect(await paymentsOf(sid)).toHaveLength(1);
    expect((await subRow(sid)).currentPeriodEnd).toEqual(addInterval(start, 'MONTH'));
    expect(fake.cancelled).toHaveLength(0);
  });

  it('checks the provider before marking a checkout abandoned: paid ones activate, unpaid ones are abandoned', async () => {
    const paid = await clientWithProject('paidlate');
    const unpaid = await clientWithProject('neverpaid');
    const { sid: paidSid } = await paidButUnrecorded(paid);
    const { sid: unpaidSid } = await startCheckout(unpaid);
    await prisma.subscription.updateMany({ where: { providerSubscriptionId: { in: [paidSid, unpaidSid] } }, data: { createdAt: ago(30 * HOUR) } });

    const report = await maintain();
    expect(report).toMatchObject({ subscriptionsReconciled: 1, abandoned: 1 });
    expect((await subRow(paidSid)).status).toBe('ACTIVE');
    expect(await subRow(unpaidSid)).toMatchObject({ status: 'EXPIRED', endedReason: 'checkout_abandoned' });
  });

  it('does not activate a subscription only because Razorpay says it is active', async () => {
    const c = await clientWithProject('activeonly');
    const { sid } = await startCheckout(c);
    const s = fake.subscriptions.get(sid)!;
    // Authenticated mandate, status active, but the invoice is not paid.
    fake.subscriptions.set(sid, { ...s, status: 'active', paidCount: 1, currentStart: new Date(), currentEnd: addInterval(new Date(), 'MONTH') });
    fake.invoices.push({ id: 'inv_unpaid000001', subscriptionId: sid, paymentId: null, orderId: null, status: 'issued', amountMinor: 9_900, amountPaidMinor: 0, currency: 'INR', billingStart: new Date(), billingEnd: addInterval(new Date(), 'MONTH'), paidAt: null });
    await maintain();
    expect(await planOf(c)).toBe('free');
    expect((await subRow(sid)).status).toBe('INCOMPLETE');
    expect(await prisma.payment.count()).toBe(0);
  });

  it('refuses a wrong amount, a wrong currency, an unpaid invoice amount, and a refunded payment', async () => {
    const cases = [
      { name: 'amount', opts: { amountMinor: 1_900 } },
      { name: 'currency', opts: { amountMinor: 9_900, currency: 'USD' } },
      { name: 'partial', opts: { amountMinor: 9_900, invoiceAmountMinor: 19_900 } },
      { name: 'refunded', opts: { amountMinor: 9_900, payment: { amountRefundedMinor: 9_900 } } },
      { name: 'authorized', opts: { amountMinor: 9_900, payment: { status: 'authorized' as const } } },
    ];
    for (const k of cases) {
      const c = await clientWithProject(`bad${k.name}`);
      const { sid } = await startCheckout(c);
      fake.chargeSubscription(sid, { start: ago(5 * MIN), end: addInterval(ago(5 * MIN), 'MONTH'), ...k.opts });
      const plan = await planSubscriptionReconciliation(await subRow(sid), fake);
      expect(plan.eligible, k.name).toBe(true);
      expect(plan.charges, k.name).toHaveLength(0);
      expect(plan.skipped, k.name).toHaveLength(1);
    }
    await maintain();
    expect(await prisma.payment.count()).toBe(0);
    expect(await prisma.subscription.count({ where: { status: 'ACTIVE' } })).toBe(0);
  });
});

describe('checkout verification', () => {
  it('an invalid checkout signature is rejected and recorded; the plan activates only if Razorpay itself shows the captured charge', async () => {
    const c = await clientWithProject('badsig');
    const { sid } = await startCheckout(c);
    const forged = 'a'.repeat(64);

    // Nothing charged at Razorpay: refused, still Free.
    const pay = fake.addPayment({ amountMinor: 9_900 });
    const refused = await c.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: pay.id, razorpay_signature: forged });
    expect(refused.status).toBe(400);
    expect(refused.body.error?.message ?? refused.body.message).toMatch(/could not verify/);
    expect(await planOf(c)).toBe('free');

    // Razorpay did collect the charge (the browser's signature is still wrong): Razorpay's own records decide.
    const { payment } = fake.chargeSubscription(sid, { amountMinor: 9_900, start: ago(MIN), end: addInterval(ago(MIN), 'MONTH') });
    const ok = await c.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: payment.id, razorpay_signature: forged }).expect(200);
    expect(ok.body.status).toBe('active');
    expect(await planOf(c)).toBe('basic');
    expect(await paymentsOf(sid)).toHaveLength(1);

    const audits = await prisma.billingAuditLog.findMany({ where: { action: 'payment.signature_invalid' }, orderBy: { createdAt: 'asc' } });
    expect(audits).toHaveLength(2);
    expect(audits[0]!.after).toMatchObject({ reason: 'signature_mismatch', paymentOnThisSubscription: false, reconciled: 'unpaid' });
    expect(audits[1]!.after).toMatchObject({ reason: 'signature_mismatch', paymentOnThisSubscription: true, signedAsInvoiceOrder: false, reconciled: 'active' });
    expect(JSON.stringify(audits)).not.toContain(forged);

    // A valid signature for the same charge afterwards: idempotent.
    await c.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: payment.id, razorpay_signature: subscriptionSignature(sid, payment.id) }).expect(200);
    expect(await paymentsOf(sid)).toHaveLength(1);
  });

  it('another organization cannot verify, reconcile, or learn about a subscription', async () => {
    const owner = await clientWithProject('owner');
    const intruder = await clientWithProject('intruder');
    const { sid } = await startCheckout(owner);
    const { payment } = fake.chargeSubscription(sid, { amountMinor: 9_900, start: ago(MIN), end: addInterval(ago(MIN), 'MONTH') });
    const res = await intruder.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: payment.id, razorpay_signature: subscriptionSignature(sid, payment.id) });
    expect(res.status).toBe(404);
    expect(await planOf(intruder)).toBe('free');
    expect(await planOf(owner)).toBe('free'); // nothing was applied by the intruder's call
    expect(fake.calls).toHaveLength(0);
  });
});

describe('ownership and isolation', () => {
  it('refuses a subscription whose Razorpay notes name another organization, or another price', async () => {
    const a = await clientWithProject('tenanta');
    const b = await clientWithProject('tenantb');
    const { sid } = await paidButUnrecorded(a);
    const s = fake.subscriptions.get(sid)!;
    fake.subscriptions.set(sid, { ...s, notes: { ...s.notes, organization_id: orgOf(b) } });
    const res = await reconcileSubscription(await subRow(sid), fake, { auditRefusal: true });
    expect(res.status).toBe('ineligible');
    expect(res.plan.checks.find((x) => x.name === 'organization')!.ok).toBe(false);
    expect(await prisma.payment.count()).toBe(0);
    expect(await prisma.billingAuditLog.count({ where: { action: 'subscription.reconcile_refused' } })).toBe(1);

    fake.subscriptions.set(sid, { ...s, notes: { ...s.notes, price_id: 'price_agency_year_v1' } });
    expect((await planSubscriptionReconciliation(await subRow(sid), fake)).eligible).toBe(false);
    fake.subscriptions.set(sid, { ...s, planId: PLANS.RAZORPAY_PRO_MONTHLY_PLAN_ID.id });
    expect((await planSubscriptionReconciliation(await subRow(sid), fake)).eligible).toBe(false);
  });

  it('never moves a payment already recorded for another organization', async () => {
    const a = await clientWithProject('ownera');
    const b = await clientWithProject('ownerb');
    const { sid, payment } = await paidButUnrecorded(a);
    await prisma.payment.create({ data: { organizationId: orgOf(b), provider: 'razorpay', mode: 'TEST', providerPaymentId: payment.id, amountMinor: 9_900, currency: 'INR', status: 'CAPTURED' } });
    await maintain();
    expect(await planOf(a)).toBe('free');
    expect((await prisma.payment.findFirstOrThrow({ where: { providerPaymentId: payment.id } })).organizationId).toBe(orgOf(b));
  });

  it('a Test Mode subscription is not reconciled by a server in live mode, and is not abandoned by it either', async () => {
    const c = await clientWithProject('isolation');
    const { sid } = await paidButUnrecorded(c);
    await prisma.subscription.update({ where: { providerSubscriptionId: sid }, data: { createdAt: ago(30 * HOUR) } });
    fake.mode = 'LIVE';
    const report = await maintain();
    expect(report.subscriptionsChecked).toBe(0);
    expect(fake.calls).toHaveLength(0);
    // Abandoned (it is unreachable from live mode) but grants nothing, and Test Mode can still recover it.
    expect((await subRow(sid)).status).toBe('EXPIRED');
    const plan = await planSubscriptionReconciliation(await subRow(sid), fake);
    expect(plan.eligible).toBe(false);
    expect(plan.checks.find((x) => x.name === 'payment mode')!.ok).toBe(false);
  });
});

describe('renewals', () => {
  async function activeSubscription(c: C) {
    const { sid } = await startCheckout(c);
    const start = ago(31 * 24 * HOUR);
    const first = fake.chargeSubscription(sid, { amountMinor: 9_900, start, end: addInterval(start, 'MONTH') });
    await hook(webhookBody('subscription.charged', { payment: first.payment, subscription: fake.subscriptions.get(sid)! }), 'evt_first').expect(200);
    const sub = await subRow(sid);
    expect(sub.status).toBe('ACTIVE');
    return { sid, sub, start };
  }

  it('a renewal charge whose webhook never arrived renews the period instead of starting the grace period', async () => {
    const c = await clientWithProject('renewal');
    const { sid, sub } = await activeSubscription(c);
    expect(sub.currentPeriodEnd!.getTime()).toBeLessThan(Date.now());
    const second = fake.chargeSubscription(sid, { amountMinor: 9_900, start: sub.currentPeriodEnd!, end: addInterval(sub.currentPeriodEnd!, 'MONTH') });

    const report = await maintain();
    expect(report).toMatchObject({ subscriptionsReconciled: 1, pastDue: 0 });
    const after = await subRow(sid);
    expect(after).toMatchObject({ status: 'ACTIVE', currentPeriodStart: sub.currentPeriodEnd, currentPeriodEnd: addInterval(sub.currentPeriodEnd!, 'MONTH'), graceUntil: null });
    expect((await paymentsOf(sid)).map((p) => p.providerPaymentId)).toEqual([expect.any(String), second.payment.id]);
  });

  it('no renewal charge at Razorpay: past due with grace, as before', async () => {
    const c = await clientWithProject('norenewal');
    const { sid } = await activeSubscription(c);
    const report = await maintain();
    expect(report).toMatchObject({ subscriptionsReconciled: 0, pastDue: 1 });
    expect((await subRow(sid)).status).toBe('PAST_DUE');
  });

  it('an older missed cycle recorded after a newer one never moves the period back', async () => {
    const c = await clientWithProject('outoforder');
    const { sid } = await startCheckout(c);
    const s1 = ago(40 * 24 * HOUR);
    const e1 = addInterval(s1, 'MONTH');
    fake.chargeSubscription(sid, { amountMinor: 9_900, start: s1, end: e1 }); // its webhook was lost
    const second = fake.chargeSubscription(sid, { amountMinor: 9_900, start: e1, end: addInterval(e1, 'MONTH') });
    await hook(webhookBody('subscription.charged', { payment: second.payment, subscription: fake.subscriptions.get(sid)! }), 'evt_second').expect(200);
    const before = await subRow(sid);

    // Access is current, so the periodic job leaves it alone; the targeted command records the missing cycle.
    await reconcileSubscription(before, fake);
    const after = await subRow(sid);
    expect(after.currentPeriodEnd).toEqual(before.currentPeriodEnd);
    expect(after.currentPeriodStart).toEqual(before.currentPeriodStart);
    expect(await paymentsOf(sid)).toHaveLength(2);
  });
});

describe('robustness', () => {
  it('concurrent reconciliation, verification and webhook delivery record the charge once', async () => {
    const c = await clientWithProject('race');
    const { sid, payment } = await paidButUnrecorded(c);
    const sub = await subRow(sid);
    const raw = webhookBody('subscription.charged', { payment, subscription: fake.subscriptions.get(sid)! });
    await Promise.all([
      reconcileSubscription(sub, fake),
      reconcileSubscription(sub, fake),
      maintain(),
      hook(raw, 'evt_race'),
      c.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: payment.id, razorpay_signature: subscriptionSignature(sid, payment.id) }),
    ]);
    expect(await paymentsOf(sid)).toHaveLength(1);
    expect(await prisma.billingAuditLog.count({ where: { entityId: sub.id, action: 'subscription.started' } })).toBe(1);
    expect(await planOf(c)).toBe('basic');
  });

  it('a provider error leaves the checkout for the next run instead of abandoning it; a rate limit stops the batch', async () => {
    const a = await clientWithProject('flaky1');
    const b = await clientWithProject('flaky2');
    const { sid: s1 } = await paidButUnrecorded(a);
    const { sid: s2 } = await paidButUnrecorded(b);
    await prisma.subscription.updateMany({ where: { providerSubscriptionId: { in: [s1, s2] } }, data: { createdAt: ago(30 * HOUR) } });
    fake.failNext = new ProviderError('Too many requests', 429);

    const first = await maintain();
    expect(first).toMatchObject({ subscriptionsChecked: 1, subscriptionReconcileFailures: 1, subscriptionsReconciled: 0, abandoned: 0 });
    expect((await subRow(s1)).status).toBe('INCOMPLETE');
    expect((await subRow(s2)).status).toBe('INCOMPLETE');

    const second = await maintain();
    expect(second).toMatchObject({ subscriptionsReconciled: 2, abandoned: 0 });
  });

  it('a checkout cancelled at Razorpay before any payment is closed by its webhook (no constraint error, no access)', async () => {
    const c = await clientWithProject('cancelfirst');
    const { sid } = await startCheckout(c);
    const raw = webhookBody('subscription.cancelled', { subscription: { ...fake.subscriptions.get(sid)!, status: 'cancelled' } });
    expect((await hook(raw, 'evt_cancel_unpaid').expect(200)).body.status).toBe('PROCESSED');
    expect(await subRow(sid)).toMatchObject({ status: 'EXPIRED', endedReason: 'cancelled_before_payment' });
    expect(await planOf(c)).toBe('free');
  });

  it('webhooks still require a valid signature over the raw body', async () => {
    const c = await clientWithProject('sigcheck');
    const { sid, payment } = await paidButUnrecorded(c);
    const raw = webhookBody('subscription.charged', { payment, subscription: fake.subscriptions.get(sid)! });
    await request(app).post('/api/billing/webhooks/razorpay').set('content-type', 'application/json').set('x-razorpay-signature', flipFirst(webhookSignature(raw))).send(raw).expect(400);
    await request(app).post('/api/billing/webhooks/razorpay').set('content-type', 'application/json').set('x-razorpay-signature', webhookSignature(raw)).send(JSON.stringify(JSON.parse(raw), null, 2)).expect(400);
    expect(await prisma.webhookEvent.count()).toBe(0);
    expect(await planOf(c)).toBe('free');
  });

  it('payment signatures never reach the logs', async () => {
    const lines: string[] = [];
    const logged = createApp({ logger: createLogger({ write: (msg: string) => void lines.push(msg) }), httpLogging: true });
    const raw = JSON.stringify({ event: 'payment.captured', payload: {} });
    const sig = webhookSignature(raw);
    await request(logged).post('/api/billing/webhooks/razorpay').set('content-type', 'application/json').set('x-razorpay-signature', sig).set('x-razorpay-event-id', 'evt_log').send(raw);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain(sig);
    const logger = createLogger({ write: (msg: string) => void lines.push(msg) });
    logger.warn({ body: { razorpay_signature: 'deadbeef'.repeat(8), signature: 'cafebabe'.repeat(8) } }, 'x');
    expect(lines.join('\n')).not.toMatch(/deadbeef|cafebabe/);
  });
});
