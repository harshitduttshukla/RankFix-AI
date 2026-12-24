import { env } from '../../../config/env.js';
import { AppError } from '../../../utils/errors.js';
import { BILLING_MESSAGES, billingStatus, paymentMode } from '../config.js';
import { RazorpayProvider } from './razorpay.provider.js';
import type { PaymentProvider } from './types.js';

let override: PaymentProvider | null = null;
let cached: { key: string; provider: PaymentProvider } | null = null;

/** Tests inject a fake provider; pass null to go back to the configured one. */
export function setPaymentProviderForTests(p: PaymentProvider | null) {
  override = p;
}

/** The configured provider, or BILLING_DISABLED (503) with a customer-safe message. Never logs secrets. */
export function paymentProvider(): PaymentProvider {
  const status = billingStatus();
  if (!status.enabled) throw new AppError('BILLING_DISABLED', BILLING_MESSAGES[status.reason!]);
  if (override) return override;
  const key = `${env.RAZORPAY_KEY_ID}:${env.PAYMENT_MODE}`;
  if (cached?.key !== key) cached = { key, provider: new RazorpayProvider(env.RAZORPAY_KEY_ID!, env.RAZORPAY_KEY_SECRET!, env.RAZORPAY_WEBHOOK_SECRET!, paymentMode()) };
  return cached.provider;
}

/** For webhook signature checks: available whenever keys exist, even if checkout is switched off. */
export function webhookProvider(): PaymentProvider | null {
  if (override) return override;
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET || !env.RAZORPAY_WEBHOOK_SECRET) return null;
  return new RazorpayProvider(env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET, env.RAZORPAY_WEBHOOK_SECRET, paymentMode());
}

export type { PaymentProvider } from './types.js';
