import { load } from 'cheerio';
import { chromium, type Browser, type Route } from 'playwright';
import { logger } from '../../utils/logger.js';
import { decodeBody, FetchError, isHtmlContentType, safeFetch, type NetworkPolicy } from '../crawler/safe-fetch.js';
import { MOBILE_UA_PREFIX } from '../site-audit/audit.config.js';
import { alternateHostUrl, checkSsl } from '../site-audit/site-probes.js';
import type { PageData, ProbeFacts, RenderFacts, Resource } from './types.js';

/*
 * Gathers everything the rules read about one URL: the served HTML and headers, one throttled mobile render
 * (lab metrics, screenshot, console errors, resources), and a few origin probes (robots.txt, llms.txt, sitemap,
 * http:// and www twins, a 404 probe, TLS). The browser never reaches the network itself: every request goes
 * through safeFetch (SSRF-checked, size and time capped), as in the crawler and the speed test.
 */

export interface CollectOptions {
  userAgent: string;
  timeoutMs: number;
  policy?: NetworkPolicy;
  /** Null skips the render (tests, or a page that is not HTML). */
  renderer: PageRenderer | null;
  maxImageChecks?: number;
  maxLinkChecks?: number;
}

export interface PageRenderer {
  render(url: string): Promise<{ facts: RenderFacts; screenshot: Buffer | null }>;
  close(): Promise<void>;
}

export class CollectError extends Error {
  constructor(
    readonly code: 'FETCH_FAILED' | 'NOT_HTML' | 'BLOCKED_URL',
    message: string,
  ) {
    super(message);
  }
}

const MAX_HTML = 5 * 1024 * 1024;

function headerRecord(h: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  h.forEach((v, k) => (out[k.toLowerCase()] = v));
  return out;
}

async function probe(url: string, opts: CollectOptions, maxBytes = 512 * 1024): Promise<ProbeFacts | null> {
  try {
    const res = await safeFetch(url, { userAgent: opts.userAgent, timeoutMs: Math.min(opts.timeoutMs, 10_000), maxBytes, maxRedirects: 5, policy: opts.policy });
    return { status: res.status, firstStatus: res.hops[0]?.status ?? res.status, finalUrl: res.finalUrl, contentType: res.contentType, body: decodeBody(res.body, res.contentType) };
  } catch (err) {
    const hops = err instanceof FetchError ? err.details?.hops : undefined;
    if (hops?.length) return { status: 0, firstStatus: hops[0]!.status, finalUrl: err instanceof FetchError ? (err.details?.location ?? url) : url, contentType: '', body: '' };
    return null;
  }
}

async function head(url: string, opts: CollectOptions) {
  try {
    const res = await safeFetch(url, { userAgent: opts.userAgent, method: 'GET', timeoutMs: Math.min(opts.timeoutMs, 8_000), maxBytes: 8 * 1024 * 1024, maxRedirects: 5, policy: opts.policy });
    return { status: res.status, bytes: res.body.length, contentType: res.contentType, redirected: res.redirects.length > 0 };
  } catch (err) {
    const hops = err instanceof FetchError ? err.details?.hops : undefined;
    return { status: hops?.[0]?.status ?? 0, bytes: 0, contentType: '', redirected: Boolean(hops?.length) };
  }
}

async function pool<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) {
        const n = i++;
        out[n] = await fn(items[n]!);
      }
    }),
  );
  return out;
}

function sitemapUrls(robotsTxt: string | null, origin: string): string[] {
  const declared = (robotsTxt ?? '')
    .split(/\r?\n/)
    .map((l) => /^\s*sitemap\s*:\s*(\S+)/i.exec(l)?.[1])
    .filter((u): u is string => Boolean(u));
  return declared.length ? declared.slice(0, 2) : [`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`];
}

export async function collectPage(rawUrl: string, opts: CollectOptions): Promise<{ data: PageData; screenshot: Buffer | null }> {
  let res;
  try {
    res = await safeFetch(rawUrl, { userAgent: opts.userAgent, timeoutMs: opts.timeoutMs, maxBytes: MAX_HTML, maxRedirects: 10, policy: opts.policy, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8' });
  } catch (err) {
    if (err instanceof FetchError && (err.code === 'SSRF_BLOCKED' || err.code === 'INVALID_URL')) throw new CollectError('BLOCKED_URL', 'This address cannot be audited');
    throw new CollectError('FETCH_FAILED', err instanceof FetchError ? err.message : 'The page could not be fetched');
  }
  if (!isHtmlContentType(res.contentType)) throw new CollectError('NOT_HTML', `The address returned ${res.contentType || 'no content type'}, not an HTML page`);

  const html = decodeBody(res.body, res.contentType);
  const url = res.finalUrl;
  const origin = new URL(url).origin;
  const $ = load(html);

  const imgUrls = [
    ...new Set(
      $('img[src]')
        .map((_, el) => $(el).attr('src'))
        .get()
        .map((s) => {
          try {
            return new URL(s, url).toString();
          } catch {
            return null;
          }
        })
        .filter((s): s is string => Boolean(s) && /^https?:/.test(s!)),
    ),
  ].slice(0, opts.maxImageChecks ?? 25);
  const linkUrls = [
    ...new Set(
      $('a[href]')
        .map((_, el) => $(el).attr('href'))
        .get()
        .map((s) => {
          try {
            const u = new URL(s, url);
            u.hash = '';
            return u.toString();
          } catch {
            return null;
          }
        })
        .filter((s): s is string => Boolean(s) && /^https?:/.test(s!) && s !== url),
    ),
  ].slice(0, opts.maxLinkChecks ?? 30);

  const httpUrl = url.startsWith('https://') ? url.replace(/^https:/, 'http:') : null;
  const [robots, llms, httpVersion, hostTwin, notFound, ssl, imageChecks, linkChecks, render] = await Promise.all([
    probe(`${origin}/robots.txt`, opts),
    probe(`${origin}/llms.txt`, opts),
    httpUrl ? probe(httpUrl, opts, 4 * 1024 * 1024) : Promise.resolve(null),
    probe(alternateHostUrl(origin), opts, 4 * 1024 * 1024),
    probe(`${origin}/rankfix-404-check-${Date.now().toString(36)}`, opts, 4 * 1024 * 1024),
    url.startsWith('https://') ? checkSsl(origin, { timeoutMs: 8_000, policy: opts.policy }) : Promise.resolve(null),
    pool(imgUrls, 6, async (u) => ({ url: u, ...(await head(u, opts)) })),
    pool(linkUrls, 6, async (u) => {
      const r = await head(u, opts);
      return { url: u, status: r.status, redirected: r.redirected, internal: new URL(u).origin === origin };
    }),
    opts.renderer
      ? opts.renderer.render(url).catch((err: Error) => {
          logger.warn({ url, err: err.message }, 'Free audit render failed');
          return null;
        })
      : Promise.resolve(null),
  ]);

  const robotsTxt = robots && robots.status === 200 && !/<html/i.test(robots.body.slice(0, 500)) ? robots.body : null;
  let sitemap: PageData['sitemap'] = null;
  for (const sm of sitemapUrls(robotsTxt, origin)) {
    const r = await probe(sm, opts, 4 * 1024 * 1024);
    if (r && r.status === 200) {
      const ok = /<(urlset|sitemapindex)[\s>]/i.test(r.body);
      sitemap = { url: sm, ok, urls: (r.body.match(/<loc>/gi) ?? []).length };
      break;
    }
  }

  const data: PageData = {
    requestedUrl: rawUrl,
    url,
    status: res.status,
    headers: headerRecord(res.headers),
    redirects: res.hops,
    html,
    bytes: res.body.length,
    ttfbMs: Math.round(res.timing.ttfbMs),
    totalMs: Math.round(res.timing.totalMs),
    contentType: res.contentType,
    $,
    r$: render ? load(render.facts.html) : $,
    rendered: render?.facts ?? null,
    robotsTxt,
    llmsTxt: llms,
    sitemap,
    httpVersion,
    hostTwin,
    notFoundProbe: notFound,
    ssl: ssl ? { validTo: ssl.validTo, daysLeft: ssl.daysLeft, error: ssl.error } : null,
    imageChecks,
    linkChecks,
  };
  return { data, screenshot: render?.screenshot ?? null };
}

/* ---------------------------------------------------------------- browser */

/**
 * A phone-sized viewport without network or CPU throttling: Core Web Vitals here are what this browser measured,
 * not a slow-4G simulation (Lighthouse's lab numbers come from PageSpeed Insights when a key is set).
 */
const MOBILE = { viewport: { width: 393, height: 852 } };

// __name: esbuild (tsx, vitest) wraps named functions with __name(); functions passed to page.evaluate need it in the page.
const OBSERVERS = `
window.__name = window.__name || ((f) => f);
window.__rf = { lcp: 0, lcpEl: null, cls: 0, tbt: 0 };
try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__rf.lcp = e.startTime; const el = e.element; window.__rf.lcpEl = el ? el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') : null; } }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch {}
try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__rf.cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch {}
try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__rf.tbt += Math.max(0, e.duration - 50); }).observe({ type: 'longtask', buffered: true }); } catch {}
`;

/** Runs in the page after load: layout facts the mobile rules need. */
function pageFacts() {
  const w = window as unknown as { __rf: { lcp: number; lcpEl: string | null; cls: number; tbt: number } };
  const vw = document.documentElement.clientWidth;
  const name = (el: Element) => el.tagName.toLowerCase() + (el.id ? `#${el.id}` : '') + (typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : '');
  const overflowing: string[] = [];
  for (const el of Array.from(document.body?.querySelectorAll('*') ?? [])) {
    const r = el.getBoundingClientRect();
    if (r.width > vw + 4 && overflowing.length < 10 && getComputedStyle(el).position !== 'fixed') overflowing.push(name(el));
  }
  let textNodes = 0;
  let small = 0;
  const walker = document.createTreeWalker(document.body ?? document.documentElement, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.textContent?.trim() ?? '';
    if (t.length < 3 || !n.parentElement) continue;
    const cs = getComputedStyle(n.parentElement);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    textNodes++;
    if (parseFloat(cs.fontSize) < 12) small++;
  }
  const smallTapTargets: string[] = [];
  for (const el of Array.from(document.querySelectorAll('a[href], button, input, select, textarea'))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && (r.width < 24 || r.height < 24) && smallTapTargets.length < 50) smallTapTargets.push(name(el));
  }
  let interstitial: string | null = null;
  for (const el of Array.from(document.querySelectorAll('body *'))) {
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width * r.height > vw * window.innerHeight * 0.5) {
      interstitial = name(el);
      break;
    }
  }
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const fcp = performance.getEntriesByName('first-contentful-paint')[0];
  return {
    mobile: {
      viewportWidth: vw,
      scrollWidth: document.documentElement.scrollWidth,
      overflowing,
      smallTextShare: textNodes ? small / textNodes : 0,
      textNodes,
      smallTapTargets,
      interstitial,
      words: (document.body?.innerText ?? '').split(/\s+/).filter(Boolean).length,
    },
    metrics: {
      ttfbMs: nav ? nav.responseStart - nav.startTime : null,
      fcpMs: fcp ? fcp.startTime : null,
      lcpMs: w.__rf.lcp || (fcp ? fcp.startTime : null),
      cls: w.__rf.cls,
      tbtMs: w.__rf.tbt,
      loadMs: nav && nav.loadEventEnd > 0 ? nav.loadEventEnd - nav.startTime : null,
    },
    lcpElement: w.__rf.lcpEl,
  };
}

export class BrowserRenderer implements PageRenderer {
  private browser: Browser | null = null;

  constructor(private readonly opts: { userAgent: string; timeoutMs: number; policy?: NetworkPolicy }) {}

  async render(url: string): Promise<{ facts: RenderFacts; screenshot: Buffer | null }> {
    this.browser ??= await chromium.launch({ headless: true, args: ['--disable-dev-shm-usage', '--no-first-run'] });
    const context = await this.browser.newContext({
      userAgent: `${MOBILE_UA_PREFIX} (compatible; ${this.opts.userAgent})`,
      viewport: MOBILE.viewport,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    const resources: Resource[] = [];
    const failedRequests: { url: string; status: number }[] = [];
    const consoleErrors: string[] = [];
    try {
      await context.routeWebSocket(/.*/, (ws) => ws.close());
      await context.route('**/*', async (route: Route) => {
        const req = route.request();
        if (req.method() !== 'GET') return route.abort('blockedbyclient');
        try {
          const r = await safeFetch(req.url(), { userAgent: this.opts.userAgent, timeoutMs: Math.min(this.opts.timeoutMs, 15_000), maxBytes: 15 * 1024 * 1024, maxRedirects: 5, accept: req.headers()['accept'], policy: this.opts.policy });
          resources.push({
            url: req.url(),
            type: req.resourceType(),
            status: r.status,
            bytes: r.body.length,
            contentType: r.contentType,
            encoding: r.headers.get('content-encoding'),
            cacheControl: r.headers.get('cache-control'),
            redirected: r.redirects.length > 0,
          });
          if (r.status >= 400) failedRequests.push({ url: req.url(), status: r.status });
          await route.fulfill({ status: r.status, headers: r.contentType ? { 'content-type': r.contentType } : {}, body: r.body });
        } catch {
          failedRequests.push({ url: req.url(), status: 0 });
          await route.abort('failed').catch(() => {});
        }
      });
      await context.addInitScript(OBSERVERS);
      const page = await context.newPage();
      page.on('console', (msg) => {
        if (msg.type() === 'error' && consoleErrors.length < 20) consoleErrors.push(msg.text().slice(0, 200));
      });
      page.on('pageerror', (err) => {
        if (consoleErrors.length < 20) consoleErrors.push(err.message.slice(0, 200));
      });
      await page.goto(url, { waitUntil: 'load', timeout: this.opts.timeoutMs });
      await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
      const f = await page.evaluate(pageFacts);
      const outlineNone = await page
        .evaluate(() => {
          for (const sheet of Array.from(document.styleSheets)) {
            let rules: CSSRuleList;
            try {
              rules = sheet.cssRules;
            } catch {
              continue;
            }
            for (const r of Array.from(rules)) if (r instanceof CSSStyleRule && /:focus(?!-within)/.test(r.selectorText) && /outline\s*:\s*(none|0)/.test(r.cssText) && !/box-shadow|border/.test(r.cssText)) return true;
          }
          return false;
        })
        .catch(() => false);
      const screenshot = await page.screenshot({ type: 'jpeg', quality: 70, fullPage: false }).catch(() => null);
      const round = (n: number | null) => (n === null ? null : Math.round(n));
      return {
        facts: {
          html: await page.content(),
          finalUrl: page.url(),
          consoleErrors,
          failedRequests,
          resources,
          metrics: {
            ttfbMs: round(f.metrics.ttfbMs),
            fcpMs: round(f.metrics.fcpMs),
            lcpMs: round(f.metrics.lcpMs),
            cls: f.metrics.cls === null ? null : Math.round(f.metrics.cls * 1000) / 1000,
            tbtMs: round(f.metrics.tbtMs),
            loadMs: round(f.metrics.loadMs),
          },
          mobile: f.mobile,
          outlineNone,
          lcpElement: f.lcpElement,
        },
        screenshot,
      };
    } finally {
      await context.close().catch(() => {});
    }
  }

  async close() {
    const b = this.browser;
    this.browser = null;
    await b?.close().catch(() => {});
  }
}
