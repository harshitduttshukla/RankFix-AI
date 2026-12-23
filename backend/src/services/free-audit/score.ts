import { isNoindex, mainText, robotsAllows, words } from './rules/helpers.js';
import type { CategoryId, CategoryResult, Grade, LabMetrics, PageData, RuleResult, ScoreCap } from './types.js';

/** Category weights (sum 100). Tune here; every report recomputes from these. */
export const CATEGORIES: { id: CategoryId; name: string; weight: number }[] = [
  { id: 'core', name: 'Core SEO', weight: 15 },
  { id: 'content', name: 'Content', weight: 12 },
  { id: 'perf', name: 'Performance', weight: 12 },
  { id: 'links', name: 'Links', weight: 8 },
  { id: 'images', name: 'Images', weight: 8 },
  { id: 'security', name: 'Security', weight: 8 },
  { id: 'a11y', name: 'Accessibility', weight: 6 },
  { id: 'schema', name: 'Structured data', weight: 6 },
  { id: 'social', name: 'Social tags', weight: 5 },
  { id: 'eeat', name: 'Trust (E-E-A-T)', weight: 5 },
  { id: 'url', name: 'URL structure', weight: 4 },
  { id: 'mobile', name: 'Mobile', weight: 3 },
  { id: 'html', name: 'HTML & rendering', weight: 2 },
  { id: 'redirect', name: 'Redirects', weight: 2 },
  { id: 'ai', name: 'AI search readiness', weight: 2 },
  { id: 'i18n', name: 'Languages', weight: 2 },
];

const STATUS_POINTS = { pass: 100, warn: 50, fail: 0 } as const;

export function gradeOf(score: number): Grade {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 50) return 'D';
  return 'F';
}

/** Rule-weighted average of pass/warn/fail; null when every rule was not applicable. */
export function categoryScore(rules: RuleResult[]): number | null {
  let total = 0;
  let weight = 0;
  for (const r of rules) {
    if (r.status === 'na' || r.weight === 0) continue;
    total += STATUS_POINTS[r.status] * r.weight;
    weight += r.weight;
  }
  return weight ? Math.round(total / weight) : null;
}

export function scoreCategories(rules: RuleResult[]): CategoryResult[] {
  return CATEGORIES.map((c) => {
    const mine = rules.filter((r) => r.cat === c.id);
    const score = categoryScore(mine);
    return {
      ...c,
      score,
      grade: score === null ? null : gradeOf(score),
      passed: mine.filter((r) => r.status === 'pass').length,
      warnings: mine.filter((r) => r.status === 'warn').length,
      failed: mine.filter((r) => r.status === 'fail').length,
      notApplicable: mine.filter((r) => r.status === 'na').length,
    };
  });
}

export function overallScore(categories: CategoryResult[]): number {
  let total = 0;
  let weight = 0;
  for (const c of categories) {
    if (c.score === null) continue;
    total += c.score * c.weight;
    weight += c.weight;
  }
  return weight ? Math.round(total / weight) : 0;
}

/**
 * Conditions no on-page work outweighs. An average of sixteen categories cannot say "nothing else matters":
 * a noindex page with good headers would still score in the 90s. While one holds, the score is held at its ceiling.
 */
export function scoreCaps(p: PageData): ScoreCap[] {
  const caps: ScoreCap[] = [];
  if (isNoindex(p)) caps.push({ id: 'noindex', ceiling: 20, reason: 'A noindex directive keeps this page out of Google’s index.' });
  if (!robotsAllows(p.robotsTxt, 'Googlebot', p.url)) caps.push({ id: 'robots-disallowed', ceiling: 20, reason: 'robots.txt stops Googlebot from fetching this page.' });
  const hasTitle = p.r$('title').first().text().trim().length > 0;
  const n = words(mainText(p.r$)).length;
  if (n < 20 && !hasTitle) caps.push({ id: 'empty-page', ceiling: 30, reason: `No <title> and ${n} words of content: nothing for a search engine to index.` });
  else if (n < 20) caps.push({ id: 'thin-content', ceiling: 49, reason: `Only ${n} words of main content: too little to match any search.` });
  else if (!hasTitle) caps.push({ id: 'no-title', ceiling: 69, reason: 'No <title>: search engines will write their own headline.' });
  if (p.status >= 400) caps.push({ id: 'error-status', ceiling: 20, reason: `The page returns HTTP ${p.status}.` });
  return caps;
}

export function applyCaps(score: number, caps: ScoreCap[]): { score: number; binding: ScoreCap[] } {
  const binding = caps.filter((c) => c.ceiling < score).sort((a, b) => a.ceiling - b.ceiling);
  return { score: binding.length ? binding[0]!.ceiling : score, binding };
}

/* ------------------------------------------------- Lighthouse-style lab performance score */

function erfc(x: number): number {
  // Abramowitz–Stegun 7.1.26, |error| < 1.5e-7
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}

/** Log-normal curve through (p10 → 0.9, median → 0.5), as Lighthouse scores each metric. */
function curve(value: number, p10: number, median: number): number {
  if (value <= 0) return 1;
  const sigma = Math.log(median / p10) / 1.28155;
  return Math.min(1, Math.max(0, 0.5 * erfc(Math.log(value / median) / (Math.SQRT2 * sigma))));
}

/** Mobile thresholds and weights of Lighthouse 10+ (Speed Index left out: it needs a filmstrip). */
export function labPerformanceScore(m: LabMetrics): number | null {
  const parts: [number | null, number, number, number][] = [
    [m.fcpMs, 1800, 3000, 10],
    [m.lcpMs, 2500, 4000, 25],
    [m.tbtMs, 200, 600, 30],
    [m.cls, 0.1, 0.25, 25],
  ];
  let total = 0;
  let weight = 0;
  for (const [v, p10, med, w] of parts) {
    if (v === null) continue;
    total += (v === 0 ? 1 : curve(v, p10, med)) * w;
    weight += w;
  }
  return weight ? Math.round((total / weight) * 100) : null;
}
