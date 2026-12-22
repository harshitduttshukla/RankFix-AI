import { chromium, type Browser, type Route } from 'playwright';
import { fetch } from 'undici';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { safeFetch, type NetworkPolicy } from '../crawler/safe-fetch.js';
import { MOBILE_UA_PREFIX } from './audit.config.js';

export type Device = 'desktop' | 'mobile';

export interface SpeedResult {
  url: string;
  device: Device;
  ttfbMs: number | null;
  fcpMs: number | null;
  lcpMs: number | null;
  loadMs: number | null;
  pageBytes: number | null;
  requests: number | null;
  causes: string[];
  error: string | null;
}

export interface SpeedTesterLike {
  measure(url: string, device: Device, hints: { compressed: boolean }): Promise<SpeedResult>;
  close(): Promise<void>;
}

/** Simulated network per device (Lighthouse-style "simulated throttling"): latency per request + bandwidth. */
const PROFILES = {
  desktop: { rttMs: 40, bytesPerMs: 1250, cpuSlowdown: 1, viewport: { width: 1350, height: 940 }, mobile: false }, // ~10 Mbps
  mobile: { rttMs: 150, bytesPerMs: 200, cpuSlowdown: 4, viewport: { width: 412, height: 823 }, mobile: true }, // ~1.6 Mbps, slow 4G
} as const;

const BIG_IMAGE_BYTES = 300 * 1024;
const BIG_IMAGES_TOTAL = 1024 * 1024;
const HEAVY_PAGE_BYTES = 3 * 1024 * 1024;
const SLOW_TTFB_MS = 800;

/** Collect LCP before any page script runs. */
const LCP_INIT = `window.__rfLcp = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__rfLcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch {}`;

/**
 * Lab speed measurement in headless Chromium. Like the crawler's renderer, the browser never reaches the
 * network itself: every GET goes through safeFetch (SSRF-checked, capped) and is fulfilled into the page,
 * with the device's simulated latency/bandwidth added. Numbers are lab estimates, not field (CrUX) data.
 */
export class SpeedTester implements SpeedTesterLike {
  private browser: Browser | null = null;

  constructor(private readonly opts: { userAgent: string; timeoutMs: number; policy?: NetworkPolicy }) {}

  async measure(url: string, device: Device, hints: { compressed: boolean }): Promise<SpeedResult> {
    const profile = PROFILES[device];
    const empty: SpeedResult = { url, device, ttfbMs: null, fcpMs: null, lcpMs: null, loadMs: null, pageBytes: null, requests: null, causes: [], error: null };
    try {
      this.browser ??= await chromium.launch({ headless: true, args: ['--disable-dev-shm-usage', '--no-first-run'] });
      const context = await this.browser.newContext({
        userAgent: device === 'mobile' ? `${MOBILE_UA_PREFIX} (compatible; ${this.opts.userAgent})` : this.opts.userAgent,
        viewport: profile.viewport,
        isMobile: profile.mobile,
        hasTouch: profile.mobile,
        deviceScaleFactor: profile.mobile ? 2.6 : 1,
        serviceWorkers: 'block',
        acceptDownloads: false,
      });
      let bytes = 0;
      let requests = 0;
      let imageBytes = 0;
      let bigImage = false;
      try {
        await context.routeWebSocket(/.*/, (ws) => ws.close());
        await context.route('**/*', async (route: Route) => {
          const req = route.request();
          if (req.method() !== 'GET') return route.abort('blockedbyclient');
          try {
            const res = await safeFetch(req.url(), { userAgent: this.opts.userAgent, timeoutMs: this.opts.timeoutMs, maxBytes: 15 * 1024 * 1024, maxRedirects: 5, accept: req.headers()['accept'], policy: this.opts.policy });
            requests++;
            bytes += res.body.length;
            if (req.resourceType() === 'image') {
              imageBytes += res.body.length;
              if (res.body.length > BIG_IMAGE_BYTES) bigImage = true;
            }
            await new Promise((r) => setTimeout(r, profile.rttMs + res.body.length / profile.bytesPerMs));
            await route.fulfill({ status: res.status, headers: res.contentType ? { 'content-type': res.contentType } : {}, body: res.body });
          } catch {
            await route.abort('failed').catch(() => {});
          }
        });
        await context.addInitScript(LCP_INIT);
        const page = await context.newPage();
        if (profile.cpuSlowdown > 1) {
          const cdp = await context.newCDPSession(page);
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuSlowdown });
        }
        await page.goto(url, { waitUntil: 'load', timeout: this.opts.timeoutMs });
        await page.waitForTimeout(300); // let the last LCP candidate settle
        const m = await page.evaluate(() => {
          const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
          const fcp = performance.getEntriesByName('first-contentful-paint')[0];
          const blocking = [...document.querySelectorAll('head script[src]:not([async]):not([defer]):not([type="module"]), head link[rel="stylesheet"]')].length;
          return {
            ttfb: nav ? nav.responseStart - nav.startTime : null,
            load: nav && nav.loadEventEnd > 0 ? nav.loadEventEnd - nav.startTime : null,
            fcp: fcp ? fcp.startTime : null,
            lcp: (window as unknown as { __rfLcp: number }).__rfLcp || null,
            blocking,
          };
        });
        const causes: string[] = [];
        if (bigImage || imageBytes > BIG_IMAGES_TOTAL) causes.push('big_images');
        if (m.blocking > 3) causes.push('render_blocking_scripts');
        if (!hints.compressed) causes.push('no_compression');
        if (m.ttfb !== null && m.ttfb > SLOW_TTFB_MS) causes.push('slow_server');
        if (bytes > HEAVY_PAGE_BYTES) causes.push('heavy_page');
        const r = (n: number | null) => (n === null ? null : Math.round(n));
        return { ...empty, ttfbMs: r(m.ttfb), fcpMs: r(m.fcp), lcpMs: r(m.lcp ?? m.fcp), loadMs: r(m.load), pageBytes: bytes, requests, causes };
      } finally {
        await context.close().catch(() => {});
      }
    } catch (err) {
      logger.warn({ url, device, err: (err as Error).message }, 'Speed test failed');
      return { ...empty, error: (err as Error).message.slice(0, 300) };
    }
  }

  async close() {
    const b = this.browser;
    this.browser = null;
    await b?.close().catch(() => {});
  }
}

/** Optional Google PageSpeed Insights (mobile) performance score. Null when the key is unset or the call fails. */
export async function pageSpeedScore(url: string): Promise<number | null> {
  if (!env.PAGESPEED_API_KEY) return null;
  try {
    const api = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
    api.searchParams.set('url', url);
    api.searchParams.set('strategy', 'mobile');
    api.searchParams.set('category', 'performance');
    api.searchParams.set('key', env.PAGESPEED_API_KEY);
    const res = await fetch(api, { signal: AbortSignal.timeout(90_000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { lighthouseResult?: { categories?: { performance?: { score?: number } } } };
    const score = body.lighthouseResult?.categories?.performance?.score;
    return typeof score === 'number' ? Math.round(score * 100) : null;
  } catch {
    return null;
  }
}
