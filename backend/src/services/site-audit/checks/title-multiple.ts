import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'title_multiple',
    category: 'Titles',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'with more than one <title> tag',
    passedLabel: 'No pages have multiple title tags',
    explanation: {
      what: 'These pages contain two or more <title> tags, usually because a theme and a plugin both add one.',
      why: 'Search engines pick one unpredictably, which may not be the one you wrote.',
      fix: ['Keep a single <title> in the <head>. Disable the duplicate output in your theme or SEO plugin.'],
    },
    columns: [
      { key: 'count', label: 'Title tags', format: 'number' },
      { key: 'titles', label: 'Titles', format: 'list' },
    ],
  },
  (ctx) => perPage(ctx, (p) => (p.html.titles.length > 1 ? { count: p.html.titles.length, titles: p.html.titles } : null)),
);
