import { defineCheck, type Page } from './helpers.js';
import { decodeMinhash, minhashSimilarity } from '../similarity.js';
import type { AffectedItem } from '../types.js';

/** Pages compared for near-duplicates (pairwise, so the cost grows with the square of this). */
const MAX_COMPARED = 5000;

/**
 * Exact duplicates (same content hash) and near-duplicates (MinHash: share of 3-word phrases in common ≥ threshold),
 * grouped around a leader page: every member is compared with the leader itself, never through another member. Noindex pages are not compared; pages canonicalised to another URL are not counted; they are listed as handled by canonical.
 */
export default defineCheck(
  {
    type: 'duplicate_content',
    category: 'Headings & content',
    severity: 'WARNING',
    difficulty: 'HARD',
    impact: 'HIGH',
    unit: 'page',
    label: 'with duplicate or near-duplicate content',
    passedLabel: 'No duplicate content',
    explanation: {
      what: 'These pages have the same, or almost the same, main text as other pages on your site.',
      why: 'Google picks one version to show and filters the rest, so duplicates compete with each other and waste crawl budget.',
      fix: [
        'If the pages are really the same, keep one and 301-redirect the others to it.',
        'If you need both URLs (e.g. print or filter versions), add a canonical tag on the copies pointing to the main page.',
        'Otherwise rewrite each page so it has its own unique content.',
      ],
    },
    columns: [
      { key: 'match', label: 'Match' },
      { key: 'similarity', label: 'Similarity', format: 'percent' },
      { key: 'wordCount', label: 'Words', format: 'number' },
    ],
    groupBy: { label: 'Content group', field: 'groupLabel' },
  },
  (ctx) => {
    const eligible = ctx.pages.filter((p) => !p.html.noindex && p.html.wordCount >= ctx.t.duplicateContentMinWords && (p.html.contentHash || p.html.minhash));
    const sig = new Map<string, Uint32Array>();
    for (const p of eligible.slice(0, MAX_COMPARED)) {
      const s = decodeMinhash(p.html.minhash);
      if (s) sig.set(p.url, s);
    }
    // Leaders first: pages that are not canonicalised elsewhere, then shorter URLs (usually the main version).
    const ordered = [...eligible].sort(
      (a, b) => Number(ctx.isCanonicalised(a)) - Number(ctx.isCanonicalised(b)) || a.url.length - b.url.length || a.url.localeCompare(b.url),
    );
    // Every member must match the group's leader directly. Grouping by "A is like B and B is like C" (union-find)
    // chained unrelated template pages into one group of a hundred.
    const assigned = new Set<string>();
    const groups: { lead: Page; members: { page: Page; sim: number; exact: boolean }[] }[] = [];
    for (let i = 0; i < ordered.length; i++) {
      const lead = ordered[i]!;
      if (assigned.has(lead.url) || ctx.isCanonicalised(lead)) continue;
      const leadSig = sig.get(lead.url);
      const members: { page: Page; sim: number; exact: boolean }[] = [];
      for (let j = i + 1; j < ordered.length; j++) {
        const p = ordered[j]!;
        if (assigned.has(p.url)) continue;
        const exact = Boolean(lead.html.contentHash && lead.html.contentHash === p.html.contentHash);
        let sim = exact ? 1 : 0;
        if (!exact) {
          const ps = leadSig && sig.get(p.url);
          if (!ps) continue;
          sim = minhashSimilarity(leadSig!, ps);
          if (sim < ctx.t.nearDuplicateSimilarity) continue;
          // MinHash can reach 100% without the text being identical; cap it so only real copies read as 100%.
          sim = Math.min(sim, 0.99);
        }
        members.push({ page: p, sim, exact });
      }
      if (!members.length) continue;
      assigned.add(lead.url);
      for (const m of members) assigned.add(m.page.url);
      groups.push({ lead, members });
    }

    const affected: AffectedItem[] = [];
    const handledByCanonical: { url: string; canonical: string }[] = [];
    let n = 0;
    for (const { lead, members } of groups) {
      for (const m of members) if (ctx.isCanonicalised(m.page)) handledByCanonical.push({ url: m.page.url, canonical: m.page.html.canonicals[0]! });
      const real = members.filter((m) => !ctx.isCanonicalised(m.page));
      if (!real.length) continue;
      n++;
      const size = real.length + 1;
      const groupLabel = `${lead.html.titles[0] ?? lead.url} (+${real.length} similar)`;
      const groupKey = `content-${lead.url}`;
      const leadExact = real.some((m) => m.exact);
      const leadSim = Math.max(...real.map((m) => m.sim));
      const rows = [{ page: lead, sim: leadSim, exact: leadExact }, ...real];
      for (const r of rows) {
        affected.push({
          url: r.page.url,
          details: { groupKey, groupLabel, groupSize: size, match: r.exact ? 'Exact' : 'Near-duplicate', similarity: Math.round(r.sim * 100) / 100, wordCount: r.page.html.wordCount },
        });
      }
    }
    return { affected, extra: handledByCanonical.length ? { handledByCanonical } : undefined, note: n ? `${n} group${n === 1 ? '' : 's'} of duplicate pages` : undefined };
  },
);
