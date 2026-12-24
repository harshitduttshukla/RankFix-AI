/**
 * Razorpay Test Mode setup: dashboard plans configured in env, the webhook URL configured in the dashboard, test/live
 * isolation, and attempts to unlock paid features without paying. Razorpay itself is replaced by FakeRazorpay, which
 * uses the real signature and parsing code.
 */
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/config/database.js';
import { env } from '../src/config/env.js';
import { closeRedis } from '../src/config/redis.js';
import { closeCrawlQueue } from '../src/queues/crawl.queue.js';
import { closeSiteAuditQueue } from '../src/queues/site-audit.queue.js';
import { getEntitlements } from '../src/services/billing/entitlements.js';
import { addInterval } from '../src/services/billing/periods.js';
import { linkConfiguredPlans } from '../src/services/billing/plan-links.js';
import { setPaymentProviderForTests } from '../src/services/billing/provider/index.js';
import { FakeRazorpay, orderSignature, subscriptionSignature, TEST_KEY_ID, TEST_KEY_SECRET, TEST_WEBHOOK_SECRET, webhookBody, webhookSignature } from './fake-razorpay.js';
import { app, clientWithProject, resetDb } from './helpers.js';

type C = Awaited<ReturnType<typeof clientWithProject>>;
let fake: FakeRazorpay;

const WEBHOOK_URL = '/api/billing/webhooks/razorpay'; // as configured in the Razorpay Dashboard
const PLAN_ENV = {
  RAZORPAY_BASIC_MONTHLY_PLAN_ID: { id: 'plan_BasicMonthly01', amountMinor: 9_900, period: 'monthly' },
  RAZORPAY_BASIC_YEARLY_PLAN_ID: { id: 'plan_BasicYearly001', amountMinor: 99_900, period: 'yearly' },
  RAZORPAY_PRO_MONTHLY_PLAN_ID: { id: 'plan_ProMonthly0001', amountMinor: 99_900, period: 'monthly' },
  RAZORPAY_PRO_YEARLY_PLAN_ID: { id: 'plan_ProYearly00001', amountMinor: 999_900, period: 'yearly' },
  RAZORPAY_AGENCY_MONTHLY_PLAN_ID: { id: 'plan_AgencyMonthly1', amountMinor: 249_900, period: 'monthly' },
  RAZORPAY_AGENCY_YEARLY_PLAN_ID: { id: 'plan_AgencyYearly01', amountMinor: 2_499_900, period: 'yearly' },
} as const;

function configure(overrides: Partial<typeof env> = {}) {
  Object.assign(env, {
    BILLING_ENABLED: true,
    PAYMENT_MODE: 'test',
    RAZORPAY_KEY_ID: TEST_KEY_ID,
    RAZORPAY_KEY_SECRET: TEST_KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    RAZORPAY_SUBSCRIPTIONS_ENABLED: true,
    AI_FEATURES_ENABLED: false,
    BILLING_GRACE_DAYS: 3,
    BILLING_REFUND_REVOKES_ACCESS: true,
    ...Object.fromEntries(Object.entries(PLAN_ENV).map(([k, v]) => [k, v.id])),
    ...overrides,
  });
}

/** The six plans as they exist in the Razorpay Dashboard, plus a mistaken one that must never be used. */
function seedDashboardPlans() {
  for (const v of Object.values(PLAN_ENV)) fake.plans.push({ id: v.id, name: 'RankFix', period: v.period, interval: 1, amountMinor: v.amountMinor, currency: 'INR', notes: {} });
  fake.plans.push({ id: 'plan_WrongAgencyYr1', name: 'RankFix Agency Yearly', period: 'monthly', interval: 1, amountMinor: 2_499_900, currency: 'INR', notes: {} });
}

beforeEach(async () => {
  await resetDb();
  configure();
  fake = new FakeRazorpay();
  seedDashboardPlans();
  setPaymentProviderForTests(fake);
});

afterEach(() => setPaymentProviderForTests(null));

afterAll(async () => {
  Object.assign(env, { BILLING_ENABLED: false, RAZORPAY_SUBSCRIPTIONS_ENABLED: false, PAYMENT_MODE: 'test' });
  for (const k of Object.keys(PLAN_ENV)) Object.assign(env, { [k]: undefined });
  await closeCrawlQueue();
  await closeSiteAuditQueue();
  await closeRedis();
  await prisma.$disconnect();
});

const orgOf = (c: C) => c.project.organizationId;
const planOf = async (c: C) => (await getEntitlements(orgOf(c))).plan.id;
const hook = (raw: string, eventId: string, signature = webhookSignature(raw)) =>
  request(app).post(WEBHOOK_URL).set('content-type', 'application/json').set('x-razorpay-signature', signature).set('x-razorpay-event-id', eventId).send(raw);

/** Subscribe through the API and simulate Razorpay Checkout completing (first charge captured). */
async function subscribe(c: C, planId: string, interval: 'MONTH' | 'YEAR' = 'MONTH') {
  const checkout = (await c.post('/api/billing/create-subscription', { planId, interval }).expect(201)).body;
  const sid = checkout.subscriptionId as string;
  const start = new Date();
  fake.subscriptions.set(sid, { ...fake.subscriptions.get(sid)!, status: 'active', currentStart: start, currentEnd: addInterval(start, interval) });
  const payment = fake.addPayment({ amountMinor: checkout.amountMinor, invoiceId: `inv_${sid.slice(-8)}` });
  const res = await c.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: payment.id, razorpay_signature: subscriptionSignature(sid, payment.id) });
  return { checkout, sid, payment, res };
}

describe('Razorpay plans configured in the dashboard', () => {
  it('checks all six configured plans against the prices and links them, without creating any plan', async () => {
    const dry = await linkConfiguredPlans(fake, { apply: false });
    expect(dry.map((r) => r.status)).toEqual(Array(6).fill('would_link'));
    expect(await prisma.planPriceProviderRef.count()).toBe(0);

    const applied = await linkConfiguredPlans(fake, { apply: true });
    expect(applied.map((r) => r.status)).toEqual(Array(6).fill('linked'));
    const refs = await prisma.planPriceProviderRef.findMany({ include: { price: true } });
    expect(refs).toHaveLength(6);
    for (const r of refs) expect(r.mode).toBe('TEST');
    expect(refs.find((r) => r.price.planId === 'basic' && r.price.interval === 'MONTH')!.providerPlanId).toBe(PLAN_ENV.RAZORPAY_BASIC_MONTHLY_PLAN_ID.id);
    expect(fake.plans).toHaveLength(7); // nothing created
    expect(refs.some((r) => r.providerPlanId === 'plan_WrongAgencyYr1')).toBe(false);

    const again = await linkConfiguredPlans(fake, { apply: true });
    expect(again.map((r) => r.status)).toEqual(Array(6).fill('already_linked'));
    expect(await prisma.billingAuditLog.count({ where: { action: 'provider_plan.linked' } })).toBe(6);
  });

  it('refuses a plan whose amount or period does not match, or that does not exist', async () => {
    configure({ RAZORPAY_AGENCY_YEARLY_PLAN_ID: 'plan_WrongAgencyYr1', RAZORPAY_PRO_MONTHLY_PLAN_ID: 'plan_DoesNotExist01' });
    fake.plans.find((p) => p.id === PLAN_ENV.RAZORPAY_BASIC_MONTHLY_PLAN_ID.id)!.amountMinor = 19_900;
    const results = await linkConfiguredPlans(fake, { apply: true });
    const by = (planId: string, interval: string) => results.find((r) => r.planId === planId && r.interval === interval)!;
    expect(by('agency', 'YEAR')).toMatchObject({ status: 'mismatch' });
    expect(by('agency', 'YEAR').issues.join()).toMatch(/period is monthly, expected yearly/);
    expect(by('basic', 'MONTH').issues.join()).toMatch(/amount is 19900 paise, expected 9900/);
    expect(by('pro', 'MONTH')).toMatchObject({ status: 'not_found' });
    expect(await prisma.planPriceProviderRef.count()).toBe(3); // only the three that match
  });

  it('subscription checkout uses the configured plan for the chosen price, and the first charge activates it', async () => {
    await linkConfiguredPlans(fake, { apply: true });
    const c = await clientWithProject('sub99');
    const { checkout, sid, res } = await subscribe(c, 'basic', 'MONTH');
    expect(checkout).toMatchObject({ kind: 'subscription', keyId: TEST_KEY_ID, amountMinor: 9_900, currency: 'INR', autoRenew: true });
    expect(fake.subscriptions.get(sid)!.planId).toBe(PLAN_ENV.RAZORPAY_BASIC_MONTHLY_PLAN_ID.id);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('active');
    expect(await planOf(c)).toBe('basic');
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { providerSubscriptionId: sid } });
    expect(sub).toMatchObject({ status: 'ACTIVE', renewalMode: 'AUTO', mode: 'TEST', amountMinor: 9_900, currency: 'INR' });
  });
});

describe('webhooks at the dashboard URL', () => {
  it('processes a signed event at /api/billing/webhooks/razorpay and rejects bad or missing signatures', async () => {
    const c = await clientWithProject('hookpath');
    const order = (await c.post('/api/billing/create-order', { planId: 'basic', interval: 'MONTH' }).expect(201)).body;
    const payment = fake.addPayment({ orderId: order.orderId, amountMinor: 9_900 });
    const raw = webhookBody('payment.captured', { payment });

    await hook(raw, 'evt_path_bad', 'a'.repeat(64)).expect(400);
    await request(app).post(WEBHOOK_URL).set('content-type', 'application/json').send(raw).expect(400);
    // Re-serialising the body (as a JSON-parsing proxy would) breaks the signature: only the raw bytes are trusted.
    await hook(JSON.stringify(JSON.parse(raw), null, 1), 'evt_path_reformat', webhookSignature(raw)).expect(400);
    expect(await planOf(c)).toBe('free');
    expect(await prisma.webhookEvent.count()).toBe(0);

    const ok = await hook(raw, 'evt_path_ok').expect(200);
    expect(ok.body).toMatchObject({ ok: true, duplicate: false });
    expect(await planOf(c)).toBe('basic');
    const dup = await hook(raw, 'evt_path_ok').expect(200);
    expect(dup.body.duplicate).toBe(true);
    expect(await prisma.payment.count()).toBe(1);
  });

  it('handles each configured event type once, in any order, without granting anything it should not', async () => {
    await linkConfiguredPlans(fake, { apply: true });
    const c = await clientWithProject('allevents');
    const { sid, payment } = await subscribe(c, 'pro', 'MONTH');
    const sub = fake.subscriptions.get(sid)!;
    const t = (s: number) => new Date(Date.now() + s * 1000);
    const events: [string, Parameters<typeof webhookBody>[1]][] = [
      ['subscription.authenticated', { createdAt: t(-60), subscription: { ...sub, status: 'authenticated' } }],
      ['subscription.activated', { createdAt: t(-50), subscription: sub }],
      ['subscription.charged', { createdAt: t(-40), subscription: sub, payment }],
      ['payment.authorized', { createdAt: t(-45), payment: { ...payment, status: 'authorized', orderId: 'order_SubInvoice001' } }],
      ['payment.captured', { createdAt: t(-44), payment: { ...payment, orderId: 'order_SubInvoice001' } }],
      ['subscription.updated', { createdAt: t(-30), subscription: sub }],
      ['subscription.paused', { createdAt: t(-20), subscription: { ...sub, status: 'paused' } }],
      ['subscription.resumed', { createdAt: t(-10), subscription: sub }],
      ['payment.failed', { createdAt: t(-5), payment: { ...fake.addPayment({ amountMinor: 99_900, status: 'failed', orderId: 'order_SubInvoice002' }) } }],
      ['refund.created', { createdAt: t(1), refund: { id: 'rfnd_AllEvents0001', paymentId: payment.id, amountMinor: 1_000, status: 'pending' } }],
      ['refund.failed', { createdAt: t(2), refund: { id: 'rfnd_AllEvents0002', paymentId: payment.id, amountMinor: 1_000, status: 'failed' } }],
      ['refund.processed', { createdAt: t(3), refund: { id: 'rfnd_AllEvents0001', paymentId: payment.id, amountMinor: 1_000, status: 'processed' } }],
    ];
    // Delivered newest first: out of order.
    for (const [i, [type, body]] of [...events].reverse().entries()) {
      const res = await hook(webhookBody(type, body), `evt_all_${i}`);
      expect(res.status, type).toBe(200);
    }
    expect(await planOf(c)).toBe('pro');
    const row = await prisma.subscription.findUniqueOrThrow({ where: { providerSubscriptionId: sid } });
    expect(row.status).toBe('ACTIVE');
    expect(await prisma.payment.count({ where: { subscriptionId: row.id } })).toBe(1); // the charge counted once
    expect(await prisma.payment.findFirstOrThrow({ where: { providerPaymentId: payment.id } })).toMatchObject({ status: 'PARTIALLY_REFUNDED', amountRefundedMinor: 1_000 });

    // Every event redelivered: all acknowledged as duplicates, nothing changes.
    for (const [i] of [...events].reverse().entries()) {
      const raw = webhookBody(events[events.length - 1 - i]![0], events[events.length - 1 - i]![1]);
      expect((await hook(raw, `evt_all_${i}`).expect(200)).body.duplicate).toBe(true);
    }
    expect(await prisma.payment.count({ where: { subscriptionId: row.id } })).toBe(1);

    // Then a halt (renewal failed) moves it to grace, and cancellation ends renewal at the period end.
    await hook(webhookBody('subscription.halted', { createdAt: t(10), subscription: { ...sub, status: 'halted' } }), 'evt_all_halted').expect(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('PAST_DUE');
    expect(await planOf(c)).toBe('pro'); // grace
    await hook(webhookBody('subscription.cancelled', { createdAt: t(20), subscription: { ...sub, status: 'cancelled' } }), 'evt_all_cancelled').expect(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: row.id } })).cancelAtPeriodEnd).toBe(true);
  });

  it('acknowledges an event it refuses to apply (amount mismatch) so Razorpay stops retrying, and grants nothing', async () => {
    const c = await clientWithProject('ack');
    const order = (await c.post('/api/billing/create-order', { planId: 'agency', interval: 'MONTH' }).expect(201)).body;
    const payment = fake.addPayment({ orderId: order.orderId, amountMinor: 100 });
    const res = await hook(webhookBody('payment.captured', { payment }), 'evt_ack').expect(200);
    expect(res.body.status).toBe('FAILED');
    expect(await planOf(c)).toBe('free');
    expect(await prisma.webhookEvent.findFirstOrThrow({ where: { eventId: 'evt_ack' } })).toMatchObject({ status: 'FAILED' });
  });
});

describe('test and live payments are kept apart', () => {
  it('a Test Mode subscription grants nothing once the server runs in live mode, and comes back in test mode', async () => {
    const c = await clientWithProject('modes');
    const order = (await c.post('/api/billing/create-order', { planId: 'pro', interval: 'MONTH' }).expect(201)).body;
    const payment = fake.addPayment({ orderId: order.orderId, amountMinor: 99_900 });
    await c.post('/api/billing/verify-payment', { razorpay_order_id: order.orderId, razorpay_payment_id: payment.id, razorpay_signature: orderSignature(order.orderId, payment.id) }).expect(200);
    expect(await planOf(c)).toBe('pro');

    configure({ PAYMENT_MODE: 'live', RAZORPAY_KEY_ID: 'rzp_live_fakekey123' });
    fake.mode = 'LIVE';
    expect(await planOf(c)).toBe('free');
    const view = (await c.get('/api/billing/subscription').expect(200)).body;
    expect(view.plan.id).toBe('free');
    // A test-mode order can't be verified on the live server either.
    await c.post('/api/billing/verify-payment', { razorpay_order_id: order.orderId, razorpay_payment_id: payment.id, razorpay_signature: orderSignature(order.orderId, payment.id) }).expect(400);

    configure();
    fake.mode = 'TEST';
    expect(await planOf(c)).toBe('pro');
  });
});

describe('paid features cannot be unlocked without a verified payment', () => {
  it('a forged checkout response, a forged webhook, or a client-chosen plan grants nothing', async () => {
    await linkConfiguredPlans(fake, { apply: true });
    const c = await clientWithProject('forger');
    const checkout = (await c.post('/api/billing/create-subscription', { planId: 'agency', interval: 'YEAR' }).expect(201)).body;
    const sid = checkout.subscriptionId as string;

    // 1. Made-up payment id with a signature computed without the secret.
    await c.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: 'pay_Forged00000001', razorpay_signature: 'b'.repeat(64) }).expect(400);
    // 2. Correct-looking signature for a payment that Razorpay never captured.
    const authorized = fake.addPayment({ amountMinor: 2_499_900, status: 'authorized' });
    const pending = await c.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: authorized.id, razorpay_signature: subscriptionSignature(sid, authorized.id) }).expect(200);
    expect(pending.body.status).toBe('pending');
    // 3. A cheap captured payment presented for the Agency subscription.
    const cheap = fake.addPayment({ amountMinor: 9_900 });
    expect((await c.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: cheap.id, razorpay_signature: subscriptionSignature(sid, cheap.id) }).expect(200)).body.status).toBe('pending');
    // 4. A webhook signed with the wrong secret.
    const raw = webhookBody('subscription.charged', { subscription: { ...fake.subscriptions.get(sid)!, status: 'active', currentStart: new Date(), currentEnd: addInterval(new Date(), 'YEAR') }, payment: fake.addPayment({ amountMinor: 2_499_900 }) });
    await hook(raw, 'evt_forged', webhookSignature(raw + ' ')).expect(400);
    // 5. Client-supplied amount, currency, plan state or entitlement fields are rejected by the schema.
    await c.post('/api/billing/create-order', { planId: 'agency', interval: 'MONTH', amountMinor: 100 }).expect(400);
    await c.post('/api/billing/create-order', { planId: 'agency', interval: 'MONTH', currency: 'USD' }).expect(400);
    await c.post('/api/billing/create-subscription', { planId: 'agency', interval: 'MONTH', status: 'ACTIVE' }).expect(400);
    // 6. "Changing plan" upwards without paying is refused (upgrades go through checkout).
    await c.post('/api/billing/change-plan', { planId: 'agency' }).expect(409);

    expect(await planOf(c)).toBe('free');
    expect(await prisma.subscription.count({ where: { organizationId: orgOf(c), status: { in: ['ACTIVE', 'PAST_DUE'] } } })).toBe(0);
  });

  it('a Free organization is held to Free limits on the backend whatever the client sends', async () => {
    const c = await clientWithProject('freelimits');
    await c.post(`/api/projects/${c.project.id}/websites`, { baseUrl: 'https://one.example.com' }).expect(201);
    const second = await c.post(`/api/projects/${c.project.id}/websites`, { baseUrl: 'https://two.example.com', plan: 'agency' });
    expect([400, 402]).toContain(second.status);
    await c.post('/api/projects', { name: 'second project' }).expect(402);
    expect((await c.post('/api/projects', { name: 'x' })).body.error.code).toBe('PLAN_LIMIT_REACHED');
    expect(await prisma.website.count({ where: { organizationId: orgOf(c) } })).toBe(1);
  });

  it('cancelling a subscription stops renewal at Razorpay and keeps access only until the paid period ends', async () => {
    await linkConfiguredPlans(fake, { apply: true });
    const c = await clientWithProject('cancelsub');
    const { sid } = await subscribe(c, 'basic', 'MONTH');
    await c.post('/api/billing/cancel-subscription', {}).expect(200);
    expect(fake.cancelled).toEqual([{ id: sid, atCycleEnd: true }]);
    expect(await planOf(c)).toBe('basic');
    await prisma.subscription.updateMany({ where: { providerSubscriptionId: sid }, data: { currentPeriodStart: new Date(Date.now() - 31 * 86_400_000), currentPeriodEnd: new Date(Date.now() - 1000) } });
    expect(await planOf(c)).toBe('free');
  });
});
