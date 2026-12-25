/**
 * Signature handling and diagnostics (checkout and webhooks), configuration checks, and concurrent webhook delivery.
 * Razorpay is FakeRazorpay: the real signature, diagnostics and parsing code with test secrets; no network, no money.
 */
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/database.js';
import { env } from '../src/config/env.js';
import { closeRedis } from '../src/config/redis.js';
import { closeCrawlQueue } from '../src/queues/crawl.queue.js';
import { closeSiteAuditQueue } from '../src/queues/site-audit.queue.js';
import { configWarnings, razorpayConfigFacts } from '../src/services/billing/config-check.js';
import { getEntitlements } from '../src/services/billing/entitlements.js';
import { addInterval } from '../src/services/billing/periods.js';
import { linkConfiguredPlans } from '../src/services/billing/plan-links.js';
import { hmacSha256Hex, secretFingerprint, signatureMatches } from '../src/services/billing/provider/hmac.js';
import { setPaymentProviderForTests } from '../src/services/billing/provider/index.js';
import { createLogger } from '../src/utils/logger.js';
import { FakeRazorpay, subscriptionSignature, TEST_KEY_ID, TEST_KEY_SECRET, TEST_WEBHOOK_SECRET, webhookBody, webhookSignature } from './fake-razorpay.js';
import { app, clientWithProject, resetDb } from './helpers.js';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

type C = Awaited<ReturnType<typeof clientWithProject>>;
let fake: FakeRazorpay;
const PLAN_ID = 'plan_BasicMonthly01';
const URL = '/api/billing/webhooks/razorpay';

beforeEach(async () => {
  await resetDb();
  Object.assign(env, {
    BILLING_ENABLED: true, PAYMENT_MODE: 'test', RAZORPAY_KEY_ID: TEST_KEY_ID, RAZORPAY_KEY_SECRET: TEST_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    RAZORPAY_SUBSCRIPTIONS_ENABLED: true, AI_FEATURES_ENABLED: false, BILLING_GRACE_DAYS: 3, BILLING_REFUND_REVOKES_ACCESS: true, RAZORPAY_BASIC_MONTHLY_PLAN_ID: PLAN_ID,
  });
  fake = new FakeRazorpay();
  fake.plans.push({ id: PLAN_ID, name: 'RankFix', period: 'monthly', interval: 1, amountMinor: 9_900, currency: 'INR', notes: {} });
  setPaymentProviderForTests(fake);
  await linkConfiguredPlans(fake, { apply: true });
});

afterEach(() => setPaymentProviderForTests(null));

afterAll(async () => {
  Object.assign(env, { BILLING_ENABLED: false, RAZORPAY_SUBSCRIPTIONS_ENABLED: false, RAZORPAY_BASIC_MONTHLY_PLAN_ID: undefined });
  await closeCrawlQueue();
  await closeSiteAuditQueue();
  await closeRedis();
  await prisma.$disconnect();
});

const planOf = async (c: C) => (await getEntitlements(c.project.organizationId)).plan.id;
const hook = (raw: string, eventId: string, signature = webhookSignature(raw), target = app) =>
  request(target).post(URL).set('content-type', 'application/json').set('x-razorpay-signature', signature).set('x-razorpay-event-id', eventId).send(raw);

async function checkout(c: C) {
  const body = (await c.post('/api/billing/create-subscription', { planId: 'basic', interval: 'MONTH' }).expect(201)).body;
  return body.subscriptionId as string;
}

// Razorpay timestamps are whole seconds.
const wholeSeconds = (ms: number) => new Date(Math.floor(ms / 1000) * 1000);

async function activeSub(c: C) {
  const sid = await checkout(c);
  const start = wholeSeconds(Date.now() - 60_000);
  const { payment } = fake.chargeSubscription(sid, { amountMinor: 9_900, start, end: addInterval(start, 'MONTH') });
  const res = await c.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: payment.id, razorpay_signature: subscriptionSignature(sid, payment.id) }).expect(200);
  expect(res.body.status).toBe('active');
  return { sid, payment };
}

function loggedApp() {
  const lines: string[] = [];
  return { lines, target: createApp({ logger: createLogger({ write: (m: string) => void lines.push(m) }), httpLogging: true }) };
}

describe('checkout signatures', () => {
  it('a valid subscription signature activates the plan; the documented formula is payment_id|subscription_id', async () => {
    const c = await clientWithProject('valid');
    await activeSub(c);
    expect(await planOf(c)).toBe('basic');
    expect(await prisma.billingAuditLog.count({ where: { action: 'payment.signature_invalid' } })).toBe(0);
  });

  it('a failed signature records which inputs it was made from, never the signature or a secret', async () => {
    const c = await clientWithProject('diagnose');
    const sid = await checkout(c);
    const start = new Date(Date.now() - 60_000);
    const { payment, invoiceId } = fake.chargeSubscription(sid, { amountMinor: 9_900, start, end: addInterval(start, 'MONTH') });
    const orderId = fake.invoices.find((i) => i.id === invoiceId)!.orderId!;
    const cases = {
      otherSecret: hmacSha256Hex('a-rotated-key-secret-xyz', `${payment.id}|${sid}`),
      reversed: hmacSha256Hex(TEST_KEY_SECRET, `${sid}|${payment.id}`),
      invoiceOrder: hmacSha256Hex(TEST_KEY_SECRET, `${orderId}|${payment.id}`),
      webhookSecret: hmacSha256Hex(TEST_WEBHOOK_SECRET, `${payment.id}|${sid}`),
    };
    for (const sig of Object.values(cases)) {
      // Razorpay holds a verified charge, so each still activates through reconciliation (idempotently).
      expect((await c.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: payment.id, razorpay_signature: sig }).expect(200)).body.status).toBe('active');
    }
    const audits = (await prisma.billingAuditLog.findMany({ where: { action: 'payment.signature_invalid' }, orderBy: { createdAt: 'asc' } })).map((a) => a.after as Record<string, unknown>);
    expect(audits).toHaveLength(4);
    const flags = (a: Record<string, unknown>) => [a.signedReversed, a.signedAsInvoiceOrder, a.signedWithWebhookSecret];
    expect(audits.map(flags)).toEqual([[false, false, false], [true, false, false], [false, true, false], [false, false, true]]);
    for (const a of audits) expect(a).toMatchObject({ reason: 'signature_mismatch', paymentOnThisSubscription: true, keySecretFingerprint: secretFingerprint(TEST_KEY_SECRET) });
    const stored = JSON.stringify(audits);
    for (const sig of Object.values(cases)) expect(stored).not.toContain(sig);
    expect(stored).not.toContain(TEST_KEY_SECRET);
    expect(stored).not.toContain(TEST_WEBHOOK_SECRET);
    expect(await prisma.payment.count()).toBe(1);
  });

  it('a malformed signature is rejected by validation before anything else runs', async () => {
    const c = await clientWithProject('malformed');
    const sid = await checkout(c);
    const res = await c.post('/api/billing/verify-payment', { razorpay_subscription_id: sid, razorpay_payment_id: 'pay_00000000000001', razorpay_signature: 'not-hex' });
    expect(res.status).toBe(400);
    expect(fake.calls).toHaveLength(0);
  });
});

describe('signature format', () => {
  it('accepts only exactly 64 hexadecimal characters', () => {
    const good = hmacSha256Hex(TEST_WEBHOOK_SECRET, 'body');
    expect(signatureMatches(good, good)).toBe(true);
    expect(signatureMatches(good, good.toUpperCase())).toBe(true);
    for (const bad of [good + 'a', good + '0', good.slice(0, 63), good.slice(0, 62), `${good.slice(0, 63)}g`, ` ${good}`, `${good} `, '', undefined, null]) {
      expect(signatureMatches(good, bad as string | undefined)).toBe(false);
    }
  });

  it('a webhook whose signature has an extra character is rejected', async () => {
    const raw = webhookBody('subscription.charged', {});
    await hook(raw, 'evt_extra_char', `${webhookSignature(raw)}a`).expect(400);
    expect(await prisma.webhookEvent.count()).toBe(0);
  });
});

describe('webhook signatures', () => {
  it('distinguishes missing, malformed, wrong-secret, key-secret and changed-body signatures in the log, safely', async () => {
    const { lines, target } = loggedApp();
    const raw = webhookBody('subscription.charged', { createdAt: new Date(Date.now() - 3_600_000) });
    const send = (sig?: string, body = raw) => {
      const r = request(target).post(URL).set('content-type', 'application/json').set('x-razorpay-event-id', 'evt_diag');
      return (sig === undefined ? r : r.set('x-razorpay-signature', sig)).send(body).expect(400);
    };
    await send();
    await send('xyz');
    await send(hmacSha256Hex('an-old-webhook-secret', raw));
    await send(hmacSha256Hex(TEST_KEY_SECRET, raw));
    await send(webhookSignature(raw), JSON.stringify(JSON.parse(raw), null, 1));
    const rejected = lines.map((l) => JSON.parse(l)).filter((l) => l.msg === 'Rejected webhook with an invalid signature');
    expect(rejected.map((l) => l.reason)).toEqual(['missing_signature', 'malformed_signature', 'hmac_mismatch', 'hmac_mismatch', 'hmac_mismatch']);
    expect(rejected.map((l) => l.signedWithKeySecret)).toEqual([false, false, false, true, false]);
    for (const l of rejected) expect(l).toMatchObject({ webhookSecretFingerprint: secretFingerprint(TEST_WEBHOOK_SECRET), contentType: 'application/json' });
    expect(rejected[2]).toMatchObject({ bodyLength: Buffer.byteLength(raw), event: { type: 'subscription.charged' } });
    expect(rejected[2].event.ageSeconds).toBeGreaterThanOrEqual(3_599);
    expect(rejected[4].bodySha256).not.toBe(rejected[2].bodySha256); // a changed body shows up as a different hash
    const all = lines.join('\n');
    expect(all).not.toContain(TEST_WEBHOOK_SECRET);
    expect(all).not.toContain(TEST_KEY_SECRET);
    expect(all).not.toContain(webhookSignature(raw));
    expect(all).not.toContain('buyer@example.com');
    expect(await prisma.webhookEvent.count()).toBe(0);
  });

  it('a valid webhook is accepted; its redelivery is a duplicate', async () => {
    const c = await clientWithProject('validhook');
    const { sid, payment } = await activeSub(c);
    const raw = webhookBody('subscription.charged', { payment, subscription: fake.subscriptions.get(sid)! });
    expect((await hook(raw, 'evt_once').expect(200)).body).toMatchObject({ duplicate: false, status: 'PROCESSED' });
    expect((await hook(raw, 'evt_once').expect(200)).body).toMatchObject({ duplicate: true });
    expect(await prisma.payment.count()).toBe(1);
  });

  it('concurrent deliveries of one event are applied once', async () => {
    const c = await clientWithProject('concurrent');
    const { sid } = await activeSub(c);
    const raw = webhookBody('subscription.halted', { createdAt: new Date(Date.now() + 5_000), subscription: { ...fake.subscriptions.get(sid)!, status: 'halted' } });
    const results = await Promise.all(Array.from({ length: 6 }, () => hook(raw, 'evt_parallel')));
    for (const r of results) expect(r.status).toBe(200);
    expect(results.filter((r) => r.body.duplicate === false)).toHaveLength(1);
    expect(await prisma.billingAuditLog.count({ where: { action: 'subscription.halted' } })).toBe(1);
    expect((await prisma.webhookEvent.findFirstOrThrow({ where: { eventId: 'evt_parallel' } })).status).toBe('PROCESSED');
  });

  it('renewal, cancellation and refund events apply once each, in order', async () => {
    const c = await clientWithProject('lifecycle');
    const { sid } = await activeSub(c);
    const s = fake.subscriptions.get(sid)!;
    const second = fake.chargeSubscription(sid, { amountMinor: 9_900, start: s.currentEnd!, end: addInterval(s.currentEnd!, 'MONTH') });
    const renewal = webhookBody('subscription.charged', { payment: second.payment, subscription: fake.subscriptions.get(sid)! });
    await hook(renewal, 'evt_renew').expect(200);
    await hook(renewal, 'evt_renew').expect(200);
    const afterRenewal = await prisma.subscription.findUniqueOrThrow({ where: { providerSubscriptionId: sid } });
    expect(afterRenewal.currentPeriodEnd).toEqual(addInterval(s.currentEnd!, 'MONTH'));
    expect(await prisma.payment.count()).toBe(2);

    await hook(webhookBody('subscription.cancelled', { subscription: { ...fake.subscriptions.get(sid)!, status: 'cancelled' } }), 'evt_cancel').expect(200);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { providerSubscriptionId: sid } })).cancelAtPeriodEnd).toBe(true);
    expect(await planOf(c)).toBe('basic'); // the paid period is honoured

    const refund = { id: 'rfnd_000000000001', paymentId: second.payment.id, amountMinor: 9_900, status: 'processed' };
    await hook(webhookBody('refund.processed', { refund }), 'evt_refund').expect(200);
    await hook(webhookBody('refund.processed', { refund }), 'evt_refund').expect(200);
    expect(await prisma.refund.count()).toBe(1);
    expect((await prisma.payment.findFirstOrThrow({ where: { providerPaymentId: second.payment.id } })).status).toBe('REFUNDED');
  });
});

describe('configuration check', () => {
  it('reports fingerprints and source, and warns about values that cannot match', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'rzp-env-'));
    writeFileSync(path.join(dir, '.env'), [`RAZORPAY_KEY_ID=${TEST_KEY_ID}`, 'RAZORPAY_KEY_SECRET=an-older-secret-value', `RAZORPAY_WEBHOOK_SECRET=abc#def`, `RAZORPAY_WEBHOOK_SECRET=again`].join('\n'));
    const f = razorpayConfigFacts(dir);
    const byName = Object.fromEntries(f.secrets.map((s) => [s.name, s]));
    expect(byName.RAZORPAY_KEY_ID!.fingerprint).toBe(TEST_KEY_ID);
    expect(byName.RAZORPAY_KEY_SECRET).toMatchObject({ length: TEST_KEY_SECRET.length, fingerprint: secretFingerprint(TEST_KEY_SECRET), source: 'process_env_differs_from_env_file' });
    const text = configWarnings(f).join('\n');
    expect(text).toMatch(/RAZORPAY_KEY_SECRET: the running value differs from the \.env file/);
    expect(text).toMatch(/RAZORPAY_WEBHOOK_SECRET appears 2 times/);
    expect(JSON.stringify(f)).not.toContain(TEST_KEY_SECRET);
    expect(JSON.stringify(f)).not.toContain(TEST_WEBHOOK_SECRET);

    writeFileSync(path.join(dir, '.env'), 'RAZORPAY_WEBHOOK_SECRET=abc#def\n');
    expect(configWarnings(razorpayConfigFacts(dir)).join('\n')).toMatch(/unquoted and contains "#"/);
  });
});
