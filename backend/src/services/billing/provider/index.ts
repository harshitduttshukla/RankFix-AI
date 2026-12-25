import { env } from '../../../config/env.js';
import { AppError } from '../../../utils/errors.js';
import { logger } from '../../../utils/logger.js';
import { configWarnings, razorpayConfigFacts } from '../config-check.js';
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
  if (cached?.key !== key) {
    cached = { key, provider: new RazorpayProvider(env.RAZORPAY_KEY_ID!, env.RAZORPAY_KEY_SECRET!, env.RAZORPAY_WEBHOOK_SECRET!, paymentMode()) };
    logConfigOnce();
  }
  return cached.provider;
}

let logged = false;
/** Once per process: lengths and fingerprints of the values in use (never the values), plus anything that looks wrong. */
function logConfigOnce() {
  if (logged || env.NODE_ENV === 'test') return;
  logged = true;
  try {
    const facts = razorpayConfigFacts();
    const warnings = configWarnings(facts);
    const summary = Object.fromEntries(facts.secrets.map((s) => [s.name, { length: s.length, fingerprint: s.fingerprint, source: s.source }]));
    (warnings.length ? logger.warn : logger.info).call(logger, { mode: facts.mode, envFile: facts.envFile, razorpay: summary, warnings }, 'Razorpay configuration in use');
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'Could not inspect the Razorpay configuration');
  }
}

/** For webhook signature checks: available whenever keys exist, even if checkout is switched off. */
export function webhookProvider(): PaymentProvider | null {
  if (override) return override;
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET || !env.RAZORPAY_WEBHOOK_SECRET) return null;
  return new RazorpayProvider(env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET, env.RAZORPAY_WEBHOOK_SECRET, paymentMode());
}

export type { PaymentProvider } from './types.js';
