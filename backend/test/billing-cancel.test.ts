/**
 * Cancelling automatic renewal, scheduling a downgrade, and stopping a replaced subscription after an upgrade:
 * Razorpay must confirm before RankFix records anything, paid access lasts until the period ends, and repeats are safe.
 * Razorpay is FakeRazorpay (real signature code; a cycle-end cancel stays active until the cycle ends, as Razorpay documents; no network, no money).
 */
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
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
import { FakeRazorpay, subscriptionSignature, TEST_KEY_ID, TEST_KEY_SECRET, TEST_WEBHOOK_SECRET, webhookBody, webhookSignature } from './fake-razorpay.js';
import { app, clientWithProject, resetDb } from './helpers.js';
import request from 'supertest';

type C = Awaited<ReturnType<typeof clientWithProject>>;
let fake: FakeRazorpay;
const PLANS = { RAZORPAY_BASIC_MONTHLY_PLAN_ID: ['plan_BasicMonthly01', 9_900], RAZORPAY_PRO_MONTHLY_PLAN_ID: ['plan_ProMonthly0001', 99_900] } as const;

beforeEach(async () => {
  await resetDb();
  Object.assign(env, {
    BILLING_ENABLED: true, PAYMENT_MODE: 'test', RAZORPAY_KEY_ID: TEST_KEY_ID, RAZORPAY_KEY_SECRET: TEST_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    RAZORPAY_SUBSCRIPTIONS_ENABLED: true, AI_FEATURES_ENABLED: false, BILLING_GRACE_DAYS: 3, BILLING_REFUND_REVOKES_ACCESS: true,
    ...Object.fromEntries(Object.entries(PLANS).map(([k, v]) => [k, v[0]])),
  });
  fake = new FakeRazorpay();
  for (const [id, amountMinor] of Object.values(PLANS)) fake.plans.push({ id, name: 'RankFix', period: 'monthly', interval: 1, amountMinor, currency: 'INR', notes: {} });
  setPaymentProviderForTests(fake);
  await linkConfiguredPlans(fake, { apply: true });
});

afterEach(() => setPaymentProviderForTests(null));

afterAll(async () => {
  Object.assign(env, { BILLING_ENABLED: false, RAZORPAY_SUBSCRIPTIONS_ENABLED: false });
  for (const k of Object.keys(PLANS)) Object.assign(env, { [k]: undefined });
  await closeCrawlQueue();
  await closeSiteAuditQueue();
  await closeRedis();
  await prisma.$disconnect();
});

const planOf = async (c: C) => (await getEntitlements(c.project.organizationId)).plan.id;
const row = (sid: string) => prisma.subscription.findUniqueOrThrow({ where: { providerSubscriptionId: sid } });
const cancelCalls = () => fake.calls.filter((x) => x.startsWith('cancelSubscription:'));
const refused = (msg: string) => new ProviderError(msg, 400, 'BAD_REQUEST_ERROR');

/** An active automatic-renewal subscription: checkout, first ₹ charge captured, verified. */
async function subscribe(c: C, planId = 'basic', amountMinor = 9_900) {
  const sid = (await c.post('/api/billing/create-subscription', { planId, interval: 'MONTH' }).expect(201)).body.subscriptionId as string;
  const start = new Date(Math.floor((Date.now() - 60_000) / 1000) * 1000);
  const { payment } = fake.chargeSubscription(sid, { amountMinor, start, end: addInterval(start, 'MONTH') });
  await c.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: payment.id, razorpay_signature: subscriptionSignature(sid, payment.id) }).expect(200);
  expect(await planOf(c)).toBe(planId);
  fake.calls.length = 0;
  return { sid, end: addInterval(start, 'MONTH') };
}

describe('cancel automatic renewal', () => {
  it('asks Razorpay to cancel at cycle end, keeps access until the period ends, then reverts to Free', async () => {
    const c = await clientWithProject('cancelok');
    const { sid, end } = await subscribe(c);
    const res = await c.post('/api/billing/cancel-subscription', {}).expect(200);
    expect(res.body.subscription).toMatchObject({ cancelAtPeriodEnd: true });
    expect(cancelCalls()).toEqual([`cancelSubscription:${sid}:true`]);
    // Razorpay: "changes to cancelled only at the end of the current billing cycle" (observed in Test Mode: still active).
    expect(fake.subscriptions.get(sid)!.status).toBe('active');
    expect(await row(sid)).toMatchObject({ status: 'ACTIVE', cancelAtPeriodEnd: true, providerStatus: 'active', currentPeriodEnd: end });
    const audit = await prisma.billingAuditLog.findFirstOrThrow({ where: { action: 'subscription.cancel_at_period_end' } });
    expect(audit.after).toMatchObject({ providerSubscriptionId: sid, providerStatus: 'active', alreadyStoppedAtProvider: false });
    expect(await planOf(c)).toBe('basic');

    // Razorpay's subscription.cancelled arrives when the cycle ends; nothing renews it.
    fake.subscriptions.set(sid, { ...fake.subscriptions.get(sid)!, status: 'cancelled' });
    await request(app).post('/api/billing/webhooks/razorpay').set('content-type', 'application/json').set('x-razorpay-event-id', 'evt_cycle_end')
      .set('x-razorpay-signature', webhookSignature(webhookBody('subscription.cancelled', { createdAt: end, subscription: fake.subscriptions.get(sid)! })))
      .send(webhookBody('subscription.cancelled', { createdAt: end, subscription: fake.subscriptions.get(sid)! })).expect(200);
    const report = await runBillingMaintenance(new Date(end.getTime() + 60_000), { reconcilePauseMs: 0 });
    expect(report.expired).toBe(1);
    expect(report.pastDue).toBe(0);
    expect(await row(sid)).toMatchObject({ status: 'EXPIRED', endedReason: 'period_ended' });
    expect(await planOf(c)).toBe('free');
    expect(cancelCalls()).toHaveLength(1);
  });

  it('a Razorpay failure is reported as a failure and records nothing; a retry then succeeds', async () => {
    const c = await clientWithProject('cancelfail');
    const { sid } = await subscribe(c);
    fake.cancelFailures.push(new ProviderError('Request failed because another subscription operation is in progress.', 400, 'BAD_REQUEST_ERROR'));
    const res = await c.post('/api/billing/cancel-subscription', {});
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.body.error?.message ?? '').toMatch(/could not complete/i);
    expect(await row(sid)).toMatchObject({ cancelAtPeriodEnd: false, cancelledAt: null });
    expect(await prisma.billingAuditLog.count({ where: { action: 'subscription.cancel_at_period_end' } })).toBe(0);

    await c.post('/api/billing/cancel-subscription', {}).expect(200);
    expect((await row(sid)).cancelAtPeriodEnd).toBe(true);
    expect(cancelCalls()).toHaveLength(2);
  });

  it('an answer for a different subscription is not accepted as a cancellation', async () => {
    const c = await clientWithProject('wrongid');
    const { sid } = await subscribe(c);
    fake.cancelAnswersFor = 'sub_SomethingElse01';
    expect((await c.post('/api/billing/cancel-subscription', {})).status).toBeGreaterThanOrEqual(400);
    expect((await row(sid)).cancelAtPeriodEnd).toBe(false);
  });

  it('repeated and concurrent cancels make one Razorpay request and one audit entry', async () => {
    const c = await clientWithProject('repeat');
    const { sid } = await subscribe(c);
    const results = await Promise.all(Array.from({ length: 4 }, () => c.post('/api/billing/cancel-subscription', {})));
    for (const r of results) expect(r.status).toBe(200);
    await c.post('/api/billing/cancel-subscription', {}).expect(200);
    expect(cancelCalls()).toEqual([`cancelSubscription:${sid}:true`]);
    expect(await prisma.billingAuditLog.count({ where: { action: 'subscription.cancel_at_period_end' } })).toBe(1);
  });

  it('"already cancelled" from Razorpay counts only after a fetch confirms no further charge', async () => {
    const c = await clientWithProject('already');
    const { sid } = await subscribe(c);
    // Razorpay says cancelled but the subscription is still active: refused, nothing recorded.
    fake.cancelFailures.push(refused('Subscription is not cancellable in cancelled status.'));
    expect((await c.post('/api/billing/cancel-subscription', {})).status).toBeGreaterThanOrEqual(400);
    expect((await row(sid)).cancelAtPeriodEnd).toBe(false);
    // Confirmed cancelled at Razorpay: recorded, access kept to the period end.
    fake.subscriptions.set(sid, { ...fake.subscriptions.get(sid)!, status: 'cancelled' });
    fake.cancelFailures.push(refused('Subscription is not cancellable in cancelled status.'));
    await c.post('/api/billing/cancel-subscription', {}).expect(200);
    expect(await row(sid)).toMatchObject({ status: 'ACTIVE', cancelAtPeriodEnd: true, providerStatus: 'cancelled' });
    expect((await prisma.billingAuditLog.findFirstOrThrow({ where: { action: 'subscription.cancel_at_period_end' } })).after).toMatchObject({ alreadyStoppedAtProvider: true });
    expect(await planOf(c)).toBe('basic');
  });

  it('"final cycle" from Razorpay counts only when no cycle remains', async () => {
    const c = await clientWithProject('finalcycle');
    const { sid } = await subscribe(c);
    fake.subscriptions.set(sid, { ...fake.subscriptions.get(sid)!, remainingCount: 0 });
    fake.cancelFailures.push(refused('The subscription is in its final cycle and cannot be cancelled now.'));
    await c.post('/api/billing/cancel-subscription', {}).expect(200);
    expect((await row(sid)).cancelAtPeriodEnd).toBe(true);
  });
});

describe('downgrade and upgrade', () => {
  it('a downgrade schedules the cycle-end cancel at Razorpay first, and a failure schedules nothing', async () => {
    const c = await clientWithProject('downgrade');
    const { sid } = await subscribe(c, 'pro', 99_900);
    fake.cancelFailures.push(new ProviderError('Gateway timeout', 504));
    expect((await c.post('/api/billing/change-plan', { planId: 'basic' })).status).toBeGreaterThanOrEqual(400);
    expect(await row(sid)).toMatchObject({ cancelAtPeriodEnd: false, scheduledPlanId: null });

    await c.post('/api/billing/change-plan', { planId: 'basic' }).expect(200);
    expect(await row(sid)).toMatchObject({ cancelAtPeriodEnd: true, scheduledPlanId: 'basic', status: 'ACTIVE' });
    expect(cancelCalls()).toEqual([`cancelSubscription:${sid}:true`, `cancelSubscription:${sid}:true`]);
    // Cancelling afterwards keeps the downgrade and asks Razorpay nothing more.
    await c.post('/api/billing/cancel-subscription', {}).expect(200);
    expect((await row(sid)).scheduledPlanId).toBe('basic');
    expect(cancelCalls()).toHaveLength(2);
    expect(await planOf(c)).toBe('pro');
  });

  it('after an upgrade the old subscription is cancelled at Razorpay; if that fails, maintenance retries until it is', async () => {
    const c = await clientWithProject('upgrade');
    const { sid: basicSid } = await subscribe(c, 'basic', 9_900);
    fake.cancelFailures.push(new ProviderError('Gateway timeout', 504));
    await subscribe(c, 'pro', 99_900); // upgrade: the Basic subscription is replaced
    expect(fake.subscriptions.get(basicSid)!.status).toBe('active'); // the immediate cancel failed
    const old = await row(basicSid);
    expect(old).toMatchObject({ status: 'CANCELLED', endedReason: 'upgraded' });
    await prisma.$executeRaw`UPDATE "Subscription" SET "updatedAt" = now() - interval '10 minutes' WHERE "id" = ${old.id}`;

    const report = await runBillingMaintenance(new Date(), { reconcilePauseMs: 0 });
    expect(report.replacedCancelled).toBe(1);
    expect(fake.subscriptions.get(basicSid)!.status).toBe('cancelled');
    // (the helper cleared the failed first attempt from the call log) one successful immediate cancel, by the retry:
    expect(cancelCalls().filter((x) => x.startsWith(`cancelSubscription:${basicSid}:false`))).toHaveLength(1);
    expect(fake.cancelled.filter((x) => x.id === basicSid)).toEqual([{ id: basicSid, atCycleEnd: false }]);
    expect((await row(basicSid)).providerStatus).toBe('cancelled');
    // Nothing more to do on the next run.
    expect((await runBillingMaintenance(new Date(), { reconcilePauseMs: 0 })).replacedCancelled).toBe(0);
    expect(await planOf(c)).toBe('pro');
  });

  it('a replaced subscription whose period had lapsed is also cancelled at Razorpay, with retries', async () => {
    const c = await clientWithProject('lapsed');
    const { sid: basicSid } = await subscribe(c, 'basic', 9_900);
    const past = new Date(Date.now() - 40 * 86_400_000);
    await prisma.subscription.update({ where: { providerSubscriptionId: basicSid }, data: { currentPeriodStart: past, currentPeriodEnd: new Date(past.getTime() + 30 * 86_400_000) } });
    fake.cancelFailures.push(new ProviderError('Gateway timeout', 504));
    await subscribe(c, 'pro', 99_900);
    expect(await row(basicSid)).toMatchObject({ status: 'EXPIRED', endedReason: 'period_ended', cancelAtPeriodEnd: false });
    await prisma.$executeRaw`UPDATE "Subscription" SET "updatedAt" = now() - interval '10 minutes' WHERE "providerSubscriptionId" = ${basicSid}`;
    expect((await runBillingMaintenance(new Date(), { reconcilePauseMs: 0 })).replacedCancelled).toBe(1);
    expect(fake.subscriptions.get(basicSid)!.status).toBe('cancelled');
  });

  it("a replaced subscription from the other payment mode is never sent to this server's Razorpay account", async () => {
    const c = await clientWithProject('othermode');
    const { sid: basicSid } = await subscribe(c, 'basic', 9_900);
    await prisma.subscription.update({ where: { providerSubscriptionId: basicSid }, data: { mode: 'LIVE' } });
    await subscribe(c, 'pro', 99_900);
    expect((await row(basicSid)).status).toBe('CANCELLED'); // no longer holds the slot
    expect(fake.cancelled.some((x) => x.id === basicSid)).toBe(false);
    await prisma.$executeRaw`UPDATE "Subscription" SET "updatedAt" = now() - interval '10 minutes' WHERE "providerSubscriptionId" = ${basicSid}`;
    expect((await runBillingMaintenance(new Date(), { reconcilePauseMs: 0 })).replacedCancelled).toBe(0);
    expect(fake.calls.some((x) => x.includes(basicSid))).toBe(false);
  });
});
