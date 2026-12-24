import type { PaymentMode } from '@prisma/client';
import { env } from '../../config/env.js';

export type BillingDisabledReason = 'BILLING_DISABLED' | 'NOT_CONFIGURED' | 'KEY_MODE_MISMATCH';

export interface BillingStatus {
  /** Paid checkout can run. When false the app keeps working on the Free plan and checkout is refused. */
  enabled: boolean;
  reason: BillingDisabledReason | null;
  provider: 'razorpay';
  mode: PaymentMode;
  /** Automatic renewal (Razorpay Subscriptions). Otherwise every period is a one-time payment, renewed by hand. */
  autoRenewEnabled: boolean;
  currency: 'INR';
}

export const BILLING_CURRENCY = 'INR' as const;

export const paymentMode = (): PaymentMode => (env.PAYMENT_MODE === 'live' ? 'LIVE' : 'TEST');

/** Read on every call (not cached) so tests and a config reload see the current value. */
export function billingStatus(): BillingStatus {
  const base = { provider: 'razorpay' as const, mode: paymentMode(), currency: BILLING_CURRENCY };
  if (!env.BILLING_ENABLED) return { ...base, enabled: false, reason: 'BILLING_DISABLED', autoRenewEnabled: false };
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET || !env.RAZORPAY_WEBHOOK_SECRET) {
    return { ...base, enabled: false, reason: 'NOT_CONFIGURED', autoRenewEnabled: false };
  }
  // A live key in test mode (or the reverse) would take real money from a "test" setup.
  const prefix = env.PAYMENT_MODE === 'live' ? 'rzp_live_' : 'rzp_test_';
  if (!env.RAZORPAY_KEY_ID.startsWith(prefix)) return { ...base, enabled: false, reason: 'KEY_MODE_MISMATCH', autoRenewEnabled: false };
  return { ...base, enabled: true, reason: null, autoRenewEnabled: env.RAZORPAY_SUBSCRIPTIONS_ENABLED };
}

/** Customer-facing AI is off unless the operator turns it on. A free plan never gets it either way. */
export const aiFeaturesEnabled = () => env.AI_FEATURES_ENABLED;

export const BILLING_MESSAGES: Record<BillingDisabledReason, string> = {
  BILLING_DISABLED: 'Paid plans are not on sale yet. Everything on the Free plan keeps working.',
  NOT_CONFIGURED: 'Payments are not configured on this server yet. Everything on the Free plan keeps working.',
  KEY_MODE_MISMATCH: 'Payments are paused because of a configuration problem. Everything on the Free plan keeps working.',
};
