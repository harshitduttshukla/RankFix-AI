import { defineCheck, firstMeta, isIndexable, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'meta_description_missing',
    category: 'Meta descriptions',
    severity: 'WARNING',
    difficulty: 'MODERATE',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'with a missing meta description',
    passedLabel: 'Every page has a meta description',
    explanation: {
      what: 'These pages have no meta description (or it is empty).',
      why: 'The description is the snippet under your title in Google. Without one, Google picks random text from the page, which often converts worse.',
      fix: ['Add <meta name="description" content="..."> with 140–160 characters summarising the page and inviting the click.'],
    },
    columns: [{ key: 'problem', label: 'Problem' }],
  },
  (ctx) => perPage(ctx, (p) => (!isIndexable(ctx, p) || firstMeta(p) ? null : { problem: p.html.metaDescriptions.length ? 'Empty meta description' : 'No meta description' })),
);
