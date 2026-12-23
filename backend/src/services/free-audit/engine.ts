import { logger } from '../../utils/logger.js';
import { CONTENT_RULES, HTML_RULES } from './rules/content.js';
import { CORE_RULES } from './rules/core.js';
import { mainText, words } from './rules/helpers.js';
import { A11Y_RULES, IMAGE_RULES, MOBILE_RULES } from './rules/media.js';
import { AI_RULES, EEAT_RULES, I18N_RULES, LINK_RULES, SCHEMA_RULES, SOCIAL_RULES } from './rules/meta.js';
import { PERF_RULES, REDIRECT_RULES, SECURITY_RULES, URL_RULES } from './rules/tech.js';
import { applyCaps, categoryScore, gradeOf, labPerformanceScore, overallScore, scoreCaps, scoreCategories } from './score.js';
import type { PsiResult } from './psi.js';
import type { FreeAuditReport, PageData, Rule, RuleResult } from './types.js';

export const RULES: Rule[] = [
  ...CORE_RULES,
  ...CONTENT_RULES,
  ...PERF_RULES,
  ...LINK_RULES,
  ...IMAGE_RULES,
  ...SECURITY_RULES,
  ...A11Y_RULES,
  ...SCHEMA_RULES,
  ...SOCIAL_RULES,
  ...EEAT_RULES,
  ...URL_RULES,
  ...MOBILE_RULES,
  ...HTML_RULES,
  ...REDIRECT_RULES,
  ...AI_RULES,
  ...I18N_RULES,
];

{
  const seen = new Set<string>();
  for (const r of RULES) {
    if (seen.has(r.id)) throw new Error(`Duplicate free-audit rule id: ${r.id}`);
    seen.add(r.id);
  }
}

/** Runs every rule; a rule that throws is reported as not applicable instead of stopping the audit. */
export function runRules(p: PageData, rules: Rule[] = RULES): RuleResult[] {
  return rules.map((r) => {
    let o;
    try {
      o = r.run(p);
    } catch (err) {
      logger.warn({ rule: r.id, err: (err as Error).message }, 'Free audit rule failed');
      o = { s: 'na' as const, m: 'This check could not run on this page.' };
    }
    return { id: r.id, cat: r.cat, name: r.name, weight: r.weight, status: o.s, message: o.m, fix: o.s === 'pass' || o.s === 'na' ? '' : r.fix, items: o.items ?? [] };
  });
}

export function buildReport(p: PageData, opts: { startedAt: number; hasScreenshot: boolean; psi?: PsiResult | null }): FreeAuditReport {
  const rules = runRules(p);
  const categories = scoreCategories(rules);
  const uncapped = overallScore(categories);
  const caps = scoreCaps(p);
  const { score, binding } = applyCaps(uncapped, caps);
  const scored = rules.filter((r) => r.status !== 'na' && r.weight > 0);
  const catScore = (id: string) => categories.find((c) => c.id === id)?.score ?? null;
  const mean = (ids: string[]) => {
    const v = ids.map(catScore).filter((x): x is number => x !== null);
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
  };
  const m = p.rendered?.metrics ?? null;
  const psi = opts.psi ?? null;
  const seoRules = rules.filter((r) => ['core', 'content', 'links', 'url', 'i18n'].includes(r.cat));
  return {
    version: 1,
    url: p.requestedUrl,
    finalUrl: p.url,
    status: p.status,
    fetchedAt: new Date().toISOString(),
    durationMs: Date.now() - opts.startedAt,
    score,
    grade: gradeOf(score),
    uncappedScore: uncapped,
    caps: binding,
    categories,
    rules,
    totals: {
      checks: rules.length,
      passed: scored.filter((r) => r.status === 'pass').length,
      warnings: scored.filter((r) => r.status === 'warn').length,
      failed: scored.filter((r) => r.status === 'fail').length,
      notApplicable: rules.length - scored.length,
    },
    // TTFB from the direct fetch, the same number the cwv-ttfb check judges (the browser's reuses a warm connection).
    lab: m ? { ...m, ttfbMs: p.ttfbMs, pageBytes: p.rendered!.resources.reduce((a, r) => a + r.bytes, 0), requests: p.rendered!.resources.length } : null,
    lighthouse: psi
      ? { source: 'pagespeed', performance: psi.performance, accessibility: psi.accessibility, bestPractices: psi.bestPractices, seo: psi.seo, metrics: psi.metrics, field: psi.field }
      : {
          source: 'estimate',
          performance: m ? labPerformanceScore(m) : null,
          accessibility: catScore('a11y'),
          bestPractices: mean(['security', 'html']),
          seo: categoryScore(seoRules),
          metrics: null,
          field: null,
        },
    page: {
      title: p.$('title').first().text().trim() || null,
      description: p.$('meta[name="description" i]').attr('content')?.trim() || null,
      h1: p.r$('h1').first().text().replace(/\s+/g, ' ').trim() || null,
      words: words(mainText(p.r$)).length,
      lang: p.$('html').attr('lang') ?? null,
    },
    hasScreenshot: opts.hasScreenshot,
  };
}
