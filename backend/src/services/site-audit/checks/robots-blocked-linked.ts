import { defineCheck, linkedFrom } from './helpers.js';

export default defineCheck(
  {
    type: 'robots_blocked_linked',
    category: 'Crawlability',
    severity: 'WARNING',
    difficulty: 'MODERATE',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'blocked by robots.txt but linked from your pages',
    passedLabel: 'No internally linked pages are blocked by robots.txt',
    explanation: {
      what: 'Your own pages link to these URLs, but robots.txt tells search engines not to crawl them.',
      why: 'Google can still index a blocked URL from links (without its content), and the links lead crawlers to a dead end.',
      fix: [
        'If the pages should rank, remove the matching Disallow rule from robots.txt.',
        'If they should stay private, remove or nofollow the internal links, and use noindex (which requires allowing the crawl) to keep them out of results.',
      ],
    },
    columns: [
      { key: 'linkedFromCount', label: 'Linking pages', format: 'number' },
      { key: 'linkedFrom', label: 'Linked from', format: 'list' },
    ],
  },
  (ctx) => ({
    affected: [...ctx.urls.values()]
      .filter((u) => u.kind === 'page' && u.robotsBlocked)
      .map((u) => ({ url: u.url, details: linkedFrom(ctx, u.url) }))
      .filter((a) => a.details.linkedFromCount > 0),
  }),
);
