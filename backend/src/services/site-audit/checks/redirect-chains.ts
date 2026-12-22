import { defineCheck } from './helpers.js';

export default defineCheck(
  {
    type: 'redirect_chains',
    category: 'Crawlability',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'url',
    label: 'redirecting through a chain of more than one hop',
    passedLabel: 'No redirect chains',
    explanation: {
      what: 'These URLs redirect to another URL that redirects again before reaching the final page.',
      why: 'Every extra hop slows users down, wastes crawl budget, and Google may stop following long chains.',
      fix: ['Point the first URL directly at the final destination with a single 301.', 'Update internal links to the final URL.'],
    },
    columns: [
      { key: 'hops', label: 'Hops', format: 'number' },
      { key: 'chain', label: 'Chain', format: 'list' },
      { key: 'target', label: 'Final URL', format: 'url' },
    ],
  },
  (ctx) => ({
    affected: [...ctx.urls.values()]
      .filter((u) => u.kind === 'page' && u.redirectChain.length > 1)
      .map((u) => ({
        url: u.url,
        details: { hops: u.redirectChain.length, chain: [...u.redirectChain.map((h) => `${h.url} (${h.status})`), u.finalUrl], target: u.finalUrl },
      })),
  }),
);
