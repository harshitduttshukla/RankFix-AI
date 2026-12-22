import { defineCheck, factFor, isBroken, statusLabel } from './helpers.js';
import type { AffectedItem } from '../types.js';

export default defineCheck(
  {
    type: 'broken_internal_links',
    category: 'Crawlability',
    severity: 'CRITICAL',
    difficulty: 'EASY',
    impact: 'HIGH',
    unit: 'link',
    label: 'broken internal links (pointing to 4XX/5XX or unreachable URLs)',
    passedLabel: 'No broken internal links',
    explanation: {
      what: 'Links on your pages that point to other URLs of your own site which return an error.',
      why: 'Broken links are dead ends for visitors and crawlers and waste the authority you pass between pages.',
      fix: ['Open the source page and find the link by its anchor text.', 'Point it to the correct, live URL or remove it.', 'If the target moved, also add a 301 redirect from the old URL.'],
    },
    columns: [
      { key: 'target', label: 'Broken URL', format: 'url' },
      { key: 'anchor', label: 'Anchor text' },
      { key: 'status', label: 'Status' },
    ],
  },
  (ctx) => {
    const affected: AffectedItem[] = [];
    const skipped: { url: string; reason: string }[] = [];
    for (const l of ctx.links) {
      if (l.kind !== 'a' || !l.isInternal) continue;
      const target = factFor(ctx, l.targetUrl);
      if (!target) {
        skipped.push({ url: l.sourceUrl, reason: `Target ${l.targetUrl} was not checked (crawl limit or excluded)` });
        continue;
      }
      if (target.robotsBlocked && target.errorCode === 'ROBOTS_BLOCKED') continue;
      if (!isBroken(target)) continue;
      affected.push({ url: l.sourceUrl, key: `${l.sourceUrl}|${l.targetUrl}`, details: { target: l.targetUrl, anchor: l.anchorText, status: statusLabel(target) } });
    }
    return { affected, skipped };
  },
);
