import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'structured_data_missing',
    category: 'Mobile, social & technical',
    severity: 'RECOMMENDATION',
    difficulty: 'MODERATE',
    impact: 'LOW',
    unit: 'page',
    label: 'without structured data (JSON-LD)',
    passedLabel: 'Pages include structured data',
    explanation: {
      what: 'These pages contain no JSON-LD structured data (schema.org).',
      why: 'Structured data makes pages eligible for rich results (stars, FAQ, breadcrumbs, articles) that stand out in Google.',
      fix: ['Add JSON-LD for the page type: Article for posts, Product for products, Organization on the homepage, BreadcrumbList everywhere.'],
    },
    columns: [{ key: 'problem', label: 'Problem' }],
  },
  (ctx) => perPage(ctx, (p) => (p.html.jsonLdValid || p.html.jsonLdInvalid ? null : { problem: 'No JSON-LD found' })),
);
