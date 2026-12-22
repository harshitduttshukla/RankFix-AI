import { defineCheck, linkedFrom } from './helpers.js';

export default defineCheck(
  {
    type: 'pages_5xx',
    category: 'Crawlability',
    severity: 'CRITICAL',
    difficulty: 'HARD',
    impact: 'HIGH',
    unit: 'page',
    label: 'returning a 5XX server error',
    passedLabel: 'No pages return 5XX server errors',
    explanation: {
      what: 'Your server failed to deliver these pages and answered with a 5XX status (500, 502, 503 ...).',
      why: 'Google slows down crawling and eventually drops pages that keep returning server errors.',
      fix: [
        'Open each URL yourself to see if the error is permanent or intermittent.',
        'Check your server / application error logs at the time of the audit.',
        'Fix the failing code, database or upstream service, then run a new audit.',
      ],
    },
    columns: [
      { key: 'status', label: 'Status', format: 'number' },
      { key: 'linkedFromCount', label: 'Linking pages', format: 'number' },
      { key: 'linkedFrom', label: 'Linked from', format: 'list' },
    ],
  },
  (ctx) => ({
    affected: [...ctx.urls.values()]
      .filter((u) => u.kind === 'page' && u.redirectChain.length === 0 && u.statusCode !== null && u.statusCode >= 500)
      .map((u) => ({ url: u.url, details: { status: u.statusCode, ...linkedFrom(ctx, u.url) } })),
  }),
);
