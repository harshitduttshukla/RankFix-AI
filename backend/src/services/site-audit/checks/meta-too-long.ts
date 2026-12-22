import { defineCheck, firstMeta, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'meta_description_too_long',
    category: 'Meta descriptions',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'page',
    label: 'with a meta description that is too long',
    passedLabel: 'No meta descriptions are too long',
    explanation: {
      what: 'These descriptions are longer than 160 characters and will be cut off in search results.',
      why: 'The end of your message, often the call to action, is hidden.',
      fix: ['Trim the description to 140–160 characters and keep the key message at the start.'],
    },
    columns: [
      { key: 'description', label: 'Current description' },
      { key: 'length', label: 'Characters', format: 'number' },
    ],
  },
  (ctx) =>
    perPage(ctx, (p) => {
      const d = firstMeta(p);
      return d && d.length > ctx.t.metaMaxChars ? { description: d, length: d.length, target: `140–${ctx.t.metaMaxChars}` } : null;
    }),
);
