import { defineCheck, linkedFrom } from './helpers.js';

export default defineCheck(
  {
    type: 'redirects_3xx',
    category: 'Crawlability',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'url',
    label: 'that redirect (3XX)',
    passedLabel: 'No internal URLs redirect',
    explanation: {
      what: 'These internal URLs answer with a redirect (301, 302, 307, 308) to another address.',
      why: 'A redirect is fine for old URLs, but every internal link that goes through one adds a round trip and dilutes link value.',
      fix: ['Keep the redirect for old/external links.', 'Update your own internal links to point straight at the final URL shown in "Redirects to".'],
    },
    columns: [
      { key: 'status', label: 'Status', format: 'number' },
      { key: 'target', label: 'Redirects to', format: 'url' },
      { key: 'hops', label: 'Hops', format: 'number' },
      { key: 'linkedFromCount', label: 'Linking pages', format: 'number' },
    ],
  },
  (ctx) => ({
    affected: [...ctx.urls.values()]
      .filter((u) => u.kind === 'page' && u.redirectChain.length > 0)
      .map((u) => ({ url: u.url, details: { status: u.statusCode, target: u.finalUrl, hops: u.redirectChain.length, ...linkedFrom(ctx, u.url) } })),
  }),
);
