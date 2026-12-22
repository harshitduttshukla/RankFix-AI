import { defineCheck, linkedFrom } from './helpers.js';

export default defineCheck(
  {
    type: 'redirect_loops',
    category: 'Crawlability',
    severity: 'CRITICAL',
    difficulty: 'EASY',
    impact: 'HIGH',
    unit: 'url',
    label: 'stuck in a redirect loop or too many redirects',
    passedLabel: 'No redirect loops',
    explanation: {
      what: 'Following the redirects of these URLs leads back to a URL already visited (a loop) or never ends.',
      why: 'Browsers show an error ("too many redirects") and search engines cannot reach the page at all.',
      fix: ['Check your redirect rules (server config, CMS plugin, CDN) for rules that undo each other, e.g. trailing-slash or www rules.', 'Make the URL resolve with at most one redirect to a page that returns 200.'],
    },
    columns: [
      { key: 'reason', label: 'Problem' },
      { key: 'chain', label: 'Chain', format: 'list' },
      { key: 'linkedFromCount', label: 'Linking pages', format: 'number' },
    ],
  },
  (ctx) => ({
    affected: [...ctx.urls.values()]
      .filter((u) => u.kind === 'page' && (u.errorCode === 'REDIRECT_LOOP' || u.errorCode === 'REDIRECT_LIMIT'))
      .map((u) => ({
        url: u.url,
        details: {
          reason: u.errorCode === 'REDIRECT_LOOP' ? 'Redirect loop' : 'Too many redirects',
          chain: u.redirectChain.map((h) => `${h.url} (${h.status})`),
          ...linkedFrom(ctx, u.url),
        },
      })),
  }),
);
