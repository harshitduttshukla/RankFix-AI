import Razorpay from 'razorpay';
import type { BillingInterval, PaymentMode } from '@prisma/client';
import { createHash } from 'node:crypto';
import { hmacSha256Hex, redactPayload, secretFingerprint, signatureMatches, signaturePrefix } from './hmac.js';
import { ProviderError, type PaymentProvider, type ProviderPayment, type ProviderPlan, type ProviderInvoice, type ProviderRefund, type ProviderSubscription, type ProviderWebhookEvent, type SubscriptionSignatureDiagnosis, type WebhookSignatureDiagnosis } from './types.js';

/* Razorpay entities as the API returns them (only the fields we read). Timestamps are Unix seconds. */
interface RzpPayment { id: string; order_id?: string | null; invoice_id?: string | null; amount: number | string; currency: string; status: string; method?: string | null; amount_refunded?: number | string | null; error_description?: string | null; created_at: number }
interface RzpSubscription { id: string; plan_id: string; status: string; current_start?: number | null; current_end?: number | null; paid_count?: number | null; remaining_count?: number | null; notes?: Record<string, string> | unknown[] | null }
interface RzpInvoice { id: string; subscription_id?: string | null; payment_id?: string | null; order_id?: string | null; status: string; amount: number | string; amount_paid?: number | string | null; currency: string; billing_start?: number | null; billing_end?: number | null; paid_at?: number | null }
interface RzpRefund { id: string; payment_id: string; amount: number | string; currency: string; status: string; created_at: number }
interface RzpPlan { id: string; period: string; interval: number; item: { name?: string; amount: number | string; currency: string }; notes?: Record<string, string> | unknown[] | null }
const mapPlan = (p: RzpPlan): ProviderPlan => ({ id: p.id, name: p.item.name, period: p.period, interval: Number(p.interval), amountMinor: Number(p.item.amount), currency: p.item.currency, notes: notesOf(p.notes) });

const toDate = (s?: number | null) => (s ? new Date(s * 1000) : null);
const notesOf = (n: unknown): Record<string, string> => (n && typeof n === 'object' && !Array.isArray(n) ? (n as Record<string, string>) : {});
const STATUSES = new Set(['created', 'authorized', 'captured', 'refunded', 'failed']);

export const mapPayment = (p: RzpPayment): ProviderPayment => ({
  id: p.id,
  orderId: p.order_id ?? null,
  invoiceId: p.invoice_id ?? null,
  amountMinor: Number(p.amount),
  currency: p.currency,
  status: (STATUSES.has(p.status) ? p.status : 'failed') as ProviderPayment['status'],
  method: p.method ?? null,
  amountRefundedMinor: Number(p.amount_refunded ?? 0),
  errorDescription: p.error_description ?? null,
  createdAt: toDate(p.created_at) ?? new Date(),
});

export const mapSubscription = (s: RzpSubscription): ProviderSubscription => ({
  id: s.id,
  planId: s.plan_id,
  status: s.status,
  currentStart: toDate(s.current_start),
  currentEnd: toDate(s.current_end),
  notes: notesOf(s.notes),
  ...(typeof s.paid_count === 'number' ? { paidCount: s.paid_count } : {}),
  ...(typeof s.remaining_count === 'number' ? { remainingCount: s.remaining_count } : {}),
});

const mapInvoice = (i: RzpInvoice): ProviderInvoice => ({
  id: i.id,
  subscriptionId: i.subscription_id ?? null,
  paymentId: i.payment_id ?? null,
  orderId: i.order_id ?? null,
  status: i.status,
  amountMinor: Number(i.amount),
  amountPaidMinor: Number(i.amount_paid ?? 0),
  currency: i.currency,
  billingStart: toDate(i.billing_start),
  billingEnd: toDate(i.billing_end),
  paidAt: toDate(i.paid_at),
});

const mapRefund = (r: RzpRefund): ProviderRefund => ({
  id: r.id,
  paymentId: r.payment_id,
  amountMinor: Number(r.amount),
  currency: r.currency,
  status: (['pending', 'processed', 'failed'].includes(r.status) ? r.status : 'pending') as ProviderRefund['status'],
  createdAt: toDate(r.created_at) ?? new Date(),
});

/** Error text from the SDK, without request details. */
function wrap(err: unknown): never {
  const e = err as { statusCode?: number; error?: { code?: string; description?: string } };
  throw new ProviderError(e?.error?.description ?? 'Payment provider request failed', e?.statusCode, e?.error?.code);
}

export class RazorpayProvider implements PaymentProvider {
  readonly name = 'razorpay';
  private readonly client: Razorpay;

  constructor(
    private readonly keyId: string,
    private readonly keySecret: string,
    private readonly webhookSecret: string,
    readonly mode: PaymentMode,
  ) {
    this.client = new Razorpay({ key_id: keyId, key_secret: keySecret });
  }

  get publicKey() {
    return this.keyId;
  }

  async createOrder(input: { amountMinor: number; currency: string; receipt: string; notes: Record<string, string> }) {
    try {
      const o = await this.client.orders.create({ amount: input.amountMinor, currency: input.currency, receipt: input.receipt, notes: input.notes });
      return { id: o.id };
    } catch (err) {
      wrap(err);
    }
  }

  async fetchPayment(paymentId: string) {
    try {
      return mapPayment((await this.client.payments.fetch(paymentId)) as unknown as RzpPayment);
    } catch (err) {
      wrap(err);
    }
  }

  async fetchOrderPayments(orderId: string) {
    try {
      const res = (await this.client.orders.fetchPayments(orderId)) as unknown as { items: RzpPayment[] };
      return res.items.map(mapPayment);
    } catch (err) {
      wrap(err);
    }
  }

  async capturePayment(paymentId: string, amountMinor: number, currency: string) {
    try {
      return mapPayment((await this.client.payments.capture(paymentId, amountMinor, currency)) as unknown as RzpPayment);
    } catch (err) {
      wrap(err);
    }
  }

  async createPlan(input: { name: string; description: string; amountMinor: number; currency: string; interval: BillingInterval; notes: Record<string, string> }) {
    try {
      const p = await this.client.plans.create({
        period: input.interval === 'YEAR' ? 'yearly' : 'monthly',
        interval: 1,
        item: { name: input.name, description: input.description, amount: input.amountMinor, currency: input.currency },
        notes: input.notes,
      });
      return { id: p.id };
    } catch (err) {
      wrap(err);
    }
  }

  async fetchPlan(id: string): Promise<ProviderPlan | null> {
    try {
      return mapPlan((await this.client.plans.fetch(id)) as unknown as RzpPlan);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 400 || status === 404) return null; // Razorpay answers 400 "The id provided does not exist"
      wrap(err);
    }
  }

  async listPlans(): Promise<ProviderPlan[]> {
    const out: ProviderPlan[] = [];
    try {
      for (let skip = 0; ; skip += 100) {
        const page = (await this.client.plans.all({ count: 100, skip })) as unknown as { items: RzpPlan[] };
        out.push(...page.items.map(mapPlan));
        if (page.items.length < 100) return out;
      }
    } catch (err) {
      wrap(err);
    }
  }

  async createSubscription(input: { providerPlanId: string; totalCount: number; notes: Record<string, string> }) {
    try {
      const s = await this.client.subscriptions.create({ plan_id: input.providerPlanId, total_count: input.totalCount, customer_notify: 1, notes: input.notes });
      return mapSubscription(s as unknown as RzpSubscription);
    } catch (err) {
      wrap(err);
    }
  }

  async fetchSubscription(subscriptionId: string) {
    try {
      return mapSubscription((await this.client.subscriptions.fetch(subscriptionId)) as unknown as RzpSubscription);
    } catch (err) {
      wrap(err);
    }
  }

  async cancelSubscription(subscriptionId: string, atCycleEnd: boolean) {
    try {
      return mapSubscription((await this.client.subscriptions.cancel(subscriptionId, atCycleEnd)) as unknown as RzpSubscription);
    } catch (err) {
      wrap(err);
    }
  }

  async fetchSubscriptionInvoices(subscriptionId: string): Promise<ProviderInvoice[]> {
    const out: ProviderInvoice[] = [];
    try {
      for (let skip = 0; ; skip += 100) {
        const page = (await this.client.invoices.all({ subscription_id: subscriptionId, count: 100, skip } as Parameters<Razorpay['invoices']['all']>[0])) as unknown as { items: RzpInvoice[] };
        out.push(...page.items.map(mapInvoice));
        if (page.items.length < 100) return out;
      }
    } catch (err) {
      wrap(err);
    }
  }

  // Formulas from Razorpay's docs: order = hmac(order_id|payment_id, key_secret); subscription = hmac(payment_id|subscription_id, key_secret).
  verifyOrderSignature(orderId: string, paymentId: string, signature: string) {
    return signatureMatches(hmacSha256Hex(this.keySecret, `${orderId}|${paymentId}`), signature);
  }

  verifySubscriptionSignature(subscriptionId: string, paymentId: string, signature: string) {
    return signatureMatches(hmacSha256Hex(this.keySecret, `${paymentId}|${subscriptionId}`), signature);
  }

  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined) {
    return signatureMatches(hmacSha256Hex(this.webhookSecret, rawBody), signature);
  }

  parseWebhook(rawBody: Buffer, eventIdHeader: string | undefined): ProviderWebhookEvent {
    return parseRazorpayWebhook(rawBody, eventIdHeader);
  }

  diagnoseWebhookSignature(rawBody: unknown, signature: string | undefined): WebhookSignatureDiagnosis {
    const isBuffer = Buffer.isBuffer(rawBody);
    const body = isBuffer ? (rawBody as Buffer) : null;
    const wellFormed = typeof signature === 'string' && /^[0-9a-f]{64}$/i.test(signature);
    let event: WebhookSignatureDiagnosis['event'] = null;
    if (body?.length) {
      try {
        const parsed = JSON.parse(body.toString('utf8')) as { event?: unknown; created_at?: unknown };
        const created = typeof parsed.created_at === 'number' ? new Date(parsed.created_at * 1000) : null;
        event = { type: typeof parsed.event === 'string' ? parsed.event.slice(0, 60) : null, createdAt: created?.toISOString() ?? null, ageSeconds: created ? Math.round((Date.now() - created.getTime()) / 1000) : null };
      } catch {
        event = null;
      }
    }
    return {
      reason: !signature ? 'missing_signature' : !wellFormed ? 'malformed_signature' : !isBuffer ? 'non_buffer_body' : !body!.length ? 'empty_body' : 'hmac_mismatch',
      bodyLength: body?.length ?? null,
      bodySha256: body ? createHash('sha256').update(body).digest('hex').slice(0, 16) : null,
      signatureLength: typeof signature === 'string' ? signature.length : null,
      signaturePrefix: wellFormed ? signaturePrefix(signature) : null,
      webhookSecretFingerprint: secretFingerprint(this.webhookSecret),
      signedWithKeySecret: Boolean(body && wellFormed && signatureMatches(hmacSha256Hex(this.keySecret, body), signature)),
      event,
    };
  }

  diagnoseSubscriptionSignature(subscriptionId: string, paymentId: string, signature: string, invoiceOrderId: string | null): SubscriptionSignatureDiagnosis {
    return {
      signaturePrefix: signaturePrefix(signature),
      keySecretFingerprint: secretFingerprint(this.keySecret),
      signedReversed: signatureMatches(hmacSha256Hex(this.keySecret, `${subscriptionId}|${paymentId}`), signature),
      signedAsInvoiceOrder: Boolean(invoiceOrderId && this.verifyOrderSignature(invoiceOrderId, paymentId, signature)),
      signedWithWebhookSecret: signatureMatches(hmacSha256Hex(this.webhookSecret, `${paymentId}|${subscriptionId}`), signature),
    };
  }
}

/** Shared by the real provider and tests. Throws on a body that isn't a Razorpay event. */
export function parseRazorpayWebhook(rawBody: Buffer, eventIdHeader: string | undefined): ProviderWebhookEvent {
  const body = JSON.parse(rawBody.toString('utf8')) as { event?: string; created_at?: number; payload?: Record<string, { entity?: unknown }> };
  if (typeof body.event !== 'string' || !body.payload) throw new ProviderError('Not a Razorpay webhook event');
  const pl = body.payload;
  const payment = pl.payment?.entity ? mapPayment(pl.payment.entity as RzpPayment) : null;
  const order = pl.order?.entity as { id?: string } | undefined;
  return {
    // Razorpay sends a unique x-razorpay-event-id per event (kept across its retries). Fall back to a body hash.
    id: eventIdHeader || `body:${hmacSha256Hex('event-id', rawBody)}`,
    type: body.event,
    createdAt: toDate(body.created_at) ?? new Date(),
    payment,
    subscription: pl.subscription?.entity ? mapSubscription(pl.subscription.entity as RzpSubscription) : null,
    refund: pl.refund?.entity ? mapRefund(pl.refund.entity as RzpRefund) : null,
    orderId: order?.id ?? payment?.orderId ?? null,
    redacted: redactPayload(body) as Record<string, unknown>,
  };
}
