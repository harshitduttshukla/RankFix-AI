import { SCORE_BANDS, SCORE_WEIGHTS } from './audit.config.js';
import type { Severity } from './types.js';

export interface ScoreInput {
  severity: Severity;
  unit: string;
  /** Distinct pages affected, ignored URLs excluded. 0 = passed. */
  affectedPages: number;
}

/**
 * Site Health 0–100. Each failing check multiplies the score by (1 − weight × spread), where
 * spread = minSpread + (1 − minSpread) × share of pages affected (site-level checks count as all pages).
 * Critical issues weigh most; one affected page still costs something; the score never goes below 0.
 */
export function computeScore(checks: ScoreInput[], totalPages: number): number {
  let score = 1;
  const total = Math.max(totalPages, 1);
  for (const c of checks) {
    if (c.affectedPages <= 0) continue;
    const share = c.unit === 'site' ? 1 : Math.min(1, c.affectedPages / total);
    const spread = SCORE_WEIGHTS.minSpread + (1 - SCORE_WEIGHTS.minSpread) * share;
    score *= 1 - SCORE_WEIGHTS[c.severity] * spread;
  }
  return Math.max(0, Math.min(100, Math.round(score * 100)));
}

export function scoreBand(score: number) {
  return SCORE_BANDS.find((b) => score >= b.min) ?? SCORE_BANDS[SCORE_BANDS.length - 1]!;
}

const IMPACT_WEIGHT = { HIGH: 3, MEDIUM: 2, LOW: 1 } as const;

/** "Top SEO issues": impact × pages affected. */
export const issuePriority = (impact: keyof typeof IMPACT_WEIGHT, affectedPages: number) => IMPACT_WEIGHT[impact] * affectedPages;
