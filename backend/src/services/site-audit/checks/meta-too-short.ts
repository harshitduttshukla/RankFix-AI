import { defineCheck, firstMeta, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'meta_description_too_short',
    category: 'Meta descriptions',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'page',
    label: 'with a meta description that is too short',
    passedLabel: 'No meta descriptions are too short',
    explanation: {
      what: 'These descriptions are shorter than 70 characters.',
      why: 'A short snippet uses little of the space Google gives you and often gets replaced by auto-generated text.',
      fix: ['Expand to 140–160 characters: what the page offers, who it is for, and why to click.'],
    },
    columns: [
      { key: 'description', label: 'Current description' },
      { key: 'length', label: 'Characters', format: 'number' },
    ],
  },
  (ctx) =>
    perPage(ctx, (p) => {
      const d = firstMeta(p);
      return d && d.length < ctx.t.metaMinChars ? { description: d, length: d.length, target: `140–${ctx.t.metaMaxChars}` } : null;
    }),
);
