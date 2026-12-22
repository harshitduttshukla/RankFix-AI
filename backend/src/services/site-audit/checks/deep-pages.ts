import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'deep_pages',
    category: 'Crawlability',
    severity: 'RECOMMENDATION',
    difficulty: 'HARD',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'more than 4 clicks away from the homepage',
    passedLabel: 'All pages are within 4 clicks of the homepage',
    explanation: {
      what: 'Reaching these pages from the homepage takes more than 4 clicks.',
      why: 'Deep pages get crawled less often and receive less internal authority.',
      fix: ['Link important deep pages from the homepage, main navigation or category pages.', 'Add breadcrumbs and "related posts" links to flatten the structure.'],
    },
    columns: [{ key: 'depth', label: 'Clicks from homepage', format: 'number' }],
  },
  (ctx) =>
    perPage(ctx, (p) => {
      const d = ctx.depth.get(p.url);
      if (d === undefined) return { skip: 'Not reachable through links from the homepage' };
      return d > ctx.t.maxClickDepth ? { depth: d } : null;
    }),
);
