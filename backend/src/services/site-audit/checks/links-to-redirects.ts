import { defineCheck } from './helpers.js';
import type { AffectedItem } from '../types.js';

export default defineCheck(
  {
    type: 'links_to_redirects',
    category: 'Crawlability',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'link',
    label: 'internal links pointing to a redirecting URL instead of the final URL',
    passedLabel: 'Internal links point straight at final URLs',
    explanation: {
      what: 'These internal links point at a URL that redirects. Visitors and crawlers take an extra hop every time.',
      why: 'Extra redirects slow pages down and leak a little link value at each hop.',
      fix: ['Edit each link on the source page and replace the old URL with the final URL shown.'],
    },
    columns: [
      { key: 'target', label: 'Links to', format: 'url' },
      { key: 'finalUrl', label: 'Final URL', format: 'url' },
      { key: 'anchor', label: 'Anchor text' },
    ],
  },
  (ctx) => {
    const affected: AffectedItem[] = [];
    for (const l of ctx.links) {
      if (l.kind !== 'a' || !l.isInternal) continue;
      const final = ctx.redirectTarget.get(l.targetUrl);
      if (!final) continue;
      affected.push({ url: l.sourceUrl, key: `${l.sourceUrl}|${l.targetUrl}`, details: { target: l.targetUrl, finalUrl: ctx.resolve(l.targetUrl), anchor: l.anchorText } });
    }
    return { affected };
  },
);
