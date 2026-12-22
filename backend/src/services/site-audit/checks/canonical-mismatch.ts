import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'canonical_mismatch',
    category: 'Canonical & indexing',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'canonicalised to a different URL',
    passedLabel: 'Pages are self-canonical',
    explanation: {
      what: 'These pages say another URL is the main version (their canonical points elsewhere).',
      why: 'That is correct for true duplicates, but a mistake on unique pages: Google will not index them.',
      fix: ['Check each one. For unique pages, make the canonical point to the page\'s own URL.'],
    },
    columns: [{ key: 'canonical', label: 'Canonical', format: 'url' }],
  },
  (ctx) => perPage(ctx, (p) => (ctx.isCanonicalised(p) ? { canonical: p.html.canonicals[0] } : null)),
);
