import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'slow_pages',
    category: 'Performance',
    severity: 'WARNING',
    difficulty: 'HARD',
    impact: 'HIGH',
    unit: 'page',
    label: 'that load slowly (over 3 s, or server response over 0.8 s)',
    passedLabel: 'Pages load quickly',
    explanation: {
      what: 'Downloading the HTML of these pages took more than 3 seconds, or the server took over 800 ms to start answering (TTFB).',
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
      return p.loadMs > ctx.t.slowLoadMs || p.ttfbMs > ctx.t.slowTtfbMs ? { loadMs: p.loadMs, ttfbMs: p.ttfbMs } : null;
    }),
);
