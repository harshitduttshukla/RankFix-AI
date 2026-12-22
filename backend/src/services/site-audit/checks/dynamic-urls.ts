import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'dynamic_urls',
    category: 'URLs',
    severity: 'RECOMMENDATION',
    difficulty: 'MODERATE',
    impact: 'LOW',
    unit: 'page',
    label: 'indexable pages with dynamic URLs (query parameters)',
    passedLabel: 'Indexable pages use static URLs',
    explanation: {
      what: 'These indexable pages are reached through URLs with query parameters (?id=123).',
      why: 'Parameter URLs are less descriptive and easily multiply into duplicates.',
      fix: ['Give pages that should rank a static, descriptive path.', 'Canonicalise parameter variants to the clean URL.'],
    },
    columns: [{ key: 'query', label: 'Query string' }],
  },
  (ctx) =>
    perPage(ctx, (p) => {
      const q = new URL(p.url).search;
      return q && ctx.classify(p).bucket === 'successful' ? { query: q } : null;
    }),
);
