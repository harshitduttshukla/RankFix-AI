import { describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { featurePubliclyListed, featureUsable } from '../src/services/billing/catalog.js';
import { billingStatus } from '../src/services/billing/config.js';
import { addInterval, usagePeriodEnd, usagePeriodStart } from '../src/services/billing/periods.js';
import { hmacSha256Hex, redactPayload, signatureMatches } from '../src/services/billing/provider/hmac.js';
import { parseRazorpayWebhook, RazorpayProvider } from '../src/services/billing/provider/razorpay.provider.js';

describe('billing periods', () => {
  it('adds months and years in UTC without overflowing month ends', () => {
    expect(addInterval(new Date('2027-01-31T10:00:00Z'), 'MONTH').toISOString()).toBe('2027-02-28T10:00:00.000Z');
    expect(addInterval(new Date('2028-01-31T10:00:00Z'), 'MONTH').toISOString()).toBe('2028-02-29T10:00:00.000Z');
    expect(addInterval(new Date('2027-03-15T00:00:00Z'), 'MONTH').toISOString()).toBe('2027-04-15T00:00:00.000Z');
    expect(addInterval(new Date('2028-02-29T00:00:00Z'), 'YEAR').toISOString()).toBe('2029-02-28T00:00:00.000Z');
    expect(addInterval(new Date('2027-12-10T00:00:00Z'), 'MONTH', -1).toISOString()).toBe('2027-11-10T00:00:00.000Z');
  });

  it('usage months are UTC calendar months', () => {
    expect(usagePeriodStart(new Date('2027-05-31T23:59:59Z')).toISOString()).toBe('2027-05-01T00:00:00.000Z');
    expect(usagePeriodEnd(new Date('2027-12-02T00:00:00Z')).toISOString()).toBe('2028-01-01T00:00:00.000Z');
  });
});

describe('signatures', () => {
  const rzp = new RazorpayProvider('rzp_test_k', 'key_secret', 'hook_secret', 'TEST');

  it('uses Razorpay\'s formulas: order_id|payment_id and payment_id|subscription_id with the key secret', () => {
    expect(rzp.verifyOrderSignature('order_1', 'pay_1', hmacSha256Hex('key_secret', 'order_1|pay_1'))).toBe(true);
    expect(rzp.verifyOrderSignature('order_1', 'pay_1', hmacSha256Hex('key_secret', 'pay_1|order_1'))).toBe(false);
    expect(rzp.verifySubscriptionSignature('sub_1', 'pay_1', hmacSha256Hex('key_secret', 'pay_1|sub_1'))).toBe(true);
    expect(rzp.verifySubscriptionSignature('sub_1', 'pay_1', hmacSha256Hex('hook_secret', 'pay_1|sub_1'))).toBe(false);
  });

  it('checks webhooks over the exact raw bytes with the webhook secret', () => {
    const raw = Buffer.from('{"event":"payment.captured","payload":{}}');
    expect(rzp.verifyWebhookSignature(raw, hmacSha256Hex('hook_secret', raw))).toBe(true);
    expect(rzp.verifyWebhookSignature(Buffer.from('{"event":"payment.captured", "payload":{}}'), hmacSha256Hex('hook_secret', raw))).toBe(false);
    expect(rzp.verifyWebhookSignature(raw, undefined)).toBe(false);
  });

  it('rejects malformed signatures without throwing', () => {
    expect(signatureMatches('ab', 'zz')).toBe(false);
    expect(signatureMatches('abcd', 'ab')).toBe(false);
    expect(signatureMatches('abcd', null)).toBe(false);
  });

  it('removes card, contact and bank details before storing, keeping our notes', () => {
    const out = redactPayload({ payment: { entity: { id: 'pay_1', email: 'a@b.c', contact: '+91', card: { last4: '1' }, vpa: 'x@upi', notes: { organization_id: 'org' } } } });
    expect(JSON.stringify(out)).not.toMatch(/a@b\.c|\+91|last4|x@upi/);
    expect(out.payment.entity.notes).toEqual({ organization_id: 'org' });
  });

  it('parses Razorpay events into provider-neutral shapes (amounts in paise, dates from Unix seconds)', () => {
    const ev = parseRazorpayWebhook(
      Buffer.from(JSON.stringify({ event: 'subscription.charged', created_at: 1_800_000_000, payload: { subscription: { entity: { id: 'sub_1', plan_id: 'plan_1', status: 'active', current_start: 1_800_000_000, current_end: 1_802_592_000 } }, payment: { entity: { id: 'pay_1', amount: 99_900, currency: 'INR', status: 'captured', created_at: 1_800_000_000 } } } })),
      'evt_1',
    );
    expect(ev).toMatchObject({ id: 'evt_1', type: 'subscription.charged', payment: { id: 'pay_1', amountMinor: 99_900, status: 'captured' }, subscription: { id: 'sub_1', status: 'active' } });
    expect(ev.subscription!.currentEnd!.toISOString()).toBe(new Date(1_802_592_000_000).toISOString());
    expect(() => parseRazorpayWebhook(Buffer.from('{"hello":1}'), 'e')).toThrow();
  });
});

describe('billing configuration and AI rules', () => {
  it('reports why checkout is off', () => {
    const saved = { ...env };
    Object.assign(env, { BILLING_ENABLED: false });
    expect(billingStatus()).toMatchObject({ enabled: false, reason: 'BILLING_DISABLED' });
    Object.assign(env, { BILLING_ENABLED: true, RAZORPAY_KEY_ID: undefined, RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: 'w' });
    expect(billingStatus().reason).toBe('NOT_CONFIGURED');
    Object.assign(env, { RAZORPAY_KEY_ID: 'rzp_live_abc', PAYMENT_MODE: 'test' });
    expect(billingStatus().reason).toBe('KEY_MODE_MISMATCH');
    Object.assign(env, { RAZORPAY_KEY_ID: 'rzp_test_abc' });
    expect(billingStatus()).toMatchObject({ enabled: true, mode: 'TEST', currency: 'INR' });
    Object.assign(env, saved);
  });

  it('an AI feature is never usable on a free plan, and needs the switch and production readiness on paid plans', () => {
    const ai = { isAi: true, isEnabled: true, isProductionReady: true };
    const granted = { enabled: true, limit: 10 };
    const saved = env.AI_FEATURES_ENABLED;
    env.AI_FEATURES_ENABLED = true;
    expect(featureUsable({ isFree: true }, granted, ai)).toBe(false);
    expect(featureUsable({ isFree: false }, granted, ai)).toBe(true);
    expect(featureUsable({ isFree: false }, granted, { ...ai, isProductionReady: false })).toBe(false);
    expect(featureUsable({ isFree: false }, { enabled: true, limit: 0 }, ai)).toBe(false);
    env.AI_FEATURES_ENABLED = false;
    expect(featureUsable({ isFree: false }, granted, ai)).toBe(false);
    expect(featurePubliclyListed({ ...ai, isPublic: true })).toBe(false);
    expect(featureUsable({ isFree: true }, { enabled: true, limit: 4 }, { isAi: false, isEnabled: true, isProductionReady: true })).toBe(true);
    env.AI_FEATURES_ENABLED = saved;
  });
});
