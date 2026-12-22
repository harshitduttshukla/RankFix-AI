import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'canonical_multiple',
    category: 'Canonical & indexing',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'with more than one canonical tag',
    passedLabel: 'No pages have multiple canonical tags',
    explanation: {
      what: 'These pages declare two or more canonical tags.',
      why: 'With conflicting canonicals Google ignores all of them.',
      fix: ['Keep a single canonical tag. Check that your theme and SEO plugin do not both output one.'],
    },
    columns: [
      { key: 'count', label: 'Canonical tags', format: 'number' },
      { key: 'canonicals', label: 'Values', format: 'list' },
    ],
  },
  (ctx) => perPage(ctx, (p) => (p.html.canonicals.length > 1 ? { count: p.html.canonicals.length, canonicals: p.html.canonicals } : null)),
);
