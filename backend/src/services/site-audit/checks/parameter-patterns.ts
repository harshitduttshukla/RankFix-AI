import { defineCheck } from './helpers.js';
import type { AffectedItem } from '../types.js';
import { urlPattern as patternOf } from '../audit-url.js';

export default defineCheck(
  {
    type: 'parameter_page_patterns',
    category: 'URLs',
    severity: 'WARNING',
    difficulty: 'MODERATE',
    impact: 'MEDIUM',
    unit: 'url',
    label: 'following a query-parameter pattern that creates many near-identical pages',
    passedLabel: 'No query parameters multiply pages',
    explanation: {
      what: 'One page template generates a URL for every combination of query parameters, e.g. /blog/?category=Travel&q=Pune for every category × city.',
      why: 'Hundreds of thin, near-identical URLs eat crawl budget and dilute your site, even when they are noindex.',
      fix: [
        'Stop linking to every combination (use forms or JavaScript filters that do not create crawlable links).',
        'Canonicalise the variants to the main listing page, or block the parameter in robots.txt once it is noindexed and dropped from the index.',
        'If some combinations deserve to rank, give them clean static URLs and real content.',
      ],
    },
    columns: [
      { key: 'pattern', label: 'Pattern' },
      { key: 'pages', label: 'URLs found', format: 'number' },
      { key: 'crawled', label: 'Crawled', format: 'number' },
      { key: 'noindex', label: 'noindex', format: 'number' },
      { key: 'examples', label: 'Examples', format: 'list' },
    ],
  },
  (ctx) => {
    const affected: AffectedItem[] = [];
    for (const p of ctx.site.paramPatterns) {
      if (p.discovered <= ctx.t.paramPatternMinPages) continue;
      const members = ctx.pages.filter((pg) => p.examples.includes(pg.url) || patternOf(pg.url) === p.pattern);
      affected.push({
        url: p.examples[0] ?? p.pattern,
        key: p.pattern,
        details: { pattern: p.pattern, pages: p.discovered, crawled: members.length, noindex: members.filter((m) => m.html.noindex).length, examples: p.examples.slice(0, 5) },
      });
    }
    return { affected };
  },
);
