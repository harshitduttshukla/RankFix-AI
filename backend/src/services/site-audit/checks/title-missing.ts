import { defineCheck, firstTitle, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'title_missing',
    category: 'Titles',
    severity: 'CRITICAL',
    difficulty: 'EASY',
    impact: 'HIGH',
    unit: 'page',
    label: 'with a missing or empty <title> tag',
    passedLabel: 'Every page has a title',
    explanation: {
      what: 'These pages have no <title> tag, or it is empty.',
      why: 'The title is the clickable headline in Google results and one of the strongest on-page ranking signals. Google will invent one for you.',
      fix: ['Add a unique, descriptive <title> in the <head> of each page, 50–60 characters, with the main keyword near the start.'],
    },
    columns: [{ key: 'problem', label: 'Problem' }],
  },
  (ctx) => perPage(ctx, (p) => (firstTitle(p) ? null : { problem: p.html.titles.length ? 'Empty <title>' : 'No <title> tag' })),
);
