import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'h1_multiple',
    category: 'Headings & content',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'page',
    label: 'with more than one <h1> heading',
    passedLabel: 'Pages use a single H1',
    explanation: {
      what: 'These pages have several <h1> headings.',
      why: 'Multiple H1s blur the main topic of the page. It is not a penalty, but one H1 is clearer.',
      fix: ['Keep one H1 for the page topic and turn the others into <h2>/<h3> subheadings.'],
    },
    columns: [
      { key: 'count', label: 'H1s', format: 'number' },
      { key: 'h1s', label: 'Headings', format: 'list' },
    ],
  },
  (ctx) => perPage(ctx, (p) => (p.html.h1s.length > 1 ? { count: p.html.h1s.length, h1s: p.html.h1s.slice(0, 10) } : null)),
);
