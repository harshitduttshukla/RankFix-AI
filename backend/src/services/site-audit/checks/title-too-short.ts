import { defineCheck, firstTitle, isIndexable, isPaginated, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'title_too_short',
    category: 'Titles',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'with a <title> tag that is too short',
    passedLabel: 'No titles are too short',
    explanation: {
      what: 'These titles are shorter than 30 characters.',
      why: 'A very short title wastes space in search results and rarely describes the page well enough to earn the click.',
      fix: ['Expand the title to 50–60 characters: main keyword + what the page offers + (optionally) your brand.'],
    },
    columns: [
      { key: 'title', label: 'Current title' },
      { key: 'length', label: 'Characters', format: 'number' },
    ],
  },
  (ctx) =>
    perPage(ctx, (p) => {
      if (!isIndexable(ctx, p) || isPaginated(p.url)) return null;
      const title = firstTitle(p);
      return title && title.length < ctx.t.titleMinChars ? { title, length: title.length, target: `${ctx.t.titleMinChars}–60` } : null;
    }),
);
