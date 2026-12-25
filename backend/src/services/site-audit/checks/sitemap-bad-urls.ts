import { defineCheck, statusLabel } from './helpers.js';
import type { AffectedItem } from '../types.js';

export default defineCheck(
  {
    type: 'sitemap_bad_urls',
    category: 'Site & security',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'url',
    label: 'in the sitemap that are broken, redirected, blocked, noindex or non-canonical',
    passedLabel: 'Sitemap lists only live, indexable, canonical URLs',
    explanation: {
      what: 'Your sitemap lists URLs that should not be there: they return errors, redirect, are blocked, are noindex or point their canonical elsewhere.',
      why: 'A sitemap should only contain the final URLs you want indexed. Bad entries waste crawl budget and make Google trust the sitemap less.',
      fix: ['Remove these URLs from the sitemap, or replace redirected ones with their final URL.', 'Most sitemap generators can exclude noindex and redirected pages automatically.'],
    },
    columns: [{ key: 'reason', label: 'Problem' }],
  },
  (ctx) => {
    const affected: AffectedItem[] = [];
    for (const u of ctx.urls.values()) {
      if (u.kind !== 'page' || !u.inSitemap) continue;
      const reasons: string[] = [];
      const { bucket, reasons: blocked } = ctx.classify(u);
      if (bucket === 'broken') reasons.push(`Broken (${statusLabel(u)})`);
      if (bucket === 'redirected') reasons.push(`Redirects to ${u.finalUrl}`);
      if (blocked.includes('robots_txt')) reasons.push('Blocked by robots.txt');
      if (blocked.includes('meta_robots') || blocked.includes('x_robots_tag')) reasons.push('noindex');
      if (blocked.includes('canonicalised')) reasons.push(`Canonical points to ${u.html?.canonicals[0]}`);
      if (blocked.includes('non_html')) reasons.push('Not an HTML page');
      if (reasons.length) affected.push({ url: u.url, details: { reason: reasons.join('; ') } });
    }
    return {
      affected,
      note: ctx.site.limits.pageLimitReached
        ? `Sitemap URLs beyond the page limit were only status-checked (noindex and canonical not read)${ctx.site.limits.urlChecksCapped ? '; some were not checked at all (link-check limit)' : ''}.`
        : undefined,
    };
  },
);
