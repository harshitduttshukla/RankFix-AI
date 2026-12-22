import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'slow_pages',
    category: 'Performance',
    severity: 'WARNING',
    difficulty: 'HARD',
    impact: 'HIGH',
    unit: 'page',
    label: 'with a long loading time (over 3 s)',
    passedLabel: 'Pages load quickly',
    explanation: {
      what: 'Downloading the HTML of these pages took more than 3 seconds during the crawl. The TTFB column shows whether the server itself was slow to answer.',
      why: 'Slow pages lose visitors and Google uses page experience as a ranking signal. A slow server also limits how much Google crawls.',
      fix: ['Enable page caching / a CDN for HTML.', 'Profile slow database queries and server-side code.', 'Upgrade hosting if TTFB is high on every page.'],
    },
    columns: [
      { key: 'loadMs', label: 'Load time', format: 'ms' },
      { key: 'ttfbMs', label: 'TTFB', format: 'ms' },
    ],
  },
  (ctx) =>
    perPage(ctx, (p) => {
      if (p.loadMs === null || p.ttfbMs === null) return { skip: 'No timing recorded' };
      return p.loadMs > ctx.t.slowLoadMs ? { loadMs: p.loadMs, ttfbMs: p.ttfbMs } : null;
    }),
);
