import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'viewport_missing',
    category: 'Mobile, social & technical',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'HIGH',
    unit: 'page',
    label: 'without a viewport meta tag (not mobile-friendly)',
    passedLabel: 'Pages have a viewport meta tag',
    explanation: {
      what: 'These pages have no <meta name="viewport">, so phones render them as a zoomed-out desktop page.',
      why: 'Google indexes the mobile version of your site first; pages that are not mobile-friendly rank worse on phones.',
      fix: ['Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the <head>.'],
    },
    columns: [{ key: 'problem', label: 'Problem' }],
  },
  (ctx) => perPage(ctx, (p) => (p.html.viewport ? null : { problem: 'No viewport meta tag' })),
);
