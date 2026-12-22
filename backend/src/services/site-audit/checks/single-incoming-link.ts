import { defineCheck, isHomepage } from './helpers.js';

export default defineCheck(
  {
    type: 'single_incoming_link',
    category: 'Crawlability',
    severity: 'RECOMMENDATION',
    difficulty: 'MODERATE',
    impact: 'LOW',
    unit: 'page',
    label: 'with only one incoming internal link',
    passedLabel: 'Every page has more than one internal link pointing to it',
    explanation: {
      what: 'Only one page on your site links to each of these pages.',
      why: 'Weakly linked pages receive little internal authority and are easy for crawlers to miss.',
      fix: ['Add contextual links from two or three related pages, or include the page in a hub/category page.'],
    },
    columns: [{ key: 'linkedFrom', label: 'Only linked from', format: 'url' }],
  },
  (ctx) => ({
    affected: ctx.pages
      .filter((p) => !isHomepage(ctx, p.url) && ctx.incoming.get(p.url)?.size === 1)
      .map((p) => ({ url: p.url, details: { linkedFrom: [...ctx.incoming.get(p.url)!][0] } })),
  }),
);
