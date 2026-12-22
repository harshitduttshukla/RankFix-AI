import { defineCheck, duplicates, firstMeta } from './helpers.js';

export default defineCheck(
  {
    type: 'meta_description_duplicate',
    category: 'Meta descriptions',
    severity: 'WARNING',
    difficulty: 'MODERATE',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'with duplicate meta descriptions',
    passedLabel: 'All meta descriptions are unique',
    explanation: {
      what: 'Several pages share the same meta description.',
      why: 'Identical snippets make your results look interchangeable and Google often ignores them.',
      fix: ['Write a unique description for each page that summarises its own content.'],
    },
    columns: [{ key: 'description', label: 'Description' }],
    groupBy: { label: 'Meta description', field: 'description' },
  },
  (ctx) => duplicates(ctx, firstMeta, 'description'),
);
