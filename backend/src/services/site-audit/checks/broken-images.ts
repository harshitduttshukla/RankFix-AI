import { defineCheck, factFor, isBroken, statusLabel } from './helpers.js';
import type { AffectedItem } from '../types.js';

export default defineCheck(
  {
    type: 'broken_images',
    category: 'Crawlability',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'image',
    label: 'that are broken (the image URL returns an error)',
    passedLabel: 'All images load',
    explanation: {
      what: 'Images on your pages whose file returns 4XX/5XX or does not load.',
      why: 'Visitors see an empty box, and the image cannot rank in image search.',
      fix: ['Re-upload the missing image or fix its path.', 'Remove the <img> tag if the image is no longer needed.'],
    },
    columns: [
      { key: 'image', label: 'Image URL', format: 'url' },
      { key: 'status', label: 'Status' },
    ],
  },
  (ctx) => {
    const affected: AffectedItem[] = [];
    const skipped: { url: string; reason: string }[] = [];
    for (const l of ctx.links) {
      if (l.kind !== 'img') continue;
      const target = factFor(ctx, l.targetUrl);
      if (!target) {
        skipped.push({ url: l.sourceUrl, reason: `Image ${l.targetUrl} was not checked (link-check limit)` });
        continue;
      }
      if (target.errorCode === 'ROBOTS_BLOCKED' || target.errorCode === 'SSRF_BLOCKED') continue;
      if (!isBroken(target, l.isInternal ? [] : ctx.t.externalBlockedStatuses)) continue;
      affected.push({ url: l.sourceUrl, key: `${l.sourceUrl}|${l.targetUrl}`, details: { image: l.targetUrl, status: statusLabel(target) } });
    }
    return { affected, skipped };
  },
);
