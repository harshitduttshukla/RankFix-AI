import { defineCheck, firstTitle, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'h1_equals_title',
    category: 'Headings & content',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'page',
    label: 'where the H1 is identical to the title',
    passedLabel: 'H1s and titles complement each other',
    explanation: {
      what: 'The H1 heading repeats the <title> word for word.',
      why: 'This is not an error, but a different H1 lets you cover a second keyword variation and read more naturally on the page.',
      fix: ['Optionally reword the H1 (or the title) so both describe the topic with different words.'],
    },
    columns: [{ key: 'text', label: 'Title and H1' }],
  },
  (ctx) =>
    perPage(ctx, (p) => {
      const t = firstTitle(p);
      const h = p.html.h1s[0];
      return t && h && t.trim().toLowerCase() === h.trim().toLowerCase() ? { text: t } : null;
    }),
);
