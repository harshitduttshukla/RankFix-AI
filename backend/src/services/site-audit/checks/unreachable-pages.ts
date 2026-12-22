import { defineCheck, linkedFrom, NETWORK_ERRORS } from './helpers.js';

export default defineCheck(
  {
    type: 'pages_unreachable',
    category: 'Crawlability',
    severity: 'CRITICAL',
    difficulty: 'HARD',
    impact: 'HIGH',
    unit: 'page',
    label: 'that timed out or could not be reached (DNS / network error)',
    passedLabel: 'All pages responded in time',
    explanation: {
      what: 'Our crawler could not get any answer for these URLs: the request timed out, the domain did not resolve, or the connection failed.',
      why: 'If a crawler cannot load a page, it cannot index it. Repeated timeouts also make Google crawl your site less.',
      fix: [
        'Open the URL in a browser and check how long it takes.',
        'Look for slow database queries, heavy server-side rendering or a firewall blocking bots.',
        'For DNS errors, check the domain\'s DNS records.',
      ],
    },
    columns: [
      { key: 'error', label: 'Error' },
      { key: 'message', label: 'Message' },
      { key: 'linkedFromCount', label: 'Linking pages', format: 'number' },
    ],
  },
  (ctx) => ({
    affected: [...ctx.urls.values()]
      .filter((u) => u.kind === 'page' && u.errorCode !== null && NETWORK_ERRORS.has(u.errorCode))
      .map((u) => ({ url: u.url, details: { error: u.errorCode, message: u.errorMessage, ...linkedFrom(ctx, u.url) } })),
  }),
);
