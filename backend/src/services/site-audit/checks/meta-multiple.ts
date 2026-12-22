import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'meta_description_multiple',
    category: 'Meta descriptions',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'page',
    label: 'with more than one meta description tag',
    passedLabel: 'No pages have multiple meta descriptions',
    explanation: {
      what: 'These pages contain two or more <meta name="description"> tags.',
      why: 'Search engines may pick the wrong one or ignore both.',
      fix: ['Keep exactly one meta description. Remove the duplicate from your theme, template or plugin.'],
    },
    columns: [
      { key: 'count', label: 'Tags', format: 'number' },
      { key: 'descriptions', label: 'Descriptions', format: 'list' },
    ],
  },
  (ctx) => perPage(ctx, (p) => (p.html.metaDescriptions.length > 1 ? { count: p.html.metaDescriptions.length, descriptions: p.html.metaDescriptions } : null)),
);
