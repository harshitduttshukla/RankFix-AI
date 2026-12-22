import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'charset_missing',
    category: 'Mobile, social & technical',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'page',
    label: 'without a character encoding declaration',
    passedLabel: 'Pages declare their character encoding',
    explanation: {
      what: 'Neither a <meta charset> tag nor the Content-Type header tells the browser how the page is encoded.',
      why: 'Without it, browsers may guess wrong and show garbled characters (Ã© instead of é).',
      fix: ['Add <meta charset="utf-8"> as the first element in the <head>, and send Content-Type: text/html; charset=utf-8.'],
    },
    columns: [{ key: 'problem', label: 'Problem' }],
  },
  (ctx) => perPage(ctx, (p) => (p.html.charset ? null : { problem: 'No charset declared' })),
);
