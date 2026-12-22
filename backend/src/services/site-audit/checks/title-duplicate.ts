import { defineCheck, duplicates, firstTitle } from './helpers.js';

export default defineCheck(
  {
    type: 'title_duplicate',
    category: 'Titles',
    severity: 'CRITICAL',
    difficulty: 'MODERATE',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'with duplicate <title> tags',
    passedLabel: 'All titles are unique',
    explanation: {
      what: 'Several pages share exactly the same title.',
      why: 'Google cannot tell which page answers which search, so the pages compete with each other and one or more may be filtered out.',
      fix: ['Write a unique title for every page that reflects its specific topic.', 'If the pages really are the same content, merge them or point a canonical tag at the main one.'],
    },
    columns: [{ key: 'title', label: 'Title' }],
    groupBy: { label: 'Title', field: 'title' },
  },
  (ctx) => duplicates(ctx, firstTitle, 'title'),
);
