import { defineCheck, factFor, isBroken, isIndexable, isPaginated, statusLabel } from './helpers.js';
import type { AffectedItem } from '../types.js';

/**
 * One row per page that links to a broken page of the site, listing every broken link on it (as Ubersuggest does).
 * Only indexable pages count as sources: a canonicalised copy or page 2, 3 … of a list repeats the links of the main page.
 * Links to broken files (images, PDFs) are reported by pages_4xx / broken_images instead.
 */
export default defineCheck(
  {
    type: 'broken_internal_links',
    category: 'Crawlability',
    severity: 'CRITICAL',
    difficulty: 'EASY',
    impact: 'HIGH',
    unit: 'page',
    label: 'with broken internal links (pointing to 4XX/5XX or unreachable pages)',
    passedLabel: 'No broken internal links',
    explanation: {
      what: 'These pages link to other pages of your own site that return an error.',
      why: 'Broken links are dead ends for visitors and crawlers and waste the authority you pass between pages.',
      fix: ['Open the page and find each link by its anchor text.', 'Point it to the correct, live URL or remove it.', 'If the target moved, also add a 301 redirect from the old URL.'],
    },
    columns: [
      { key: 'count', label: 'Broken links', format: 'number' },
      { key: 'links', label: 'Broken URL (anchor) – status', format: 'list' },
    ],
  },
  (ctx) => {
    const bySource = new Map<string, { target: string; anchor: string | null; status: string }[]>();
    const unchecked = new Map<string, number>();
    const pageByUrl = new Map(ctx.pages.map((p) => [p.url, p]));
    for (const l of ctx.links) {
      if (l.kind !== 'a' || !l.isInternal) continue;
      const source = pageByUrl.get(l.sourceUrl);
      if (!source || !isIndexable(ctx, source) || isPaginated(source.url)) continue;
      const target = factFor(ctx, l.targetUrl);
      if (!target) {
        unchecked.set(l.sourceUrl, (unchecked.get(l.sourceUrl) ?? 0) + 1);
        continue;
      }
      if (target.kind !== 'page' || (target.robotsBlocked && target.errorCode === 'ROBOTS_BLOCKED') || !isBroken(target)) continue;
      const list = bySource.get(l.sourceUrl) ?? bySource.set(l.sourceUrl, []).get(l.sourceUrl)!;
      if (!list.some((x) => x.target === l.targetUrl)) list.push({ target: l.targetUrl, anchor: l.anchorText, status: statusLabel(target) });
    }
    const affected: AffectedItem[] = [...bySource].map(([url, links]) => ({
      url,
      details: { count: links.length, targets: links.map((x) => x.target), links: links.map((x) => `${x.target}${x.anchor ? ` (${x.anchor})` : ''} – ${x.status}`), anchors: links.map((x) => x.anchor), statuses: links.map((x) => x.status) },
    }));
    const skipped = [...unchecked].map(([url, n]) => ({ url, reason: `${n} link${n === 1 ? '' : 's'} not checked (crawl limit or excluded)` }));
    return { affected, skipped };
  },
);
