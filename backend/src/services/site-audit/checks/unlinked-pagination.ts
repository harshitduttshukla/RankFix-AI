import { defineCheck } from './helpers.js';
import type { AffectedItem } from '../types.js';

const PAGINATED = /([?&](page|paged|p|pg)=\d+)|(\/page\/\d+\/?$)/i;

export default defineCheck(
  {
    type: 'unlinked_pagination',
    category: 'Crawlability',
    severity: 'WARNING',
    difficulty: 'MODERATE',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'pagination pages not linked with normal links',
    passedLabel: 'Pagination pages are linked',
    explanation: {
      what: 'These paginated URLs (page 2, 3 ... of a list) are only referenced through rel="next/prev" tags or the sitemap, not by normal <a href> links.',
      why: 'Google no longer uses rel=next/prev; without real links, items on later pages can be missed.',
      fix: ['Render numbered pagination or "Next page" as plain <a href> links (not JavaScript buttons) on page 1 and every later page.'],
    },
    columns: [{ key: 'foundVia', label: 'Found via' }],
  },
  (ctx) => {
    const candidates = new Map<string, string>();
    for (const p of ctx.pages) for (const target of p.html.pagination) candidates.set(ctx.resolve(target), 'rel=next/prev');
    for (const u of ctx.urls.values()) if (u.kind === 'page' && PAGINATED.test(u.url) && !candidates.has(u.url)) candidates.set(u.url, u.inSitemap ? 'sitemap.xml' : 'URL pattern');
    const affected: AffectedItem[] = [];
    for (const [url, via] of candidates) {
      if (ctx.incoming.get(url)?.size) continue;
      const fact = ctx.urls.get(url);
      if (fact && fact.redirectChain.length) continue;
      affected.push({ url, details: { foundVia: via } });
    }
    return { affected };
  },
);
