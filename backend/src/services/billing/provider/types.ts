import type { BillingInterval, PaymentMode } from '@prisma/client';

/*
 * Payment provider boundary. Billing, subscriptions and entitlements only see these normalized shapes, so another
 * provider can be added by implementing this interface. Amounts are integer minor units; dates are UTC Date objects.
 */

export type ProviderPaymentStatus = 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';

export interface ProviderPayment {
  id: string;
  orderId: string | null;
  invoiceId: string | null;
  amountMinor: number;
  currency: string;
  status: ProviderPaymentStatus;
  method: string | null;
  amountRefundedMinor: number;
  errorDescription: string | null;
  createdAt: Date;
}

export interface ProviderSubscription {
  id: string;
  planId: string;
  status: string; // created, authenticated, active, pending, halted, cancelled, completed, expired, paused
  currentStart: Date | null;
  currentEnd: Date | null;
  notes: Record<string, string>;
  /** Charges Razorpay has collected on this subscription (absent in webhook payloads that omit it). */
  paidCount?: number;
  /** Billing cycles still to come (absent in webhook payloads that omit it). */
  remainingCount?: number;
}

/** One billing cycle of a subscription, as the provider records it. */
export interface ProviderInvoice {
  id: string;
  subscriptionId: string | null;
  paymentId: string | null;
  orderId: string | null;
  status: string; // draft, issued, partially_paid, paid, cancelled, expired, deleted
  amountMinor: number;
  amountPaidMinor: number;
  currency: string;
  billingStart: Date | null;
  billingEnd: Date | null;
  paidAt: Date | null;
}

export interface ProviderRefund {
  id: string;
  paymentId: string;
  amountMinor: number;
  currency: string;
  status: 'pending' | 'processed' | 'failed';
  createdAt: Date;
}

export interface ProviderPlan {
  id: string;
  name?: string;
  period: string;
  interval: number;
  amountMinor: number;
  currency: string;
  notes: Record<string, string>;
}

export interface ProviderWebhookEvent {
  id: string;
  type: string;
  createdAt: Date;
  payment: ProviderPayment | null;
  subscription: ProviderSubscription | null;
  refund: ProviderRefund | null;
  orderId: string | null;
  /** The payload with card, contact and bank details removed; safe to store. */
  redacted: Record<string, unknown>;
}

/** Why a webhook signature check failed, without the secret, the signature or the payload. */
export interface WebhookSignatureDiagnosis {
  reason: 'missing_signature' | 'malformed_signature' | 'non_buffer_body' | 'empty_body' | 'hmac_mismatch';
  bodyLength: number | null;
  /** sha256 of the exact bytes received (first 16 hex), to compare with the payload shown in the Razorpay Dashboard. */
  bodySha256: string | null;
  signatureLength: number | null;
  signaturePrefix: string | null;
  webhookSecretFingerprint: string | null;
  /** The body was signed with the API key secret instead of the webhook secret. */
  signedWithKeySecret: boolean;
  event: { type: string | null; createdAt: string | null; ageSeconds: number | null } | null;
}

/** Which inputs, if any, a checkout signature that failed the documented formula was made from. */
export interface SubscriptionSignatureDiagnosis {
  signaturePrefix: string | null;
  keySecretFingerprint: string | null;
  signedReversed: boolean;
  signedAsInvoiceOrder: boolean;
  signedWithWebhookSecret: boolean;
}

export interface PaymentProvider {
  readonly name: string;
  readonly mode: PaymentMode;
  /** Public key for the browser checkout. Never the secret. */
  readonly publicKey: string;
  createOrder(input: { amountMinor: number; currency: string; receipt: string; notes: Record<string, string> }): Promise<{ id: string }>;
  fetchPayment(paymentId: string): Promise<ProviderPayment>;
  fetchOrderPayments(orderId: string): Promise<ProviderPayment[]>;
  capturePayment(paymentId: string, amountMinor: number, currency: string): Promise<ProviderPayment>;
  createPlan(input: { name: string; description: string; amountMinor: number; currency: string; interval: BillingInterval; notes: Record<string, string> }): Promise<{ id: string }>;
  listPlans(): Promise<ProviderPlan[]>;
  /** Read-only lookup of one plan; null when the id does not exist in this account and mode. */
  fetchPlan(id: string): Promise<ProviderPlan | null>;
  createSubscription(input: { providerPlanId: string; totalCount: number; notes: Record<string, string> }): Promise<ProviderSubscription>;
  fetchSubscription(subscriptionId: string): Promise<ProviderSubscription>;
  cancelSubscription(subscriptionId: string, atCycleEnd: boolean): Promise<ProviderSubscription>;
  /** Every invoice of a subscription (one per billing cycle), read-only. */
  fetchSubscriptionInvoices(subscriptionId: string): Promise<ProviderInvoice[]>;
  /** Checkout signature for a one-time order. */
  verifyOrderSignature(orderId: string, paymentId: string, signature: string): boolean;
  /** Checkout signature for a subscription's authorization payment. */
  verifySubscriptionSignature(subscriptionId: string, paymentId: string, signature: string): boolean;
  /** Signature over the exact raw request body. */
  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean;
  parseWebhook(rawBody: Buffer, eventIdHeader: string | undefined): ProviderWebhookEvent;
  /** Diagnostics after a failed check; never used to accept anything. */
  diagnoseWebhookSignature?(rawBody: unknown, signature: string | undefined): WebhookSignatureDiagnosis;
  diagnoseSubscriptionSignature?(subscriptionId: string, paymentId: string, signature: string, invoiceOrderId: string | null): SubscriptionSignatureDiagnosis;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly providerCode?: string,
  ) {
    super(message);
  }
}
