import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'noindex_pages',
    category: 'Crawlability',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'HIGH',
    unit: 'page',
    label: 'marked noindex (meta robots or X-Robots-Tag)',
    passedLabel: 'No pages are excluded with noindex',
    explanation: {
      what: 'These pages tell search engines not to index them, through a robots meta tag or an X-Robots-Tag HTTP header.',
      why: 'That is right for thank-you pages, internal search or filters, but a mistake on pages you want to rank.',
      fix: ['Review the list. For pages that should rank, remove "noindex" from the robots meta tag or the X-Robots-Tag header (often a CMS or SEO plugin setting).'],
    },
    columns: [
      { key: 'source', label: 'Set by' },
      { key: 'robots', label: 'Directive' },
    ],
  },
  (ctx) =>
    perPage(ctx, (p) =>
      p.html.noindex
        ? { source: [p.html.metaNoindex && 'Meta robots tag', p.html.headerNoindex && 'X-Robots-Tag header'].filter(Boolean).join(' + ') || 'Robots directive', robots: p.html.robotsMeta }
        : null,
    ),
);
