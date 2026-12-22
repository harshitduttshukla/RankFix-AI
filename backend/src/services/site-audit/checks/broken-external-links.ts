import { defineCheck, isBroken, statusLabel } from './helpers.js';
import type { AffectedItem } from '../types.js';

export default defineCheck(
  {
    type: 'broken_external_links',
    category: 'Crawlability',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'link',
    label: 'to external sites that are broken',
    passedLabel: 'No broken external links',
    explanation: {
      what: 'Links from your pages to other websites that return an error or do not respond.',
      why: 'Linking to dead pages looks neglected to visitors and is a weak quality signal.',
      fix: ['Find a current page that covers the same topic and update the link.', 'Or remove the link if no replacement exists.'],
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
      if (l.kind !== 'a' || l.isInternal) continue;
      const target = ctx.urls.get(l.targetUrl);
      if (!target) {
        skipped.push({ url: l.sourceUrl, reason: `External link ${l.targetUrl} was not checked (link-check limit)` });
        continue;
      }
      if (target.errorCode === 'SSRF_BLOCKED' || target.errorCode === 'INVALID_URL') {
        skipped.push({ url: l.sourceUrl, reason: `${l.targetUrl}: ${target.errorMessage ?? 'not checkable'}` });
        continue;
      }
      if (!isBroken(target, ctx.t.externalBlockedStatuses)) continue;
      affected.push({ url: l.sourceUrl, key: `${l.sourceUrl}|${l.targetUrl}`, details: { target: l.targetUrl, anchor: l.anchorText, status: statusLabel(target) } });
    }
    return { affected, skipped };
  },
);
