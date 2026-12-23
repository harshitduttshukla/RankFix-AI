import { fetch } from 'undici';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

/** Google PageSpeed Insights (Lighthouse, mobile). Null when PAGESPEED_API_KEY is unset or the call fails. */
export interface PsiResult {
  performance: number | null;
  accessibility: number | null;
  bestPractices: number | null;
  seo: number | null;
  metrics: { fcpMs: number | null; lcpMs: number | null; tbtMs: number | null; cls: number | null; speedIndexMs: number | null; ttfbMs: number | null };
  /** Chrome UX Report (real visitors), when Google has enough data for the URL or origin. */
  field: { lcpMs: number | null; inpMs: number | null; cls: number | null; scope: 'url' | 'origin' } | null;
}

interface Audit {
  numericValue?: number;
}
interface PsiBody {
  lighthouseResult?: { categories?: Record<string, { score?: number | null }>; audits?: Record<string, Audit> };
  loadingExperience?: { metrics?: Record<string, { percentile?: number }>; origin_fallback?: boolean };
}

const pct = (v: number | null | undefined) => (typeof v === 'number' ? Math.round(v * 100) : null);
const num = (a: Audit | undefined) => (typeof a?.numericValue === 'number' ? Math.round(a.numericValue) : null);

export async function pageSpeed(url: string, timeoutMs = 75_000): Promise<PsiResult | null> {
  if (!env.PAGESPEED_API_KEY) return null;
  try {
    const api = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
    api.searchParams.set('url', url);
    api.searchParams.set('strategy', 'mobile');
    for (const c of ['performance', 'accessibility', 'best-practices', 'seo']) api.searchParams.append('category', c);
    api.searchParams.set('key', env.PAGESPEED_API_KEY);
    const res = await fetch(api, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) {
      logger.warn({ status: res.status }, 'PageSpeed Insights request failed');
      return null;
    }
    const body = (await res.json()) as PsiBody;
    const cat = body.lighthouseResult?.categories ?? {};
    const a = body.lighthouseResult?.audits ?? {};
    const fm = body.loadingExperience?.metrics;
    const clsAudit = a['cumulative-layout-shift']?.numericValue;
    return {
      performance: pct(cat['performance']?.score),
      accessibility: pct(cat['accessibility']?.score),
      bestPractices: pct(cat['best-practices']?.score),
      seo: pct(cat['seo']?.score),
      metrics: {
        fcpMs: num(a['first-contentful-paint']),
        lcpMs: num(a['largest-contentful-paint']),
        tbtMs: num(a['total-blocking-time']),
        cls: typeof clsAudit === 'number' ? Math.round(clsAudit * 1000) / 1000 : null,
        speedIndexMs: num(a['speed-index']),
        ttfbMs: num(a['server-response-time']),
      },
      field: fm
        ? {
            lcpMs: fm['LARGEST_CONTENTFUL_PAINT_MS']?.percentile ?? null,
            inpMs: fm['INTERACTION_TO_NEXT_PAINT']?.percentile ?? null,
            cls: typeof fm['CUMULATIVE_LAYOUT_SHIFT_SCORE']?.percentile === 'number' ? fm['CUMULATIVE_LAYOUT_SHIFT_SCORE'].percentile / 100 : null,
            scope: body.loadingExperience?.origin_fallback ? 'origin' : 'url',
          }
        : null,
    };
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'PageSpeed Insights unavailable');
    return null;
  }
}
