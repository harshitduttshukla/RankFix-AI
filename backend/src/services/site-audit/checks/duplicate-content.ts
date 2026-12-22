import { defineCheck, type Page } from './helpers.js';
import { simhashSimilarity } from '../similarity.js';
import type { AffectedItem } from '../types.js';

/**
 * Exact duplicates (same content hash) and near-duplicates (SimHash similarity ≥ threshold), clustered with
 * union-find. Noindex pages are not compared; pages canonicalised to another URL are not counted; they are listed as handled by canonical.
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
    const eligible = ctx.pages.filter((p) => !p.html.noindex && p.html.wordCount >= ctx.t.duplicateContentMinWords && (p.html.contentHash || p.html.simhash));
    const parent = new Map<string, string>(eligible.map((p) => [p.url, p.url]));
    const find = (x: string): string => {
      const px = parent.get(x)!;
      if (px === x) return x;
      const r = find(px);
      parent.set(x, r);
      return r;
    };
    const union = (a: string, b: string) => parent.set(find(a), find(b));
    const pairSimilarity = new Map<string, number>(); // url → best similarity to another member
    const exact = new Set<string>(); // urls whose text is byte-identical to another page's

    const byHash = new Map<string, Page[]>();
    for (const p of eligible) if (p.html.contentHash) (byHash.get(p.html.contentHash) ?? byHash.set(p.html.contentHash, []).get(p.html.contentHash)!).push(p);
    for (const group of byHash.values()) {
      for (let i = 1; i < group.length; i++) union(group[0]!.url, group[i]!.url);
      if (group.length > 1) for (const p of group) {
        pairSimilarity.set(p.url, 1);
        exact.add(p.url);
      }
    }
    const hashed = eligible.filter((p) => p.html.simhash).slice(0, 5000);
    for (let i = 0; i < hashed.length; i++) {
      for (let j = i + 1; j < hashed.length; j++) {
        const a = hashed[i]!;
        const b = hashed[j]!;
        if (a.html.contentHash && a.html.contentHash === b.html.contentHash) continue;
        const sim = simhashSimilarity(a.html.simhash!, b.html.simhash!);
        if (sim < ctx.t.nearDuplicateSimilarity) continue;
        union(a.url, b.url);
        // SimHash can reach 100% without the text being identical; cap it so only real copies read as 100%.
        const shown = Math.min(sim, 0.99);
        for (const p of [a, b]) pairSimilarity.set(p.url, Math.max(pairSimilarity.get(p.url) ?? 0, shown));
      }
    }

    const clusters = new Map<string, Page[]>();
    for (const p of eligible) {
      const root = find(p.url);
      (clusters.get(root) ?? clusters.set(root, []).get(root)!).push(p);
    }
    const affected: AffectedItem[] = [];
    const handledByCanonical: { url: string; canonical: string }[] = [];
    let n = 0;
    for (const cluster of clusters.values()) {
      if (cluster.length < 2) continue;
      const real = cluster.filter((p) => !ctx.isCanonicalised(p));
      for (const p of cluster) if (ctx.isCanonicalised(p)) handledByCanonical.push({ url: p.url, canonical: p.html.canonicals[0]! });
      if (real.length < 2) continue;
      n++;
      const lead = real[0]!;
      const groupLabel = `${lead.html.titles[0] ?? lead.url} (+${real.length - 1} similar)`;
      for (const p of real) {
        const sim = pairSimilarity.get(p.url) ?? 1;
        affected.push({
          url: p.url,
          details: { groupKey: `content-${find(p.url)}`, groupLabel, groupSize: real.length, match: exact.has(p.url) ? 'Exact' : 'Near-duplicate', similarity: Math.round(sim * 100) / 100, wordCount: p.html.wordCount },
        });
      }
    }
    return { affected, extra: handledByCanonical.length ? { handledByCanonical } : undefined, note: n ? `${n} group${n === 1 ? '' : 's'} of duplicate pages` : undefined };
  },
);
