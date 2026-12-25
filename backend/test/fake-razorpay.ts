import type { BillingInterval, PaymentMode } from '@prisma/client';
import { hmacSha256Hex } from '../src/services/billing/provider/hmac.js';
import { RazorpayProvider } from '../src/services/billing/provider/razorpay.provider.js';
import type { PaymentProvider, ProviderInvoice, ProviderPayment, ProviderPlan, ProviderSubscription } from '../src/services/billing/provider/types.js';

export const TEST_KEY_ID = 'rzp_test_fakekey123';
export const TEST_KEY_SECRET = 'test_key_secret_123456';
export const TEST_WEBHOOK_SECRET = 'test_webhook_secret_123456';

/**
 * In-memory stand-in for Razorpay. Signature checks and webhook parsing are the real implementation (same secrets),
 * only the HTTP calls are replaced. No network, no money.
 */
export class FakeRazorpay implements PaymentProvider {
  readonly name = 'razorpay';
  mode: PaymentMode = 'TEST';
  readonly publicKey = TEST_KEY_ID;
  private readonly real = new RazorpayProvider(TEST_KEY_ID, TEST_KEY_SECRET, TEST_WEBHOOK_SECRET, 'TEST');
  private seq = 0;
  orders = new Map<string, { amountMinor: number; currency: string; receipt: string }>();
  payments = new Map<string, ProviderPayment>();
  subscriptions = new Map<string, ProviderSubscription>();
  plans: ProviderPlan[] = [];
  invoices: ProviderInvoice[] = [];
  /** Provider calls, to check pacing and that nothing was created or charged. */
  calls: string[] = [];
  /** Set to make the next provider read fail (e.g. 429). */
  failNext: Error | null = null;
  cancelled: { id: string; atCycleEnd: boolean }[] = [];
  captures: string[] = [];

  private id(prefix: string) {
    return `${prefix}_${String(++this.seq).padStart(14, '0')}`;
  }

  async createOrder(input: { amountMinor: number; currency: string; receipt: string }) {
    const id = this.id('order');
    this.orders.set(id, input);
    return { id };
  }
  async fetchPayment(paymentId: string) {
    this.calls.push(`fetchPayment:${paymentId}`);
    const p = this.payments.get(paymentId);
    if (!p) throw new Error('payment not found');
    return { ...p };
  }
  async fetchOrderPayments(orderId: string) {
    return [...this.payments.values()].filter((p) => p.orderId === orderId);
  }
  async capturePayment(paymentId: string) {
    const p = this.payments.get(paymentId)!;
    this.captures.push(paymentId);
    const captured = { ...p, status: 'captured' as const };
    this.payments.set(paymentId, captured);
    return captured;
  }
  async createPlan(input: { amountMinor: number; currency: string; interval: BillingInterval; notes: Record<string, string> }) {
    const id = this.id('plan');
    this.plans.push({ id, period: input.interval === 'YEAR' ? 'yearly' : 'monthly', interval: 1, amountMinor: input.amountMinor, currency: input.currency, notes: input.notes });
    return { id };
  }
  async listPlans() {
    return this.plans;
  }
  async fetchPlan(id: string) {
    return this.plans.find((p) => p.id === id) ?? null;
  }
  async createSubscription(input: { providerPlanId: string; notes: Record<string, string> }) {
    const s: ProviderSubscription = { id: this.id('sub'), planId: input.providerPlanId, status: 'created', currentStart: null, currentEnd: null, notes: input.notes, paidCount: 0 };
    this.subscriptions.set(s.id, s);
    return s;
  }
  async fetchSubscription(id: string) {
    this.calls.push(`fetchSubscription:${id}`);
    if (this.failNext) {
      const e = this.failNext;
      this.failNext = null;
      throw e;
    }
    return { ...this.subscriptions.get(id)! };
  }
  async fetchSubscriptionInvoices(id: string) {
    this.calls.push(`fetchSubscriptionInvoices:${id}`);
    return this.invoices.filter((i) => i.subscriptionId === id).map((i) => ({ ...i }));
  }
  /** Errors the next cancel calls throw, in order (Razorpay refusals, outages). */
  cancelFailures: Error[] = [];
  /** Make the next cancel answer for another subscription id. */
  cancelAnswersFor: string | null = null;
  async cancelSubscription(id: string, atCycleEnd: boolean) {
    this.calls.push(`cancelSubscription:${id}:${atCycleEnd}`);
    const failure = this.cancelFailures.shift();
    if (failure) throw failure;
    this.cancelled.push({ id, atCycleEnd });
    const s = this.subscriptions.get(id)!;
    // Razorpay documents that a cycle-end cancel becomes `cancelled` only when the cycle ends; until then it stays as it
    // was (`active` in Test Mode).
    if (!atCycleEnd) this.subscriptions.set(id, { ...s, status: 'cancelled' });
    const answer = { ...s, status: atCycleEnd ? s.status : 'cancelled' };
    if (this.cancelAnswersFor) {
      answer.id = this.cancelAnswersFor;
      this.cancelAnswersFor = null;
    }
    return answer;
  }
  verifyOrderSignature(orderId: string, paymentId: string, signature: string) {
    return this.real.verifyOrderSignature(orderId, paymentId, signature);
  }
  verifySubscriptionSignature(subscriptionId: string, paymentId: string, signature: string) {
    return this.real.verifySubscriptionSignature(subscriptionId, paymentId, signature);
  }
  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined) {
    return this.real.verifyWebhookSignature(rawBody, signature);
  }
  parseWebhook(rawBody: Buffer, eventId: string | undefined) {
    return this.real.parseWebhook(rawBody, eventId);
  }
  diagnoseWebhookSignature(rawBody: unknown, signature: string | undefined) {
    return this.real.diagnoseWebhookSignature(rawBody, signature);
  }
  diagnoseSubscriptionSignature(subscriptionId: string, paymentId: string, signature: string, invoiceOrderId: string | null) {
    return this.real.diagnoseSubscriptionSignature(subscriptionId, paymentId, signature, invoiceOrderId);
  }

  // ── helpers for tests ──
  /**
   * What Razorpay records when it collects a subscription charge: a paid invoice for the cycle, its captured payment,
   * and the subscription's paid count and current period. No webhook, no checkout callback.
   */
  chargeSubscription(subscriptionId: string, opts: { amountMinor: number; start: Date; end: Date; currency?: string; payment?: Partial<ProviderPayment>; invoiceAmountMinor?: number }) {
    const invoiceId = this.id('inv');
    const payment = this.addPayment({ amountMinor: opts.amountMinor, currency: opts.currency ?? 'INR', invoiceId, orderId: this.id('order'), createdAt: opts.start, ...opts.payment });
    this.invoices.push({
      id: invoiceId, subscriptionId, paymentId: payment.id, orderId: payment.orderId, status: 'paid', amountMinor: opts.invoiceAmountMinor ?? opts.amountMinor,
      amountPaidMinor: opts.invoiceAmountMinor ?? opts.amountMinor, currency: opts.currency ?? 'INR', billingStart: opts.start, billingEnd: opts.end, paidAt: opts.start,
    });
    const s = this.subscriptions.get(subscriptionId)!;
    this.subscriptions.set(subscriptionId, { ...s, status: 'active', currentStart: opts.start, currentEnd: opts.end, paidCount: (s.paidCount ?? 0) + 1 });
    return { invoiceId, payment };
  }

  addPayment(p: Partial<ProviderPayment> & { orderId?: string | null; amountMinor: number }) {
    const payment: ProviderPayment = { id: this.id('pay'), invoiceId: null, currency: 'INR', status: 'captured', method: 'upi', amountRefundedMinor: 0, errorDescription: null, createdAt: new Date(), orderId: null, ...p };
    this.payments.set(payment.id, payment);
    return payment;
  }
}

export const orderSignature = (orderId: string, paymentId: string) => hmacSha256Hex(TEST_KEY_SECRET, `${orderId}|${paymentId}`);
export const subscriptionSignature = (subscriptionId: string, paymentId: string) => hmacSha256Hex(TEST_KEY_SECRET, `${paymentId}|${subscriptionId}`);
export const webhookSignature = (raw: string) => hmacSha256Hex(TEST_WEBHOOK_SECRET, raw);

const secs = (d: Date | null | undefined) => (d ? Math.floor(d.getTime() / 1000) : null);

/** A Razorpay-shaped webhook body (Unix-second timestamps, entities under payload.<name>.entity). */
export function webhookBody(event: string, opts: { createdAt?: Date; payment?: ProviderPayment; subscription?: ProviderSubscription; refund?: { id: string; paymentId: string; amountMinor: number; status: string }; order?: { id: string } }) {
  const payload: Record<string, { entity: unknown }> = {};
  if (opts.payment) {
    const p = opts.payment;
    payload.payment = { entity: { id: p.id, entity: 'payment', order_id: p.orderId, invoice_id: p.invoiceId, amount: p.amountMinor, currency: p.currency, status: p.status, method: p.method, amount_refunded: p.amountRefundedMinor, error_description: p.errorDescription, created_at: secs(p.createdAt), email: 'buyer@example.com', contact: '+919999999999', card: { last4: '1111' } } };
  }
  if (opts.subscription) {
    const s = opts.subscription;
    payload.subscription = { entity: { id: s.id, entity: 'subscription', plan_id: s.planId, status: s.status, current_start: secs(s.currentStart), current_end: secs(s.currentEnd), notes: s.notes } };
  }
  if (opts.refund) payload.refund = { entity: { id: opts.refund.id, entity: 'refund', payment_id: opts.refund.paymentId, amount: opts.refund.amountMinor, currency: 'INR', status: opts.refund.status, created_at: secs(new Date()) } };
  if (opts.order) payload.order = { entity: { id: opts.order.id, entity: 'order' } };
  return JSON.stringify({ entity: 'event', account_id: 'acc_test', event, contains: Object.keys(payload), payload, created_at: secs(opts.createdAt ?? new Date()) });
}
