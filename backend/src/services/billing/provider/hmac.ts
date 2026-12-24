import { createHmac, timingSafeEqual } from 'node:crypto';

export const hmacSha256Hex = (secret: string, message: string | Buffer) => createHmac('sha256', secret).update(message).digest('hex');

/** Constant-time comparison of a hex signature; false for anything malformed. */
export function signatureMatches(expectedHex: string, received: string | undefined | null) {
  if (typeof received !== 'string' || !/^[0-9a-f]+$/i.test(received)) return false;
  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(received.toLowerCase(), 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

const SENSITIVE_KEYS = new Set([
  'card', 'email', 'contact', 'vpa', 'bank', 'wallet', 'upi', 'token', 'acquirer_data', 'customer_details',
  'billing_address', 'shipping_address', 'card_id', 'emi', 'tokens', 'bank_account', 'customer_id',
]);

/** Deep copy without card, contact, bank or UPI details. Our own `notes` are kept. */
export function redactPayload<T>(value: T): T {
  if (Array.isArray(value)) return value.map(redactPayload) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = SENSITIVE_KEYS.has(k) ? '[redacted]' : redactPayload(v);
    return out as T;
  }
  return value;
}
