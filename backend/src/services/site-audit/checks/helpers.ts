import type { AffectedItem, AuditContext, Check, CheckMeta, CheckResult, UrlFact } from '../types.js';

export type Page = AuditContext['pages'][number];

export const defineCheck = (meta: CheckMeta, run: Check['run']): Check => ({ ...meta, run });

type PageVerdict = Record<string, unknown> | null | { skip: string };

/** Page 2, 3 … of a list (?page=2, /page/2/). Its title and links repeat page 1, so per-page content checks skip it. */
export const PAGINATED = /([?&](page|paged|p|pg)=\d+)|(\/page\/\d+\/?$)/i;
export const isPaginated = (url: string) => PAGINATED.test(url);

/** Indexable: fetched with 200, not noindex, not canonicalised to another URL. */
export const isIndexable = (ctx: AuditContext, p: Page) => ctx.classify(p).bucket === 'successful';

/** Runs `fn` on every audited page: details → affected, null → fine, { skip } → could not evaluate. */
export function perPage(ctx: AuditContext, fn: (p: Page) => PageVerdict): CheckResult {
  const affected: AffectedItem[] = [];
  const skipped: { url: string; reason: string }[] = [];
  for (const p of ctx.pages) {
    const v = fn(p);
    if (!v) continue;
    if ('skip' in v && typeof v.skip === 'string' && Object.keys(v).length === 1) skipped.push({ url: p.url, reason: v.skip });
    else affected.push({ url: p.url, details: v });
  }
  return { affected, skipped };
}

/**
 * Pages sharing the same (case- and space-insensitive) value, grouped. Only indexable pages compete: noindex pages
 * are skipped, and pages canonicalised to another URL are left out and listed in extra.handledByCanonical.
 */
export function duplicates(ctx: AuditContext, value: (p: Page) => string | null | undefined, field: string): CheckResult {
  const groups = new Map<string, Page[]>();
  for (const p of ctx.pages) {
    const raw = value(p)?.trim();
    if (!raw || p.html.noindex) continue;
    const k = raw.toLowerCase().replace(/\s+/g, ' ');
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(p);
  }
  const affected: AffectedItem[] = [];
  const handledByCanonical: { url: string; canonical: string; value: string | null | undefined }[] = [];
  for (const [k, group] of groups) {
    if (group.length < 2) continue;
    const real = group.filter((p) => !ctx.isCanonicalised(p));
    for (const p of group) if (ctx.isCanonicalised(p)) handledByCanonical.push({ url: p.url, canonical: p.html.canonicals[0]!, value: value(p) });
    if (real.length < 2) continue;
    for (const p of real) {
      affected.push({ url: p.url, details: { [field]: value(p), groupKey: k.slice(0, 300), groupSize: real.length } });
    }
  }
  return { affected, extra: handledByCanonical.length ? { handledByCanonical: handledByCanonical.slice(0, 500) } : undefined };
}

export const NETWORK_ERRORS = new Set(['TIMEOUT', 'DNS', 'NETWORK']);

/** Human status: "404", "TIMEOUT", "REDIRECT_LOOP". */
export const statusLabel = (u: UrlFact) => (u.errorCode && u.finalStatus === null ? u.errorCode : String(u.finalStatus ?? u.statusCode ?? u.errorCode ?? '?'));

/** Broken = 4xx/5xx after redirects, unreachable, or a redirect loop. `ignore` lists statuses that mean "bot blocked". */
export function isBroken(u: UrlFact, ignore: number[] = []): boolean {
  if (u.errorCode && (NETWORK_ERRORS.has(u.errorCode) || u.errorCode === 'REDIRECT_LOOP')) return true;
  const s = u.finalStatus ?? u.statusCode;
  return s !== null && s >= 400 && !ignore.includes(s);
}

/** A URL fact by exact or normalized form. */
export function factFor(ctx: AuditContext, url: string): UrlFact | undefined {
  return ctx.urls.get(url) ?? ctx.urls.get(ctx.resolve(url));
}

/** Pages that link (<a>) to a URL: up to `limit` sources plus the total. */
export function linkedFrom(ctx: AuditContext, url: string, limit = 10) {
  const sources = [...new Set(ctx.sourcesOf(url).filter((l) => l.kind === 'a').map((l) => l.sourceUrl))];
  return { linkedFromCount: sources.length, linkedFrom: sources.slice(0, limit) };
}

export const isHomepage = (ctx: AuditContext, url: string) => ctx.resolve(ctx.site.homepage) === url;

// Approximate glyph widths (px) of Arial at Google's ~20px title size.
const NARROW = new Set("iljtf.,;:'!|()[]{} ");
const WIDE = new Set('mwMW@%');
/** Estimated SERP pixel width of a title. */
export function estimateTitlePixels(title: string): number {
  let px = 0;
  for (const ch of title) {
    if (NARROW.has(ch)) px += 5.6;
    else if (WIDE.has(ch)) px += 16.7;
    else if (ch >= 'A' && ch <= 'Z') px += 13.3;
    else if (ch >= '0' && ch <= '9') px += 11.1;
    else px += 10.6;
  }
  return Math.round(px);
}

export const firstTitle = (p: Page) => p.html.titles.find((t) => t.length > 0) ?? null;
export const firstMeta = (p: Page) => p.html.metaDescriptions.find((t) => t.length > 0) ?? null;

/** One site-level affected row, or a pass. */
export const siteIssue = (url: string, details: Record<string, unknown>, key?: string): AffectedItem => ({ url, details, key: key ?? url });
