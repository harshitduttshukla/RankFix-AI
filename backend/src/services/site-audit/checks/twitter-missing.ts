import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'twitter_card_missing',
    category: 'Mobile, social & technical',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'page',
    label: 'without a Twitter / X card tag',
    passedLabel: 'Twitter card tags are present',
    explanation: {
      what: 'These pages have no twitter:card meta tag.',
      why: 'X (Twitter) falls back to Open Graph, but a card tag lets you choose the large-image layout that gets more attention.',
      fix: ['Add <meta name="twitter:card" content="summary_large_image">.'],
    },
    columns: [{ key: 'problem', label: 'Problem' }],
  },
  (ctx) => perPage(ctx, (p) => (p.html.twitter.card ? null : { problem: 'No twitter:card tag' })),
);
