import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'lang_missing',
    category: 'Mobile, social & technical',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'page',
    label: 'without a lang attribute on <html>',
    passedLabel: 'Pages declare their language',
    explanation: {
      what: 'The <html> tag of these pages has no lang attribute (e.g. lang="en").',
      why: 'Screen readers use it to pick the right pronunciation, and it helps search engines and browsers (translation prompts) understand the language.',
      fix: ['Add the language to the html tag: <html lang="en">.'],
    },
    columns: [{ key: 'problem', label: 'Problem' }],
  },
  (ctx) => perPage(ctx, (p) => (p.html.lang ? null : { problem: 'No lang attribute' })),
);
