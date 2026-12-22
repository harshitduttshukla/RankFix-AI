import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'low_word_count',
    category: 'Headings & content',
    severity: 'WARNING',
    difficulty: 'HARD',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'with a low word count (thin content)',
    passedLabel: 'No thin pages',
    explanation: {
      what: 'These indexable pages have fewer than 200 words of main content.',
      why: 'Thin pages rarely answer a search well and can drag down how Google sees the whole site.',
      fix: ['Expand the page with genuinely useful content (answers, examples, details), or', 'merge it into a stronger related page and 301-redirect, or', 'mark it noindex if it is a utility page.'],
    },
    columns: [{ key: 'wordCount', label: 'Words', format: 'number' }],
  },
  (ctx) =>
    perPage(ctx, (p) => {
      if (ctx.classify(p).bucket !== 'successful') return null; // only indexable pages
      if (p.html.appShell && !p.html.rendered) return { skip: 'Looks like a JavaScript app; content is not in the HTML (enable JS rendering)' };
      return p.html.wordCount < ctx.t.thinContentWords ? { wordCount: p.html.wordCount, target: ctx.t.thinContentWords } : null;
    }),
);
