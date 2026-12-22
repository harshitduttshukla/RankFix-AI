import { defineCheck } from './helpers.js';

export default defineCheck(
  {
    type: 'url_too_long',
    category: 'URLs',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'url',
    label: 'with URLs longer than 100 characters',
    passedLabel: 'URLs are a reasonable length',
    explanation: {
      what: 'These URLs are longer than 100 characters.',
      why: 'Long URLs are truncated in results, hard to share and usually stuffed with words that add nothing.',
      fix: ['Shorten the slug to the few words that describe the page, then 301-redirect the old URL.'],
    },
    columns: [{ key: 'length', label: 'Characters', format: 'number' }],
  },
  (ctx) => ({
    affected: [...ctx.urls.values()].filter((u) => u.kind === 'page' && u.url.length > ctx.t.urlMaxChars).map((u) => ({ url: u.url, details: { length: u.url.length } })),
  }),
);
