import { defineCheck, linkedFrom } from './helpers.js';
import type { AffectedItem } from '../types.js';

export default defineCheck(
  {
    type: 'blocked_pages_linked',
    category: 'Crawlability',
    severity: 'WARNING',
    difficulty: 'MODERATE',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'blocked from indexing but linked internally or listed in the sitemap (likely a mistake)',
    passedLabel: 'No noindex pages are promoted by internal links or the sitemap',
    explanation: {
      what: 'These pages are marked noindex, yet your site keeps pointing search engines at them through internal links or the sitemap.',
      why: 'Mixed signals: you ask Google to crawl a page and in the same breath not to index it. Often a template or plugin set noindex by accident.',
      fix: [
        'If the page should rank, remove the noindex.',
        'If it really should stay out of search, remove it from the sitemap and reduce internal links to it.',
      ],
    },
    columns: [
      { key: 'blockedBy', label: 'Blocked by' },
      { key: 'inSitemap', label: 'In sitemap' },
      { key: 'linkedFromCount', label: 'Linking pages', format: 'number' },
    ],
  },
  (ctx) => {
    const affected: AffectedItem[] = [];
    for (const p of ctx.pages) {
      if (!p.html.noindex) continue;
      const links = ctx.incoming.get(p.url)?.size ?? 0;
      if (!links && !p.inSitemap) continue;
      affected.push({
        url: p.url,
        details: { blockedBy: [p.html.metaNoindex && 'Meta robots', p.html.headerNoindex && 'X-Robots-Tag'].filter(Boolean).join(', '), inSitemap: p.inSitemap ? 'Yes' : 'No', linkedFromCount: links, linkedFrom: linkedFrom(ctx, p.url).linkedFrom },
      });
    }
    return { affected };
  },
);
