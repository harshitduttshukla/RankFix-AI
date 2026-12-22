import { defineCheck, isHomepage } from './helpers.js';

export default defineCheck(
  {
    type: 'orphan_pages',
    category: 'Crawlability',
    severity: 'WARNING',
    difficulty: 'MODERATE',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'in the sitemap but not linked from any crawled page (orphan pages)',
    passedLabel: 'No orphan pages',
    explanation: {
      what: 'These pages are listed in your sitemap, but none of the pages we crawled links to them.',
      why: 'Pages without internal links get little authority and are crawled rarely; they tend to rank poorly.',
      fix: ['Link to each page from related articles, category pages or navigation.', 'If the page is obsolete, remove it from the sitemap (and redirect or delete it).'],
    },
    columns: [{ key: 'note', label: 'Found via' }],
  },
  (ctx) => ({
    affected: ctx.pages
      .filter((p) => p.inSitemap && !isHomepage(ctx, p.url) && !(ctx.incoming.get(p.url)?.size ?? 0))
      .map((p) => ({ url: p.url, details: { note: 'sitemap.xml only' } })),
    note: ctx.site.limits.pageLimitReached ? 'The crawl stopped at the page limit, so some links to these pages may not have been seen.' : undefined,
  }),
);
