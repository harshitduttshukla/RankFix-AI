import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'h1_missing',
    category: 'Headings & content',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'without an <h1> heading',
    passedLabel: 'Every page has an H1',
    explanation: {
      what: 'These pages have no <h1> heading (or it is empty).',
      why: 'The H1 tells visitors and search engines what the page is about.',
      fix: ['Add one clear <h1> at the top of the main content that describes the page topic.'],
    },
    columns: [{ key: 'title', label: 'Page title' }],
  },
  (ctx) => perPage(ctx, (p) => (p.html.h1s.length ? null : { title: p.html.titles[0] ?? null })),
);
