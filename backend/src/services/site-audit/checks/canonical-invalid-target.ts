import { defineCheck, factFor, perPage, statusLabel } from './helpers.js';
import { normalizeAuditUrl } from '../audit-url.js';

export default defineCheck(
  {
    type: 'canonical_bad_target',
    category: 'Canonical & indexing',
    severity: 'CRITICAL',
    difficulty: 'EASY',
    impact: 'HIGH',
    unit: 'page',
    label: 'with a canonical pointing to a broken, redirecting or other-domain URL',
    passedLabel: 'Canonical tags point to live URLs',
    explanation: {
      what: 'The canonical tag of these pages points to a URL that returns an error, redirects, or sits on another domain.',
      why: 'A canonical to a broken or redirecting URL confuses Google, which may ignore it or drop the page.',
      fix: ['Point the canonical at the final, live (200) URL of the page itself, or of the main version if it is a duplicate.'],
    },
    columns: [
      { key: 'canonical', label: 'Canonical', format: 'url' },
      { key: 'problem', label: 'Problem' },
    ],
  },
  (ctx) =>
    perPage(ctx, (p) => {
      const c = p.html.canonicals[0];
      if (!c) return null;
      const n = normalizeAuditUrl(c);
      if (!n) return { canonical: c, problem: 'Invalid URL' };
      if (n === p.url) return null;
      try {
        const host = new URL(n).hostname.replace(/^www\./, '');
        if (host !== new URL(ctx.site.origin).hostname.replace(/^www\./, '')) return { canonical: c, problem: `Points to another domain (${host})` };
      } catch {
        return { canonical: c, problem: 'Invalid URL' };
      }
      const target = ctx.urls.get(n) ?? factFor(ctx, n);
      if (!target) return { skip: `Canonical target ${n} was not crawled` };
      if (target.redirectChain.length) return { canonical: c, problem: `Redirects to ${target.finalUrl}` };
      const s = target.finalStatus ?? target.statusCode;
      if (target.errorCode === 'ROBOTS_BLOCKED') return { canonical: c, problem: 'Blocked by robots.txt' };
      if (s === null || s >= 400) return { canonical: c, problem: `Returns ${statusLabel(target)}` };
      return null;
    }),
);
