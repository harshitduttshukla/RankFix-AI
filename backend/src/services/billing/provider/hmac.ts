import { createHmac, timingSafeEqual } from 'node:crypto';

export const hmacSha256Hex = (secret: string, message: string | Buffer) => createHmac('sha256', secret).update(message).digest('hex');

/** Constant-time comparison of a hex HMAC-SHA256 signature: exactly 64 hex characters, otherwise false. */
export function signatureMatches(expectedHex: string, received: string | undefined | null) {
  // Exact format first: Buffer.from(hex) silently drops a trailing odd character, so length alone is not enough.
  if (typeof received !== 'string' || !/^[0-9a-f]{64}$/i.test(received) || !/^[0-9a-f]{64}$/i.test(expectedHex)) return false;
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

/**
 * Short, non-reversible identifier of a secret for diagnostics: compare the value a server uses with the value you
 * expect without either being shown. Never log a secret itself.
 */
export const secretFingerprint = (secret: string | undefined | null) => (secret ? createHmac('sha256', 'rankfix-secret-fingerprint').update(secret).digest('hex').slice(0, 10) : null);

/** The first 8 hex characters of a signature (of 64): enough to compare against a recomputation, useless to forge. */
export const signaturePrefix = (signature: string | undefined | null) => (typeof signature === 'string' && signature.length >= 8 ? signature.slice(0, 8) : null);
