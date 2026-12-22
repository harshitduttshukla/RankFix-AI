import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'canonical_missing',
    category: 'Canonical & indexing',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'without a canonical tag',
    passedLabel: 'Canonical tags are present',
    explanation: {
      what: 'These pages have no <link rel="canonical">.',
      why: 'The canonical tells Google which URL is the main version when the same page is reachable through several URLs (parameters, http/https, trailing slash).',
      fix: ['Add <link rel="canonical" href="https://yourdomain/the-page"> in the <head>, pointing at the page\'s own clean URL. Most SEO plugins do this automatically.'],
    },
    columns: [{ key: 'problem', label: 'Problem' }],
  },
  (ctx) => perPage(ctx, (p) => (p.html.canonicals.length ? null : { problem: 'No canonical tag' })),
);
