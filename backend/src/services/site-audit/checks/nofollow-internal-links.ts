import { defineCheck } from './helpers.js';

export default defineCheck(
  {
    type: 'nofollow_internal_links',
    category: 'Crawlability',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'link',
    label: 'between your own pages with rel="nofollow"',
    passedLabel: 'No internal links use nofollow',
    explanation: {
      what: 'Links between your own pages that carry rel="nofollow".',
      why: 'Nofollow on internal links stops link value flowing to your own pages and can keep them from being discovered.',
      fix: ['Remove rel="nofollow" from internal links. To keep a page out of search, use noindex on that page instead.'],
    },
    columns: [
      { key: 'target', label: 'Links to', format: 'url' },
      { key: 'anchor', label: 'Anchor text' },
    ],
  },
  (ctx) => ({
    affected: ctx.links
      .filter((l) => l.kind === 'a' && l.isInternal && l.nofollow)
      .map((l) => ({ url: l.sourceUrl, key: `${l.sourceUrl}|${l.targetUrl}`, details: { target: l.targetUrl, anchor: l.anchorText } })),
  }),
);
