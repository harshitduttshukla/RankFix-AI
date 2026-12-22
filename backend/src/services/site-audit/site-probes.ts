import { connect } from 'node:tls';
import { FetchError, resolvePublic, safeFetch, type NetworkPolicy } from '../crawler/safe-fetch.js';
import type { ProbeResult, SiteFacts } from './types.js';

interface ProbeOpts {
  userAgent: string;
  timeoutMs: number;
  policy?: NetworkPolicy;
}

/** GET a URL following redirects anywhere; never throws. */
export async function probe(url: string, opts: ProbeOpts): Promise<ProbeResult> {
  try {
    const res = await safeFetch(url, { userAgent: opts.userAgent, timeoutMs: opts.timeoutMs, maxBytes: 2 * 1024 * 1024, maxRedirects: 10, policy: opts.policy });
    return { url, status: res.status, firstHopStatus: res.hops[0]?.status ?? null, finalUrl: res.finalUrl, error: null };
  } catch (err) {
    const fe = err instanceof FetchError ? err : null;
    return {
      url,
      status: null,
      firstHopStatus: fe?.details?.hops?.[0]?.status ?? null,
      finalUrl: fe?.details?.location ?? null,
      error: fe ? fe.code : (err as Error).message.slice(0, 200),
    };
  }
}

/** www.example.com ⇄ example.com */
export function alternateHostUrl(origin: string): string {
  const u = new URL(origin);
  u.hostname = u.hostname.startsWith('www.') ? u.hostname.slice(4) : `www.${u.hostname}`;
  return `${u.protocol}//${u.host}/`;
}

/** Reads the TLS certificate (SSRF-safe: connects to the validated IP, with SNI). Never throws. */
export async function checkSsl(origin: string, opts: { timeoutMs: number; policy?: NetworkPolicy }): Promise<NonNullable<SiteFacts['ssl']>> {
  const u = new URL(origin);
  if (u.protocol !== 'https:') return { checked: false, valid: null, error: 'Not HTTPS', validTo: null, daysLeft: null };
  let address: string;
  try {
    address = (await resolvePublic(u.hostname, opts.policy))[0]!.address;
  } catch (err) {
    return { checked: false, valid: null, error: (err as Error).message, validTo: null, daysLeft: null };
  }
  return new Promise((resolve) => {
    const socket = connect({ host: address, port: Number(u.port || 443), servername: u.hostname, rejectUnauthorized: false, timeout: opts.timeoutMs });
    const done = (r: NonNullable<SiteFacts['ssl']>) => {
      socket.destroy();
      resolve(r);
    };
    socket.once('secureConnect', () => {
      const cert = socket.getPeerCertificate();
      const validTo = cert?.valid_to ? new Date(cert.valid_to) : null;
      const daysLeft = validTo ? Math.floor((validTo.getTime() - Date.now()) / 86_400_000) : null;
      const authError = socket.authorized ? null : String(socket.authorizationError ?? 'Untrusted certificate');
      done({ checked: true, valid: socket.authorized, error: authError, validTo: validTo?.toISOString() ?? null, daysLeft });
    });
    socket.once('timeout', () => done({ checked: false, valid: null, error: 'TLS handshake timed out', validTo: null, daysLeft: null }));
    socket.once('error', (err) => done({ checked: true, valid: false, error: err.message, validTo: null, daysLeft: null }));
  });
}
