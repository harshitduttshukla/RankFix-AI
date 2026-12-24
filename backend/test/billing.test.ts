import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/config/database.js';
import { env } from '../src/config/env.js';
import { closeRedis } from '../src/config/redis.js';
import { closeCrawlQueue } from '../src/queues/crawl.queue.js';
import { closeSiteAuditQueue } from '../src/queues/site-audit.queue.js';
import { publicCatalog } from '../src/services/billing/catalog.js';
import { assertAiAllowed, getEntitlements } from '../src/services/billing/entitlements.js';
import { runBillingMaintenance } from '../src/services/billing/maintenance.js';
import { addInterval } from '../src/services/billing/periods.js';
import { setPaymentProviderForTests } from '../src/services/billing/provider/index.js';
import { consumeUsage, releaseUsage } from '../src/services/billing/usage.js';
import { FakeRazorpay, orderSignature, subscriptionSignature, TEST_KEY_ID, TEST_KEY_SECRET, TEST_WEBHOOK_SECRET, webhookBody, webhookSignature } from './fake-razorpay.js';
import { app, clientWithProject, grantPlan, registeredClient, resetDb } from './helpers.js';

type C = Awaited<ReturnType<typeof clientWithProject>>;
let fake: FakeRazorpay;

const DAY = 86_400_000;
const near = (a: Date | string | null | undefined, b: Date, ms = 60_000) => Math.abs(new Date(a!).getTime() - b.getTime()) < ms;

function configureBilling(overrides: Partial<typeof env> = {}) {
  Object.assign(env, {
    BILLING_ENABLED: true,
    PAYMENT_MODE: 'test',
    RAZORPAY_KEY_ID: TEST_KEY_ID,
    RAZORPAY_KEY_SECRET: TEST_KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    RAZORPAY_SUBSCRIPTIONS_ENABLED: false,
    AI_FEATURES_ENABLED: false,
    BILLING_GRACE_DAYS: 3,
    BILLING_REFUND_REVOKES_ACCESS: true,
    ...overrides,
  });
}

beforeEach(async () => {
  await resetDb();
  configureBilling();
  fake = new FakeRazorpay();
  setPaymentProviderForTests(fake);
});

afterEach(() => setPaymentProviderForTests(null));

afterAll(async () => {
  Object.assign(env, { BILLING_ENABLED: false, AI_FEATURES_ENABLED: false });
  await closeCrawlQueue();
  await closeSiteAuditQueue();
  await closeRedis();
  await prisma.$disconnect();
});

async function buy(c: C, planId: string, interval: 'MONTH' | 'YEAR' = 'MONTH', paymentOver: Record<string, unknown> = {}) {
  const order = (await c.post('/api/billing/create-order', { planId, interval }).expect(201)).body;
  const payment = fake.addPayment({ orderId: order.orderId, amountMinor: order.amountMinor, ...paymentOver });
  const res = await c.post('/api/billing/verify-payment', { razorpay_order_id: order.orderId, razorpay_payment_id: payment.id, razorpay_signature: orderSignature(order.orderId, payment.id) });
  return { order, payment, res };
}

const orgOf = (c: C) => c.project.organizationId;
const planOf = async (c: C) => (await getEntitlements(orgOf(c))).plan.id;

function postWebhook(raw: string, eventId: string, signature = webhookSignature(raw)) {
  return request(app).post('/api/billing/webhook').set('content-type', 'application/json').set('x-razorpay-signature', signature).set('x-razorpay-event-id', eventId).send(raw);
}

describe('plans and pricing', () => {
  it('publishes exactly the four approved plans with INR prices in paise, and no AI feature', async () => {
    const res = await request(app).get('/api/billing/plans').expect(200);
    expect(res.body.currency).toBe('INR');
    expect(res.body.plans.map((p: { id: string }) => p.id)).toEqual(['free', 'basic', 'pro', 'agency']);
    const price = (id: string, i: 'MONTH' | 'YEAR') => res.body.plans.find((p: { id: string }) => p.id === id).prices[i];
    expect(price('free', 'MONTH')).toBeNull();
    expect([price('basic', 'MONTH').amountMinor, price('basic', 'YEAR').amountMinor]).toEqual([9_900, 99_900]);
    expect([price('pro', 'MONTH').amountMinor, price('pro', 'YEAR').amountMinor]).toEqual([99_900, 999_900]);
    expect([price('agency', 'MONTH').amountMinor, price('agency', 'YEAR').amountMinor]).toEqual([249_900, 2_499_900]);
    for (const p of res.body.plans) for (const i of ['MONTH', 'YEAR']) if (p.prices[i]) expect(p.prices[i].currency).toBe('INR');
    const keys = res.body.features.map((f: { key: string }) => f.key);
    expect(keys).not.toContain('ai_requests');
    expect(JSON.stringify(res.body)).not.toMatch(/\bAI\b/);
    expect(res.body.checkout).toMatchObject({ enabled: true, autoRenewEnabled: false, mode: 'TEST' });
  });

  it('keeps unfinished AI off the pricing page even if marked public, and lists it only when finished and switched on', async () => {
    await prisma.feature.update({ where: { key: 'ai_requests' }, data: { isPublic: true, isEnabled: true } });
    expect((await publicCatalog()).features.map((f) => f.key)).not.toContain('ai_requests'); // not production-ready
    await prisma.feature.update({ where: { key: 'ai_requests' }, data: { isProductionReady: true } });
    expect((await publicCatalog()).features.map((f) => f.key)).not.toContain('ai_requests'); // global switch off
    env.AI_FEATURES_ENABLED = true;
    const cat = await publicCatalog();
    expect(cat.features.map((f) => f.key)).toContain('ai_requests');
    expect(cat.plans.find((p) => p.id === 'free')!.features.ai_requests).toEqual({ included: false, limit: null });
  });

  it('caps a plan value at the server ceiling so the page never promises more than the server allows', async () => {
    const saved = env.AUDIT_MAX_PAGES;
    env.AUDIT_MAX_PAGES = 1000;
    const agency = (await publicCatalog()).plans.find((p) => p.id === 'agency')!;
    expect(agency.features.audit_max_pages.limit).toBe(1000);
    env.AUDIT_MAX_PAGES = saved;
  });
});

describe('free plan and entitlements', () => {
  it('a new (or migrated) organization with no subscription is on Free with every non-AI tool', async () => {
    const c = await clientWithProject('free');
    const sub = (await c.get('/api/billing/subscription').expect(200)).body;
    expect(sub.plan).toMatchObject({ id: 'free', isFree: true });
    expect(sub.subscription).toBeNull();
    expect(sub.aiAvailable).toBe(false);
    expect(sub.features.map((f: { key: string }) => f.key)).not.toContain('ai_requests');
    const ent = await getEntitlements(orgOf(c));
    for (const k of ['projects', 'websites', 'site_audits', 'content_crawls', 'gsc_syncs', 'opportunity_scans', 'exports', 'free_page_check']) expect(ent.features[k]!.usable).toBe(true);
  });

  it('paid plans raise the limits: Basic 3, Pro 10, Agency 30 websites', async () => {
    const limits: Record<string, number> = {};
    for (const plan of ['basic', 'pro', 'agency']) {
      const c = await clientWithProject(plan);
      await grantPlan(orgOf(c), plan);
      limits[plan] = (await getEntitlements(orgOf(c))).features.websites!.limit!;
    }
    expect(limits).toEqual({ basic: 3, pro: 10, agency: 30 });
  });

  it('enforces the website limit, also under concurrent requests', async () => {
    const c = await clientWithProject('limit');
    const results = await Promise.all(['a', 'b', 'c'].map((h) => c.post(`/api/projects/${c.project.id}/websites`, { baseUrl: `https://${h}.example.com` })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 402, 402]);
    expect(results.find((r) => r.status === 402)!.body.error.code).toBe('PLAN_LIMIT_REACHED');
    expect(await prisma.website.count({ where: { organizationId: orgOf(c) } })).toBe(1);
  });

  it('enforces the project limit', async () => {
    const c = await clientWithProject('proj'); // Free allows 1 project
    const res = await c.post('/api/projects', { name: 'second' }).expect(402);
    expect(res.body.error).toMatchObject({ code: 'PLAN_LIMIT_REACHED', details: { feature: 'projects', limit: 1 } });
  });

  it('counts usage atomically: concurrent requests never pass the monthly quota; retries count once; release gives it back', async () => {
    const c = await clientWithProject('usage');
    const ent = await getEntitlements(orgOf(c)); // Free: 4 site audits a month
    const attempts = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => prisma.$transaction((tx) => consumeUsage(tx, ent, 'site_audits', { idempotencyKey: `t:${i}` }))));
    expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(4);
    const counter = await prisma.usageCounter.findFirstOrThrow({ where: { organizationId: orgOf(c), featureKey: 'site_audits' } });
    expect(counter.used).toBe(4);
    const ok = attempts.findIndex((a) => a.status === 'fulfilled');
    await prisma.$transaction((tx) => consumeUsage(tx, ent, 'site_audits', { idempotencyKey: `t:${ok}` })); // retry: no-op
    expect((await prisma.usageCounter.findFirstOrThrow({ where: { id: counter.id } })).used).toBe(4);
    expect(await releaseUsage(`t:${ok}`)).toBe(true);
    expect(await releaseUsage(`t:${ok}`)).toBe(false);
    expect((await prisma.usageCounter.findFirstOrThrow({ where: { id: counter.id } })).used).toBe(3);
  });

  it('resets quotas each calendar month, for yearly plans too (monthly allowance, not the year upfront)', async () => {
    const c = await clientWithProject('reset');
    const ent = await getEntitlements(orgOf(c));
    const lastMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 15));
    for (let i = 0; i < 4; i++) await prisma.$transaction((tx) => consumeUsage(tx, ent, 'site_audits', { idempotencyKey: `old:${i}`, now: lastMonth }));
    await prisma.$transaction((tx) => consumeUsage(tx, ent, 'site_audits', { idempotencyKey: 'new:1' }));
    const usage = (await c.get('/api/billing/usage').expect(200)).body;
    expect(usage.items.find((i: { key: string }) => i.key === 'site_audits')).toMatchObject({ used: 1, limit: 4, remaining: 3 });
  });

  it('caps pages per audit by plan', async () => {
    const c = await clientWithProject('cap');
    const web = (await c.post(`/api/projects/${c.project.id}/websites`, { baseUrl: 'https://cap.example.com' }).expect(201)).body;
    const settings = (await c.get(`/api/websites/${web.id}/audit-settings`).expect(200)).body;
    expect(settings.limits.maxPages).toBe(100);
    const res = await c.put(`/api/websites/${web.id}/audit-settings`, { maxPages: 500 }).expect(402);
    expect(res.body.error.details).toMatchObject({ feature: 'audit_max_pages', limit: 100 });
  });
});

describe('AI policy', () => {
  async function enableAiOnPaidPlans() {
    await prisma.feature.update({ where: { key: 'ai_requests' }, data: { isEnabled: true, isProductionReady: true } });
    for (const planId of ['basic', 'pro', 'agency']) await prisma.planFeature.update({ where: { planId_featureKey: { planId, featureKey: 'ai_requests' } }, data: { enabled: true, limit: 50 } });
  }

  it('Free never gets AI: not with the global switch on, not by admin config (service and database refuse)', async () => {
    const c = await clientWithProject('freeai');
    env.AI_FEATURES_ENABLED = true;
    await enableAiOnPaidPlans();
    await expect(assertAiAllowed(orgOf(c))).rejects.toMatchObject({ code: 'PLAN_FEATURE_UNAVAILABLE' });
    await expect(prisma.planFeature.update({ where: { planId_featureKey: { planId: 'free', featureKey: 'ai_requests' } }, data: { enabled: true, limit: 5 } })).rejects.toThrow(/free plan/i);
    await prisma.user.update({ where: { id: c.user.id }, data: { isPlatformAdmin: true } });
    const res = await c.put('/api/admin/billing/plans/free/features/ai_requests', { enabled: true, limit: 5 }).expect(403);
    expect(res.body.error.message).toMatch(/Free plan/);
  });

  it('unfinished AI is off on every paid plan while AI_FEATURES_ENABLED=false or the feature is not production-ready', async () => {
    const c = await clientWithProject('paidai');
    await grantPlan(orgOf(c), 'agency');
    await enableAiOnPaidPlans();
    await expect(assertAiAllowed(orgOf(c))).rejects.toMatchObject({ code: 'PLAN_FEATURE_UNAVAILABLE' }); // switch off
    env.AI_FEATURES_ENABLED = true;
    await expect(assertAiAllowed(orgOf(c))).resolves.toBeTruthy(); // future: finished, switched on, paid plan grants it
    await prisma.feature.update({ where: { key: 'ai_requests' }, data: { isProductionReady: false } });
    await expect(assertAiAllowed(orgOf(c))).rejects.toMatchObject({ code: 'PLAN_FEATURE_UNAVAILABLE' });
  });

  it('the AI endpoints refuse a Free organization before any provider call', async () => {
    const c = await clientWithProject('aiapi');
    env.AI_FEATURES_ENABLED = true;
    const scope = { organizationId: orgOf(c), projectId: c.project.id };
    const website = await prisma.website.create({ data: { ...scope, baseUrl: 'https://ai.example.com', hostname: 'ai.example.com' } });
    const page = await prisma.contentPage.create({ data: { ...scope, websiteId: website.id, url: 'https://ai.example.com/p', httpStatus: 200, lastCrawledAt: new Date() } });
    const opp = await prisma.optimizationOpportunity.create({
      data: {
        ...scope, websiteId: website.id, pageId: page.id, pageUrl: page.url, type: 'LOW_CTR', score: 50, scoreBreakdown: [], dateRangeStart: new Date(), dateRangeEnd: new Date(),
        clicks: 1, impressions: 1000, ctr: 0.001, position: 8, metrics: {}, evidence: [], topQueries: [],
      },
    });
    const res = await c.post(`/api/projects/${c.project.id}/optimization/opportunities/${opp.id}/analyze`).expect(403);
    expect(res.body.error.code).toBe('PLAN_FEATURE_UNAVAILABLE');
    expect(await prisma.aIAnalysisRun.count()).toBe(0);
  });
});

describe('checkout (one-time payments, manual renewal)', () => {
  it('monthly: the server sets the amount, verifies the signature and the captured payment, then activates Basic for one month', async () => {
    const c = await clientWithProject('monthly');
    const { order, payment, res } = await buy(c, 'basic', 'MONTH');
    expect(order).toMatchObject({ kind: 'order', keyId: TEST_KEY_ID, amountMinor: 9_900, currency: 'INR', purpose: 'NEW', autoRenew: false });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('active');
    const sub = await prisma.subscription.findFirstOrThrow({ where: { organizationId: orgOf(c), status: 'ACTIVE' } });
    expect(sub).toMatchObject({ planId: 'basic', interval: 'MONTH', renewalMode: 'MANUAL', amountMinor: 9_900, currency: 'INR', mode: 'TEST' });
    expect(near(sub.currentPeriodEnd, addInterval(sub.currentPeriodStart!, 'MONTH'))).toBe(true);
    expect(await planOf(c)).toBe('basic');
    const p = await prisma.payment.findFirstOrThrow({ where: { providerPaymentId: payment.id } });
    expect(p).toMatchObject({ status: 'CAPTURED', amountMinor: 9_900 });
    expect(p.receiptNumber).toMatch(/^RF-\d{8}-[0-9A-F]{8}$/);
    const receipt = (await c.get(`/api/billing/payments/${p.id}/receipt`).expect(200)).body;
    expect(receipt).toMatchObject({ isTaxInvoice: false, amountMinor: 9_900, currency: 'INR' });
  });

  it('yearly: Pro for ₹9,999 and one year of access', async () => {
    const c = await clientWithProject('yearly');
    const { order, res } = await buy(c, 'pro', 'YEAR');
    expect(order.amountMinor).toBe(999_900);
    expect(res.body.status).toBe('active');
    const sub = await prisma.subscription.findFirstOrThrow({ where: { organizationId: orgOf(c), status: 'ACTIVE' } });
    expect(near(sub.currentPeriodEnd, addInterval(sub.currentPeriodStart!, 'YEAR'))).toBe(true);
  });

  it('refuses client-supplied amounts or currencies, and reuses the open order on a double click', async () => {
    const c = await clientWithProject('tamper');
    await c.post('/api/billing/create-order', { planId: 'basic', interval: 'MONTH', amountMinor: 100 }).expect(400);
    await c.post('/api/billing/create-order', { planId: 'basic', interval: 'MONTH', currency: 'USD' }).expect(400);
    await c.post('/api/billing/create-order', { planId: 'free', interval: 'MONTH' }).expect(400);
    const a = (await c.post('/api/billing/create-order', { planId: 'basic', interval: 'MONTH' }).expect(201)).body;
    const b = (await c.post('/api/billing/create-order', { planId: 'basic', interval: 'MONTH' }).expect(201)).body;
    expect(b.orderId).toBe(a.orderId);
    expect(fake.orders.size).toBe(1);
  });

  it('rejects an invalid signature, a wrong amount and a wrong currency without granting anything', async () => {
    const c = await clientWithProject('badpay');
    const order = (await c.post('/api/billing/create-order', { planId: 'pro', interval: 'MONTH' }).expect(201)).body;
    const good = fake.addPayment({ orderId: order.orderId, amountMinor: order.amountMinor });
    await c.post('/api/billing/verify-payment', { razorpay_order_id: order.orderId, razorpay_payment_id: good.id, razorpay_signature: 'a'.repeat(64) }).expect(400);
    const cheap = fake.addPayment({ orderId: order.orderId, amountMinor: 100 });
    await c.post('/api/billing/verify-payment', { razorpay_order_id: order.orderId, razorpay_payment_id: cheap.id, razorpay_signature: orderSignature(order.orderId, cheap.id) }).expect(400);
    const usd = fake.addPayment({ orderId: order.orderId, amountMinor: order.amountMinor, currency: 'USD' });
    await c.post('/api/billing/verify-payment', { razorpay_order_id: order.orderId, razorpay_payment_id: usd.id, razorpay_signature: orderSignature(order.orderId, usd.id) }).expect(400);
    expect(await planOf(c)).toBe('free');
    expect(await prisma.subscription.count()).toBe(0);
    expect(await prisma.billingAuditLog.count({ where: { action: { in: ['payment.signature_invalid', 'payment.mismatch'] } } })).toBe(3);
  });

  it('a failed payment is recorded, grants nothing, and the customer can retry', async () => {
    const c = await clientWithProject('failed');
    const { order, res } = await buy(c, 'basic', 'MONTH', { status: 'failed', errorDescription: 'Payment declined by bank' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'failed' });
    expect(await planOf(c)).toBe('free');
    expect(await prisma.payment.count({ where: { status: 'FAILED' } })).toBe(1);
    const retry = fake.addPayment({ orderId: order.orderId, amountMinor: order.amountMinor });
    await c.post('/api/billing/verify-payment', { razorpay_order_id: order.orderId, razorpay_payment_id: retry.id, razorpay_signature: orderSignature(order.orderId, retry.id) }).expect(200);
    expect(await planOf(c)).toBe('basic');
  });

  it('captures an authorized payment before granting access', async () => {
    const c = await clientWithProject('auth');
    await buy(c, 'basic', 'MONTH', { status: 'authorized' });
    expect(fake.captures).toHaveLength(1);
    expect(await planOf(c)).toBe('basic');
  });

  it('verifying twice, and the webhook for the same payment, count it once', async () => {
    const c = await clientWithProject('twice');
    const { order, payment } = await buy(c, 'basic');
    await c.post('/api/billing/verify-payment', { razorpay_order_id: order.orderId, razorpay_payment_id: payment.id, razorpay_signature: orderSignature(order.orderId, payment.id) }).expect(200);
    const raw = webhookBody('payment.captured', { payment: fake.payments.get(payment.id)! });
    await postWebhook(raw, 'evt_dup_1').expect(200);
    expect(await prisma.payment.count()).toBe(1);
    expect(await prisma.subscription.count()).toBe(1);
  });

  it('manual renewal extends from the current end by one period; paying further ahead is refused', async () => {
    const c = await clientWithProject('renew');
    await buy(c, 'basic', 'MONTH');
    const first = await prisma.subscription.findFirstOrThrow({ where: { organizationId: orgOf(c), status: 'ACTIVE' } });
    const order = (await c.post('/api/billing/renew', {}).expect(201)).body;
    expect(order.purpose).toBe('RENEWAL');
    const pay = fake.addPayment({ orderId: order.orderId, amountMinor: order.amountMinor });
    await c.post('/api/billing/verify-payment', { razorpay_order_id: order.orderId, razorpay_payment_id: pay.id, razorpay_signature: orderSignature(order.orderId, pay.id) }).expect(200);
    const renewed = await prisma.subscription.findUniqueOrThrow({ where: { id: first.id } });
    expect(renewed.currentPeriodEnd!.getTime()).toBe(addInterval(first.currentPeriodEnd!, 'MONTH').getTime());
    expect(await prisma.subscription.count()).toBe(1);
    const again = await c.post('/api/billing/renew', {}).expect(409);
    expect(again.body.error.message).toMatch(/already paid through/);
  });

  it('upgrade starts immediately and ends the old plan; a downgrade is scheduled for the period end instead', async () => {
    const c = await clientWithProject('upgrade');
    await buy(c, 'basic');
    const { order } = await buy(c, 'pro');
    expect(order.purpose).toBe('UPGRADE');
    expect(await planOf(c)).toBe('pro');
    expect(await prisma.subscription.findFirst({ where: { planId: 'basic' } })).toMatchObject({ status: 'CANCELLED', endedReason: 'upgraded' });

    const down = await c.post('/api/billing/create-order', { planId: 'basic', interval: 'MONTH' }).expect(409);
    expect(down.body.error.details).toMatchObject({ action: 'schedule_downgrade' });
    const view = (await c.post('/api/billing/change-plan', { planId: 'basic' }).expect(200)).body;
    expect(view.subscription).toMatchObject({ cancelAtPeriodEnd: true, scheduledPlan: { id: 'basic' } });
    expect(await planOf(c)).toBe('pro'); // still paid through the period
    await c.post('/api/billing/resume-subscription', {}).expect(200);
    expect((await c.get('/api/billing/subscription').expect(200)).body.subscription.scheduledPlan).toBeNull();
  });

  it('cancel keeps access until the period ends; expiry then reverts to Free and keeps every website', async () => {
    const c = await clientWithProject('expire');
    await buy(c, 'basic');
    for (const h of ['a', 'b', 'c']) await c.post(`/api/projects/${c.project.id}/websites`, { baseUrl: `https://${h}.expire.com` }).expect(201);
    await c.post('/api/billing/cancel-subscription', {}).expect(200);
    expect(await planOf(c)).toBe('basic');
    const sub = await prisma.subscription.findFirstOrThrow({ where: { organizationId: orgOf(c) } });
    await runBillingMaintenance(new Date(sub.currentPeriodEnd!.getTime() + 1000));
    expect(await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).toMatchObject({ status: 'EXPIRED' });
    expect(await planOf(c)).toBe('free');
    expect(await prisma.website.count({ where: { organizationId: orgOf(c) } })).toBe(3); // nothing deleted
    const listed = (await c.get(`/api/projects/${c.project.id}/websites`).expect(200)).body.items;
    expect(listed).toHaveLength(3);
    await c.post(`/api/projects/${c.project.id}/websites`, { baseUrl: 'https://d.expire.com' }).expect(402); // new ones blocked
  });

  it('lazily stops granting access once the period is over, even before maintenance runs', async () => {
    const c = await clientWithProject('lazy');
    await buy(c, 'basic');
    await prisma.subscription.updateMany({ where: { organizationId: orgOf(c) }, data: { currentPeriodStart: new Date(Date.now() - 40 * DAY), currentPeriodEnd: new Date(Date.now() - DAY) } });
    expect(await planOf(c)).toBe('free');
  });

  it('a full refund ends the access that payment bought', async () => {
    const c = await clientWithProject('refund');
    const { payment } = await buy(c, 'pro');
    const raw = webhookBody('refund.processed', { refund: { id: 'rfnd_00000000000001', paymentId: payment.id, amountMinor: 99_900, status: 'processed' }, payment: { ...payment, status: 'refunded', amountRefundedMinor: 99_900 } });
    await postWebhook(raw, 'evt_refund_1').expect(200);
    expect(await prisma.payment.findFirst({ where: { providerPaymentId: payment.id } })).toMatchObject({ status: 'REFUNDED', amountRefundedMinor: 99_900 });
    expect(await prisma.refund.count()).toBe(1);
    expect(await planOf(c)).toBe('free');
  });

  it('a partial refund is recorded and keeps access', async () => {
    const c = await clientWithProject('partial');
    const { payment } = await buy(c, 'pro');
    await postWebhook(webhookBody('refund.processed', { refund: { id: 'rfnd_00000000000002', paymentId: payment.id, amountMinor: 10_000, status: 'processed' } }), 'evt_refund_2').expect(200);
    expect(await prisma.payment.findFirst({ where: { providerPaymentId: payment.id } })).toMatchObject({ status: 'PARTIALLY_REFUNDED', amountRefundedMinor: 10_000 });
    expect(await planOf(c)).toBe('pro');
  });

  it('reconciles a captured payment that was never confirmed (browser closed, webhook lost)', async () => {
    const c = await clientWithProject('recon');
    const order = (await c.post('/api/billing/create-order', { planId: 'basic', interval: 'YEAR' }).expect(201)).body;
    fake.addPayment({ orderId: order.orderId, amountMinor: order.amountMinor });
    expect(await planOf(c)).toBe('free');
    const report = await runBillingMaintenance(new Date(Date.now() + 15 * 60_000));
    expect(report.reconciled).toBe(1);
    expect(await planOf(c)).toBe('basic');
  });
});

describe('webhooks', () => {
  it('rejects a bad signature and an unsigned body', async () => {
    const raw = webhookBody('payment.captured', { payment: fake.addPayment({ orderId: 'order_x', amountMinor: 9_900 }) });
    await postWebhook(raw, 'evt_bad', 'f'.repeat(64)).expect(400);
    await request(app).post('/api/billing/webhook').set('content-type', 'application/json').send(raw).expect(400);
    expect(await prisma.webhookEvent.count()).toBe(0);
  });

  it('activates from order.paid when the customer closed the browser, and ignores a redelivery', async () => {
    const c = await clientWithProject('hook');
    const order = (await c.post('/api/billing/create-order', { planId: 'agency', interval: 'MONTH' }).expect(201)).body;
    const payment = fake.addPayment({ orderId: order.orderId, amountMinor: 249_900 });
    const raw = webhookBody('order.paid', { payment, order: { id: order.orderId } });
    const first = await postWebhook(raw, 'evt_paid_1').expect(200);
    expect(first.body.duplicate).toBe(false);
    expect(await planOf(c)).toBe('agency');
    const again = await postWebhook(raw, 'evt_paid_1').expect(200);
    expect(again.body.duplicate).toBe(true);
    expect(await prisma.payment.count()).toBe(1);
    const stored = await prisma.webhookEvent.findFirstOrThrow();
    expect(JSON.stringify(stored.payload)).not.toMatch(/buyer@example\.com|9999999999|last4/); // redacted
  });

  it('a webhook whose amount does not match the order grants nothing', async () => {
    const c = await clientWithProject('hookbad');
    const order = (await c.post('/api/billing/create-order', { planId: 'pro', interval: 'MONTH' }).expect(201)).body;
    const payment = fake.addPayment({ orderId: order.orderId, amountMinor: 9_900 });
    const res = await postWebhook(webhookBody('payment.captured', { payment }), 'evt_mismatch').expect(200); // acknowledged, not applied
    expect(res.body).toMatchObject({ ok: true, status: 'FAILED' });
    expect(await planOf(c)).toBe('free');
    expect((await prisma.webhookEvent.findFirstOrThrow()).status).toBe('FAILED');
  });
});

describe('automatic renewal (Razorpay Subscriptions)', () => {
  async function mapPlans() {
    const prices = await prisma.planPrice.findMany({ where: { isActive: true } });
    for (const p of prices) await prisma.planPriceProviderRef.create({ data: { priceId: p.id, provider: 'razorpay', mode: 'TEST', providerPlanId: `plan_${p.id.slice(-14).padStart(14, '0')}` } });
  }

  it('is refused unless enabled; when enabled, authorization alone grants nothing, the charge activates it', async () => {
    const c = await clientWithProject('auto');
    await c.post('/api/billing/create-subscription', { planId: 'pro', interval: 'MONTH' }).expect(503);
    configureBilling({ RAZORPAY_SUBSCRIPTIONS_ENABLED: true });
    await c.post('/api/billing/create-subscription', { planId: 'pro', interval: 'MONTH' }).expect(503); // plans not mapped yet
    await mapPlans();
    const checkout = (await c.post('/api/billing/create-subscription', { planId: 'pro', interval: 'MONTH' }).expect(201)).body;
    expect(checkout).toMatchObject({ kind: 'subscription', autoRenew: true, amountMinor: 99_900 });
    const sid = checkout.subscriptionId;

    // Authorization payment not captured yet: verify reports pending, nothing granted.
    const authPay = fake.addPayment({ amountMinor: 99_900, status: 'authorized', invoiceId: 'inv_1' });
    const pending = await c.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: authPay.id, razorpay_signature: subscriptionSignature(sid, authPay.id) }).expect(200);
    expect(pending.body.status).toBe('pending');
    const t0 = new Date(Date.now() - 60_000);
    await postWebhook(webhookBody('subscription.authenticated', { createdAt: t0, subscription: { ...fake.subscriptions.get(sid)!, status: 'authenticated' } }), 'evt_s_auth').expect(200);
    expect(await planOf(c)).toBe('free');

    // First charge: active with the provider's period.
    const start = new Date();
    const end = addInterval(start, 'MONTH');
    const charge = fake.addPayment({ amountMinor: 99_900, invoiceId: 'inv_2' });
    const subEntity = { ...fake.subscriptions.get(sid)!, status: 'active', currentStart: start, currentEnd: end };
    await postWebhook(webhookBody('subscription.charged', { createdAt: new Date(), subscription: subEntity, payment: charge }), 'evt_s_charged').expect(200);
    expect(await planOf(c)).toBe('pro');
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { providerSubscriptionId: sid } });
    expect(sub).toMatchObject({ status: 'ACTIVE', renewalMode: 'AUTO' });
    expect(Math.abs(sub.currentPeriodEnd!.getTime() - end.getTime())).toBeLessThan(1000);

    // A delayed duplicate charge event (new event id, same payment) doesn't extend the period again.
    await postWebhook(webhookBody('subscription.charged', { createdAt: new Date(), subscription: subEntity, payment: charge }), 'evt_s_charged_retry').expect(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).currentPeriodEnd!.getTime()).toBe(sub.currentPeriodEnd!.getTime());
    expect(await prisma.payment.count({ where: { subscriptionId: sub.id } })).toBe(1);

    // Out of order: an older "pending" arriving late is ignored.
    await postWebhook(webhookBody('subscription.pending', { createdAt: t0, subscription: { ...subEntity, status: 'pending' } }), 'evt_s_old_pending').expect(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe('ACTIVE');

    // Renewal fails: past due with grace, still Pro; after grace, Free.
    await postWebhook(webhookBody('subscription.halted', { createdAt: new Date(Date.now() + 1000), subscription: { ...subEntity, status: 'halted' } }), 'evt_s_halted').expect(200);
    const due = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(due.status).toBe('PAST_DUE');
    expect(Math.abs(due.graceUntil!.getTime() - (end.getTime() + 3 * DAY))).toBeLessThan(1000);
    expect(await planOf(c)).toBe('pro');
    await runBillingMaintenance(new Date(due.graceUntil!.getTime() + 1000));
    expect(await planOf(c)).toBe('free');
  });

  it('cancel stops renewal at the provider at cycle end and keeps access until then', async () => {
    configureBilling({ RAZORPAY_SUBSCRIPTIONS_ENABLED: true });
    await mapPlans();
    const c = await clientWithProject('autocancel');
    const { subscriptionId: sid } = (await c.post('/api/billing/create-subscription', { planId: 'basic', interval: 'YEAR' }).expect(201)).body;
    const pay = fake.addPayment({ amountMinor: 99_900 });
    fake.subscriptions.set(sid, { ...fake.subscriptions.get(sid)!, status: 'active', currentStart: new Date(), currentEnd: addInterval(new Date(), 'YEAR') });
    const res = await c.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: pay.id, razorpay_signature: subscriptionSignature(sid, pay.id) }).expect(200);
    expect(res.body.status).toBe('active');
    await c.post('/api/billing/renew', {}).expect(409); // auto-renew: nothing to renew by hand
    await c.post('/api/billing/cancel-subscription', {}).expect(200);
    expect(fake.cancelled).toEqual([{ id: sid, atCycleEnd: true }]);
    expect(await planOf(c)).toBe('basic');
    await c.post('/api/billing/resume-subscription', {}).expect(409);
  });
});

describe('security and configuration', () => {
  it('another organization cannot verify, renew or read receipts for your payments', async () => {
    const alice = await clientWithProject('alice');
    const mallory = await clientWithProject('mallory');
    const order = (await alice.post('/api/billing/create-order', { planId: 'basic', interval: 'MONTH' }).expect(201)).body;
    const payment = fake.addPayment({ orderId: order.orderId, amountMinor: order.amountMinor });
    await mallory.post('/api/billing/verify-payment', { razorpay_order_id: order.orderId, razorpay_payment_id: payment.id, razorpay_signature: orderSignature(order.orderId, payment.id) }).expect(404);
    expect(await planOf(alice)).toBe('free');
    expect(await planOf(mallory)).toBe('free');
    await alice.post('/api/billing/verify-payment', { razorpay_order_id: order.orderId, razorpay_payment_id: payment.id, razorpay_signature: orderSignature(order.orderId, payment.id) }).expect(200);
    const p = await prisma.payment.findFirstOrThrow();
    await mallory.get(`/api/billing/payments/${p.id}/receipt`).expect(404);
    await mallory.get(`/api/billing/subscription?organizationId=${orgOf(alice)}`).expect(404);
    // Viewers of an org can see the plan but not pay or see payments.
    const viewer = await registeredClient('viewer');
    await prisma.membership.create({ data: { userId: viewer.user.id, organizationId: orgOf(alice), role: 'VIEWER' } });
    await viewer.get(`/api/billing/subscription?organizationId=${orgOf(alice)}`).expect(200);
    await viewer.get(`/api/billing/payments?organizationId=${orgOf(alice)}`).expect(403);
    await viewer.post('/api/billing/create-order', { organizationId: orgOf(alice), planId: 'pro', interval: 'MONTH' }).expect(403);
  });

  it('admin routes are invisible to customers and audited for admins', async () => {
    const c = await clientWithProject('admin');
    await c.get('/api/admin/billing').expect(404);
    await request(app).get('/api/admin/billing').expect(401);
    await prisma.user.update({ where: { id: c.user.id }, data: { isPlatformAdmin: true } });
    expect((await c.get('/api/admin/billing').expect(200)).body.plans).toHaveLength(4);

    await c.put('/api/admin/billing/plans/free/features/websites', { limit: 2 }).expect(200);
    await c.post(`/api/projects/${c.project.id}/websites`, { baseUrl: 'https://one.admin.com' }).expect(201);
    await c.post(`/api/projects/${c.project.id}/websites`, { baseUrl: 'https://two.admin.com' }).expect(201);
    await c.put('/api/admin/billing/plans/free/features/websites', { limit: null }).expect(400); // no unlimited
    expect(await prisma.billingAuditLog.count({ where: { action: 'plan_feature.updated', actorUserId: c.user.id } })).toBe(1);
  });

  it('a price change adds a version; existing subscriptions and receipts keep what was paid', async () => {
    const c = await clientWithProject('price');
    await buy(c, 'basic');
    await prisma.user.update({ where: { id: c.user.id }, data: { isPlatformAdmin: true } });
    await c.post('/api/admin/billing/prices', { planId: 'basic', interval: 'MONTH', amountMinor: 14_900 }).expect(201);
    const versions = await prisma.planPrice.findMany({ where: { planId: 'basic', interval: 'MONTH' }, orderBy: { version: 'asc' } });
    expect(versions.map((v) => [v.version, v.amountMinor, v.isActive])).toEqual([[1, 9_900, false], [2, 14_900, true]]);
    const sub = await prisma.subscription.findFirstOrThrow({ where: { organizationId: orgOf(c) } });
    expect(sub.amountMinor).toBe(9_900);
    expect((await prisma.payment.findFirstOrThrow()).amountMinor).toBe(9_900);
    const other = await clientWithProject('newprice');
    expect((await other.post('/api/billing/create-order', { planId: 'basic', interval: 'MONTH' }).expect(201)).body.amountMinor).toBe(14_900);
    expect(await prisma.billingAuditLog.count({ where: { action: 'price.changed' } })).toBe(1);
  });

  it('promotional grants: given and revoked by an admin, refused over a paid plan', async () => {
    const admin = await clientWithProject('granter');
    await prisma.user.update({ where: { id: admin.user.id }, data: { isPlatformAdmin: true } });
    const c = await clientWithProject('lucky');
    const grant = (await admin.post('/api/admin/billing/grants', { organizationId: orgOf(c), planId: 'pro', days: 30, note: 'beta tester' }).expect(201)).body;
    expect(await planOf(c)).toBe('pro');
    await admin.post(`/api/admin/billing/grants/${grant.id}/revoke`).expect(200);
    expect(await planOf(c)).toBe('free');
    const payer = await clientWithProject('payer');
    await buy(payer, 'basic');
    await admin.post('/api/admin/billing/grants', { organizationId: orgOf(payer), planId: 'pro', days: 30, note: 'over a paid plan' }).expect(409);
  });

  it('with billing off or keys missing: checkout is refused with a clear message, and Free keeps working', async () => {
    configureBilling({ BILLING_ENABLED: false });
    const c = await clientWithProject('off');
    const plans = (await request(app).get('/api/billing/plans').expect(200)).body;
    expect(plans.checkout).toMatchObject({ enabled: false });
    expect(plans.checkout.message).toMatch(/Free plan keeps working/);
    const res = await c.post('/api/billing/create-order', { planId: 'basic', interval: 'MONTH' }).expect(503);
    expect(res.body.error.code).toBe('BILLING_DISABLED');
    configureBilling({ RAZORPAY_KEY_SECRET: undefined });
    await c.post('/api/billing/create-order', { planId: 'basic', interval: 'MONTH' }).expect(503);
    configureBilling({ RAZORPAY_KEY_ID: 'rzp_live_wrongmode' });
    expect((await c.post('/api/billing/create-order', { planId: 'basic', interval: 'MONTH' }).expect(503)).body.error.message).toMatch(/configuration/);
    await c.post(`/api/projects/${c.project.id}/websites`, { baseUrl: 'https://still.works.com' }).expect(201);
    expect((await c.get('/api/billing/subscription').expect(200)).body.billing.enabled).toBe(false);
  });

  it('webhooks return 503 (retry later) when payments are not configured', async () => {
    setPaymentProviderForTests(null);
    configureBilling({ RAZORPAY_KEY_ID: undefined, RAZORPAY_KEY_SECRET: undefined, RAZORPAY_WEBHOOK_SECRET: undefined });
    await postWebhook('{"event":"payment.captured","payload":{}}', 'evt_none').expect(503);
  });
});
