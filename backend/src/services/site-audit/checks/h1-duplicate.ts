import { defineCheck, duplicates } from './helpers.js';

export default defineCheck(
  {
    type: 'h1_duplicate',
    category: 'Headings & content',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'page',
    label: 'with an H1 used on other pages too',
    passedLabel: 'H1 headings are unique',
    explanation: {
      what: 'Several pages use the same H1 heading.',
      why: 'Like duplicate titles, duplicate headings make pages look like they cover the same topic.',
      fix: ['Give every page an H1 that describes its own specific topic.'],
    },
    columns: [{ key: 'h1', label: 'H1' }],
    groupBy: { label: 'H1', field: 'h1' },
  },
  (ctx) => duplicates(ctx, (p) => p.html.h1s[0], 'h1'),
);
