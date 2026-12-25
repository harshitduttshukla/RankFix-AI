import { Prisma, type SiteAuditStatus } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { auditRepository } from '../../repositories/audit.repository.js';
import { siteAuditRepository } from '../../repositories/site-audit.repository.js';
import { logger } from '../../utils/logger.js';
import { crawlerConfig } from '../crawler/config.js';
import type { Fetcher } from '../crawler/fetcher.js';
import { Renderer } from '../crawler/renderer.js';
import { loadRobotsTxt, RobotsRules, RobotsUnavailableError } from '../crawler/robots.service.js';
import { decodeBody, FetchError, isHtmlContentType, networkPolicy, safeFetch, type NetworkPolicy, type SafeFetchResult } from '../crawler/safe-fetch.js';
import { createScope, type CrawlScope } from '../crawler/scope.js';
import { defaultSitemapUrls, readSitemaps } from '../crawler/sitemap.service.js';
import { auditCrawlConfig, effectiveUserAgent, type AuditCrawlConfig } from './audit.config.js';
import { normalizeAuditUrl, pathOf, urlPattern } from './audit-url.js';
import { buildContext } from './context.js';
import { extractAuditFacts } from './page-facts.js';
import { storeResults, summarize } from './results.js';
import { runChecks } from './run-checks.js';
import { alternateHostUrl, checkSsl, probe } from './site-probes.js';
import { pageSpeedScore, SpeedTester, type SpeedResult, type SpeedTesterLike } from './speed.js';
import type { LinkFact, SiteFacts, UrlFact } from './types.js';
import { UrlChecker } from './url-checker.js';

export interface AuditRunOptions {
  policy?: NetworkPolicy;
  /** Test hooks. */
  renderer?: Pick<Renderer, 'render' | 'close'>;
  speedTester?: SpeedTesterLike | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const RETRYABLE = new Set(['TIMEOUT', 'NETWORK', 'DNS']);
const FLUSH_MS = 1000;

/** Glob (`*`) or substring match against the full URL. */
export function matchesPattern(url: string, pattern: string): boolean {
  const p = pattern.trim();
  if (!p) return false;
  if (!p.includes('*')) return url.includes(p);
  const re = new RegExp(p.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*'));
  return re.test(url);
}

type AuditRow = NonNullable<Awaited<ReturnType<typeof siteAuditRepository.loadForRun>>>;

class AuditRun {
  private readonly urls = new Map<string, UrlFact>();
  private readonly links: LinkFact[] = [];
  private readonly linkQueue: string[] = [];
  private readonly sitemapQueue: string[] = [];
  private readonly seen = new Set<string>();
  private readonly sitemapUrls = new Set<string>();
  private readonly resources = new Set<string>(); // internal non-page files + images
  private readonly externals = new Set<string>();
  private readonly patternCount = new Map<string, { discovered: number; examples: string[] }>();
  private readonly pathVariants = new Map<string, number>();
  private readonly scope: CrawlScope;
  private readonly ua: string;
  private readonly gate: () => Promise<void>;
  private readonly deadline: number;
  private robots: RobotsRules;
  private robotsDelay = 0;
  private stopReason: 'cancelled' | 'page_limit' | 'time_limit' | null = null;
  private inFlight = 0;
  private fetchedPages = 0;
  private failed = 0;
  private rendered = 0;
  private renderer: Pick<Renderer, 'render' | 'close'> | null = null;
  private lastFlush = 0;
  private site!: SiteFacts;

  constructor(
    private readonly audit: AuditRow,
    private readonly config: AuditCrawlConfig,
    private readonly opts: AuditRunOptions,
  ) {
    this.scope = createScope({ hostname: audit.website.hostname, blogPathPrefix: null });
    this.ua = effectiveUserAgent(config);
    this.robots = RobotsRules.allowAll(config.userAgent);
    let next = 0;
    this.gate = async () => {
      const now = Date.now();
      const at = Math.max(now, next);
      next = at + Math.max(this.config.delayMs, this.robotsDelay);
      if (at > now) await sleep(at - now);
    };
    this.deadline = Date.now() + config.maxDurationMs;
  }

  private get org() {
    return this.audit.website.organizationId;
  }

  private log(extra: Record<string, unknown>, msg: string) {
    logger.info({ auditId: this.audit.id, websiteId: this.audit.website.id, ...extra }, msg);
  }

  private norm(raw: string): string | null {
    const n = normalizeAuditUrl(raw);
    if (!n || !this.config.ignoreParams) return n;
    const u = new URL(n);
    u.search = '';
    return u.toString().replace(/\/$/, u.pathname === '/' ? '/' : '');
  }

  private allowed(url: string) {
    if (this.config.excludePatterns.some((p) => matchesPattern(url, p))) return false;
    if (this.config.includePatterns.length && url !== this.site.homepage && !this.config.includePatterns.some((p) => matchesPattern(url, p))) return false;
    return true;
  }

  private fetcher: Fetcher = (url, kind) =>
    safeFetch(url, {
      userAgent: this.ua,
      timeoutMs: this.config.requestTimeoutMs,
      maxBytes: kind === 'xml' ? 20 * 1024 * 1024 : this.config.maxResponseBytes,
      maxRedirects: this.config.maxRedirects,
      accept: kind === 'xml' ? 'application/xml,text/xml;q=0.9,*/*;q=0.5' : kind === 'text' ? 'text/plain,*/*;q=0.5' : undefined,
      inScope: this.scope.isSameSite,
      policy: this.opts.policy,
    });

  /** Queue an internal page URL (link discovery comes before sitemap URLs, so depth-first pages are not starved). */
  private enqueue(raw: string, from: 'link' | 'sitemap') {
    const url = this.norm(raw);
    if (!url || this.seen.has(url) || !this.scope.isSameSite(url)) return;
    if (!this.scope.isCandidate(url)) {
      this.resources.add(url);
      return;
    }
    if (!this.allowed(url)) return;
    const u = new URL(url);
    const pattern = urlPattern(url);
    if (u.search) {
      const pc = this.patternCount.get(pattern) ?? { discovered: 0, examples: [] };
      pc.discovered++;
      if (pc.examples.length < 5) pc.examples.push(url);
      this.patternCount.set(pattern, pc);
      const path = pathOf(url);
      const variants = (this.pathVariants.get(path) ?? 0) + 1;
      this.pathVariants.set(path, variants);
      if (variants > this.config.maxQueryVariantsPerPath) {
        this.site.limits.patternCapped++;
        return;
      }
    } else if (/\{n\}/.test(pattern)) {
      const k = `n:${pattern}`;
      const n = (this.pathVariants.get(k) ?? 0) + 1;
      this.pathVariants.set(k, n);
      if (n > this.config.maxUrlsPerPattern) {
        this.site.limits.patternCapped++;
        return;
      }
    }
    this.seen.add(url);
    (from === 'link' ? this.linkQueue : this.sitemapQueue).push(url);
  }

  private nextUrl() {
    return this.linkQueue.shift() ?? this.sitemapQueue.shift();
  }

  // ── discovery ──
  async discover(resume: boolean) {
    const origin = this.audit.website.baseUrl;
    const homepage = this.norm(origin) ?? origin;
    this.site = {
      origin,
      homepage,
      isHttps: origin.startsWith('https:'),
      robots: { status: 'missing', httpStatus: null, sitemaps: [], blocksAll: false },
      sitemap: { declaredInRobots: [], filesRead: [], errors: [], urlCount: 0, truncated: false },
      httpProbe: null,
      httpsProbe: null,
      altHostProbe: null,
      ssl: null,
      favicon: null,
      limits: { pageLimitReached: false, timeLimitReached: false, patternCapped: 0, urlChecksCapped: 0 },
      robotsBlocked: [],
      paramPatterns: [],
    };
    await siteAuditRepository.update(this.audit.id, { phase: 'discovery' });

    // robots.txt (status recorded for the robots check; 5xx/unreachable = do not crawl, like Google).
    let robotsStatus: number | null = null;
    const recordingFetcher: Fetcher = async (url, kind) => {
      const r = await this.fetcher(url, kind);
      robotsStatus = r.status;
      return r;
    };
    try {
      this.robots = await loadRobotsTxt(origin, recordingFetcher, this.config.userAgent);
    } catch (err) {
      if (err instanceof RobotsUnavailableError && !this.config.respectRobots) this.robots = RobotsRules.allowAll(this.config.userAgent);
      else if (err instanceof RobotsUnavailableError) throw new Error(`${err.message}. Fix robots.txt (or turn off "Respect robots.txt" in crawl settings) and run the audit again.`);
      else throw err;
      this.site.robots.status = 'unreachable';
    }
    if (this.site.robots.status !== 'unreachable') this.site.robots.status = this.robots.found ? 'found' : 'missing';
    this.site.robots.httpStatus = robotsStatus;
    this.site.robots.sitemaps = this.robots.getSitemaps();
    this.site.robots.blocksAll = !this.robots.isAllowed(homepage);
    this.robotsDelay = this.robots.crawlDelayMs() ?? 0;
    if (this.site.robots.blocksAll && this.config.respectRobots) {
      throw new Error(`robots.txt blocks ${this.config.userAgent} from the homepage. Allow the bot in robots.txt (or turn off "Respect robots.txt" in crawl settings) to audit this site.`);
    }

    // Sitemaps.
    const declared = this.robots.getSitemaps();
    const sitemaps = await readSitemaps(declared.length ? declared : defaultSitemapUrls(origin), this.fetcher, {
      isSameSite: this.scope.isSameSite,
      maxFiles: this.config.maxSitemapFiles,
      maxUrls: this.config.maxSitemapUrls,
    });
    this.site.sitemap = { declaredInRobots: declared, filesRead: sitemaps.filesRead, errors: sitemaps.errors, urlCount: sitemaps.entries.length, truncated: sitemaps.truncated };
    for (const e of sitemaps.entries) {
      const n = this.norm(e.url);
      if (n) this.sitemapUrls.add(n);
    }

    if (resume) await this.restore();

    if (this.audit.mode === 'single' && this.audit.targetUrl) {
      const target = this.norm(this.audit.targetUrl)!;
      if (!this.seen.has(target)) {
        this.seen.add(target);
        this.linkQueue.push(target);
      }
    } else {
      if (!this.seen.has(homepage)) {
        this.seen.add(homepage);
        this.linkQueue.unshift(homepage);
      }
      for (const u of this.sitemapUrls) this.enqueue(u, 'sitemap');
    }
    await siteAuditRepository.update(this.audit.id, { pagesDiscovered: this.seen.size });
    this.log({ discovered: this.seen.size, sitemaps: sitemaps.filesRead.length, robots: this.site.robots.status }, 'Audit discovery finished');
  }

  /** Resume after a worker restart: reload what was crawled and rebuild the frontier from stored links. */
  private async restore() {
    const [facts, links] = await Promise.all([siteAuditRepository.loadUrls(this.audit.id), siteAuditRepository.loadLinks(this.audit.id)]);
    for (const f of facts) {
      this.urls.set(f.url, f);
      this.seen.add(f.url);
      if (f.kind === 'page' && f.errorCode !== 'ROBOTS_BLOCKED') this.fetchedPages++;
    }
    this.links.push(...links);
    if (this.audit.mode !== 'single') {
      for (const l of links) {
        if (l.isInternal && l.kind === 'a') this.enqueue(l.targetUrl, 'link');
      }
      for (const f of facts) {
        if (!f.html) continue;
        for (const c of [...f.html.canonicals.slice(0, 1), ...f.html.pagination]) if (this.scope.isSameSite(c)) this.enqueue(c, 'link');
      }
    }
    // Images, files and external links are only status-checked after the crawl: collect them again, exactly as
    // parseAndRecord does, or a resumed audit would skip those checks (already checked ones are not re-requested).
    for (const l of links) {
      if (l.kind === 'img') (l.isInternal ? this.resources : this.externals).add(l.targetUrl);
      else if (!l.isInternal) this.externals.add(l.targetUrl);
    }
    this.log({ restored: facts.length, links: links.length, toCheck: this.resources.size + this.externals.size }, 'Audit resumed');
  }

  // ── crawl ──
  async crawl() {
    await siteAuditRepository.update(this.audit.id, { phase: 'crawling' });
    await Promise.all(Array.from({ length: this.config.concurrency }, () => this.workerLoop()));
    await this.flush(true);
  }

  private async workerLoop() {
    for (;;) {
      if (this.stopReason) return;
      if (this.fetchedPages + this.inFlight >= this.config.maxPages) {
        if (this.linkQueue.length || this.sitemapQueue.length) {
          this.stopReason ??= 'page_limit';
          this.site.limits.pageLimitReached = true;
        }
        return;
      }
      if (Date.now() > this.deadline) {
        this.stopReason ??= 'time_limit';
        this.site.limits.timeLimitReached = true;
        return;
      }
      const url = this.nextUrl();
      if (!url) {
        if (this.inFlight === 0) return;
        await sleep(25);
        continue;
      }
      if (await siteAuditRepository.cancelRequested(this.audit.id)) {
        this.stopReason = 'cancelled';
        return;
      }
      this.inFlight++;
      try {
        await this.processUrl(url);
      } catch (err) {
        // Never let one bad page stop the audit.
        logger.error({ auditId: this.audit.id, url, err }, 'Unexpected error while auditing page');
        await this.record(this.blankFact(url, 'page', { errorCode: 'INTERNAL', errorMessage: (err as Error).message }), []).catch(() => {});
      } finally {
        this.inFlight--;
      }
    }
  }

  private blankFact(url: string, kind: UrlFact['kind'], extra: Partial<UrlFact> = {}): UrlFact {
    return {
      url,
      kind,
      finalUrl: null,
      statusCode: null,
      finalStatus: null,
      errorCode: null,
      errorMessage: null,
      redirectChain: [],
      contentType: null,
      contentEncoding: null,
      ttfbMs: null,
      loadMs: null,
      htmlBytes: null,
      inSitemap: this.sitemapUrls.has(url),
      isHtml: false,
      robotsBlocked: false,
      html: null,
      ...extra,
    };
  }

  private async fetchPage(url: string): Promise<SafeFetchResult> {
    await this.gate();
    let res: SafeFetchResult;
    try {
      res = await this.fetcher(url, 'html');
    } catch (err) {
      if (!(err instanceof FetchError) || !RETRYABLE.has(err.code)) throw err;
      await this.gate();
      res = await this.fetcher(url, 'html'); // retry once on a network error
    }
    if (res.status === 429 || res.status === 503) {
      const retryAfter = Number(res.headers.get('retry-after'));
      await sleep(Math.min(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 3000, 30_000));
      await this.gate();
      res = await this.fetcher(url, 'html');
    }
    return res;
  }

  private async processUrl(url: string) {
    const disallowed = !this.robots.isAllowed(url);
    if (disallowed) this.site.robotsBlocked.push(url);
    if (disallowed && this.config.respectRobots) {
      return this.record(this.blankFact(url, 'page', { errorCode: 'ROBOTS_BLOCKED', errorMessage: 'Disallowed by robots.txt', robotsBlocked: true }), [], false);
    }

    let res: SafeFetchResult;
    try {
      res = await this.fetchPage(url);
    } catch (err) {
      const fe = err instanceof FetchError ? err : new FetchError('NETWORK', (err as Error).message);
      const hops = fe.details?.hops ?? [];
      if (fe.code === 'REDIRECT_OUT_OF_SCOPE') {
        return this.record(this.blankFact(url, 'page', { statusCode: hops[0]?.status ?? 301, redirectChain: hops, finalUrl: fe.details?.location ?? null, errorMessage: 'Redirects to another site', robotsBlocked: disallowed }), []);
      }
      if (RETRYABLE.has(fe.code)) this.failed++;
      const code = fe.code === 'REDIRECT_LIMIT' && fe.details?.loop ? 'REDIRECT_LOOP' : fe.code;
      return this.record(this.blankFact(url, 'page', { statusCode: hops[0]?.status ?? null, redirectChain: hops, errorCode: code, errorMessage: fe.message, robotsBlocked: disallowed }), []);
    }

    const base = {
      contentType: res.contentType || null,
      contentEncoding: res.headers.get('content-encoding'),
      ttfbMs: res.timing.ttfbMs,
      loadMs: res.timing.totalMs,
      htmlBytes: res.body.length,
      isHtml: isHtmlContentType(res.contentType) && res.status < 300,
      robotsBlocked: disallowed,
    };
    // A redirect whose destination has the same identity (e.g. a host-case change) is just this page.
    if (res.hops.length && this.norm(res.finalUrl) !== url) {
      // Record the redirecting URL, then treat the final URL as its own page (if in scope and new).
      await this.record(this.blankFact(url, 'page', { statusCode: res.hops[0]!.status, finalStatus: res.status, finalUrl: res.finalUrl, redirectChain: res.hops, robotsBlocked: disallowed }), []);
      const final = this.norm(res.finalUrl);
      if (!final || this.seen.has(final) || !this.scope.isCandidate(final) || !this.allowed(final)) return;
      this.seen.add(final);
      const finalDisallowed = !this.robots.isAllowed(final);
      if (finalDisallowed) this.site.robotsBlocked.push(final);
      if (finalDisallowed && this.config.respectRobots) {
        return this.record(this.blankFact(final, 'page', { errorCode: 'ROBOTS_BLOCKED', errorMessage: 'Disallowed by robots.txt', robotsBlocked: true }), [], false);
      }
      return this.parseAndRecord(final, res, { ...base, robotsBlocked: finalDisallowed }, false);
    }
    return this.parseAndRecord(url, res, base, true);
  }

  private async parseAndRecord(url: string, res: SafeFetchResult, base: Partial<UrlFact>, countsAsFetch: boolean) {
    const fact = this.blankFact(url, 'page', { ...base, statusCode: res.status, finalStatus: res.status, finalUrl: url });
    if (!fact.isHtml) return this.record(fact, [], countsAsFetch);

    const html = decodeBody(res.body, res.contentType);
    const input = { html, pageUrl: res.finalUrl, isSameSite: this.scope.isSameSite, contentType: res.contentType, xRobotsTag: res.headers.get('x-robots-tag'), userAgent: this.config.userAgent, htmlBytes: res.body.length };
    let { facts, links } = extractAuditFacts(input);

    if (facts.appShell && this.config.renderJs && this.rendered < this.config.renderMaxPages) {
      try {
        this.renderer ??= this.opts.renderer ?? new Renderer(crawlerConfig({ userAgent: this.ua, requestTimeoutMs: this.config.requestTimeoutMs }), this.opts.policy ?? networkPolicy());
        this.rendered++;
        const r = await this.renderer.render(res.finalUrl);
        const renderedFacts = extractAuditFacts({ ...input, html: r.html }, true);
        // Keep transport facts from the real response; take content and links from the render.
        facts = { ...renderedFacts.facts, hasDoctype: facts.hasDoctype, titles: renderedFacts.facts.titles.length ? renderedFacts.facts.titles : facts.titles };
        links = renderedFacts.links;
      } catch (err) {
        logger.warn({ auditId: this.audit.id, url, err: (err as Error).message }, 'JS render failed; using raw HTML');
      }
    }
    fact.html = facts;

    const pageLinks: LinkFact[] = links.map((l) => ({
      sourceUrl: url,
      targetUrl: l.isInternal ? (this.norm(l.targetUrl) ?? l.targetUrl) : l.targetUrl,
      anchorText: l.anchorText || null,
      kind: l.kind,
      isInternal: l.isInternal,
      nofollow: l.nofollow,
    }));
    if (this.audit.mode !== 'single') {
      for (const l of pageLinks) if (l.isInternal && l.kind === 'a') this.enqueue(l.targetUrl, 'link');
      // Canonical and pagination targets are crawled too, so their status is known.
      for (const c of [...facts.canonicals.slice(0, 1), ...facts.pagination]) if (this.scope.isSameSite(c)) this.enqueue(c, 'link');
    }
    for (const l of pageLinks) {
      if (l.kind === 'img') (l.isInternal ? this.resources : this.externals).add(l.targetUrl);
      else if (!l.isInternal) this.externals.add(l.targetUrl);
    }
    return this.record(fact, pageLinks, countsAsFetch);
  }

  private async record(fact: UrlFact, links: LinkFact[], countsAsFetch = true) {
    if (this.urls.has(fact.url)) return;
    this.urls.set(fact.url, fact);
    this.links.push(...links);
    if (countsAsFetch && fact.kind === 'page') this.fetchedPages++;
    await siteAuditRepository.insertUrls(this.org, this.audit.id, [fact]);
    await siteAuditRepository.insertLinks(this.org, this.audit.id, links);
    await this.flush(false);
  }

  private async flush(force: boolean) {
    if (!force && Date.now() - this.lastFlush < FLUSH_MS) return;
    this.lastFlush = Date.now();
    await siteAuditRepository.update(this.audit.id, { pagesCrawled: this.fetchedPages, pagesFailed: this.failed, pagesDiscovered: this.seen.size + this.site.limits.patternCapped });
  }

  // ── link / image / resource checks ──
  /**
   * Status checks after the crawl, most useful first, within maxUrlChecks and linkCheckMaxMs:
   * 1. internal pages that were discovered but not crawled (page or time limit), so links to them are not "unchecked";
   * 2. images and files on the site; 3. external links and images, the most-linked first.
   */
  async checkLinks() {
    if (this.stopReason === 'cancelled') return;
    await siteAuditRepository.update(this.audit.id, { phase: 'checking_links' });
    const checker = new UrlChecker({ userAgent: this.ua, timeoutMs: this.config.urlCheckTimeoutMs, concurrency: this.config.urlCheckConcurrency, maxRedirects: this.config.maxRedirects, policy: this.opts.policy });
    const linkedBy = new Map<string, Set<string>>();
    for (const l of this.links) (linkedBy.get(l.targetUrl) ?? linkedBy.set(l.targetUrl, new Set()).get(l.targetUrl)!).add(l.sourceUrl);
    const mostLinked = (a: string, b: string) => (linkedBy.get(b)?.size ?? 0) - (linkedBy.get(a)?.size ?? 0);
    const queued = new Set<string>();
    const fresh = (u: string) => !this.urls.has(u) && !queued.has(u) && Boolean(queued.add(u));
    const pages = this.audit.mode === 'single' ? [] : [...this.linkQueue, ...this.sitemapQueue].filter(fresh).sort(mostLinked);
    const resources = [...this.resources].filter(fresh).sort(mostLinked);
    const externals = [...this.externals].filter(fresh).sort(mostLinked);
    const all = [...pages.map((u) => ['page', u] as const), ...resources.map((u) => ['resource', u] as const), ...externals.map((u) => ['external', u] as const)];
    const todo = all.slice(0, this.config.maxUrlChecks);
    const deadline = Date.now() + this.config.linkCheckMaxMs;
    let next = 0;
    let checked = 0;
    let done = 0;
    const batch: UrlFact[] = [];
    const worker = async () => {
      while (next < todo.length && Date.now() < deadline) {
        const [kind, url] = todo[next++]!;
        done++;
        if (kind !== 'external' && this.config.respectRobots && !this.robots.isAllowed(url)) {
          batch.push(this.blankFact(url, kind, { errorCode: 'ROBOTS_BLOCKED', errorMessage: 'Disallowed by robots.txt', robotsBlocked: true }));
          continue;
        }
        const r = await checker.check(url);
        checked++;
        // A page only status-checked here has no parsed HTML: content checks skip it, link and status checks use it.
        const isHtml = kind === 'page' && (r.finalStatus ?? r.statusCode ?? 0) < 400 && /html/i.test(r.contentType ?? '');
        batch.push(this.blankFact(url, kind, { ...r, isHtml }));
        if (checked % 50 === 0) await siteAuditRepository.update(this.audit.id, { linksChecked: checked });
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, this.config.urlCheckConcurrency) }, worker));
    this.site.limits.urlChecksCapped = all.length - done;
    for (const f of batch) this.urls.set(f.url, f);
    for (let i = 0; i < batch.length; i += 500) await siteAuditRepository.insertUrls(this.org, this.audit.id, batch.slice(i, i + 500));
    await siteAuditRepository.update(this.audit.id, { linksChecked: checked });
  }

  // ── site-level probes ──
  async probeSite() {
    const s = this.site;
    const opts = { userAgent: this.ua, timeoutMs: Math.min(this.config.requestTimeoutMs, 10_000), policy: this.opts.policy };
    const origin = new URL(s.origin);
    const httpUrl = `http://${origin.host}/`;
    const httpsUrl = `https://${origin.host}/`;
    const [httpProbe, httpsProbe, altHostProbe, ssl] = await Promise.all([
      s.isHttps ? probe(httpUrl, opts) : Promise.resolve(null),
      s.isHttps ? Promise.resolve(null) : probe(httpsUrl, opts),
      probe(alternateHostUrl(s.origin), opts),
      s.isHttps ? checkSsl(s.origin, opts) : Promise.resolve(null),
    ]);
    // Alt host "redirected" means it ended on the main host.
    Object.assign(s, { httpProbe, httpsProbe, altHostProbe, ssl });

    const home = this.urls.get(s.homepage);
    const declared = home?.html?.favicons[0] ?? [...this.urls.values()].find((u) => u.html?.favicons.length)?.html?.favicons[0];
    const faviconUrl = declared ?? new URL('/favicon.ico', s.origin).toString();
    const known = this.urls.get(this.norm(faviconUrl) ?? faviconUrl);
    if (known && !known.errorCode) {
      s.favicon = { url: faviconUrl, status: known.finalStatus ?? known.statusCode, declared: Boolean(declared), error: null };
    } else {
      const checker = new UrlChecker({ userAgent: this.ua, timeoutMs: opts.timeoutMs, concurrency: 1, maxRedirects: 5, policy: this.opts.policy });
      const r = await checker.check(faviconUrl);
      s.favicon = { url: faviconUrl, status: r.finalStatus, declared: Boolean(declared), error: r.errorCode };
    }
    s.paramPatterns = [...this.patternCount.entries()].filter(([, v]) => v.discovered > 1).map(([pattern, v]) => ({ pattern, ...v })).sort((a, b) => b.discovered - a.discovered).slice(0, 100);
  }

  // ── lab speed test on a sample ──
  async speedTest() {
    if (this.stopReason === 'cancelled' || this.config.speedSampleSize <= 0 || this.opts.speedTester === null) return;
    await siteAuditRepository.update(this.audit.id, { phase: 'speed_test' });
    const ctx = buildContext(this.site, this.urls.values(), this.links);
    const sample = [...ctx.pages]
      .filter((p) => ctx.classify(p).bucket === 'successful' || p.url === ctx.resolve(this.site.homepage))
      .sort((a, b) => (ctx.incoming.get(b.url)?.size ?? 0) - (ctx.incoming.get(a.url)?.size ?? 0))
      .slice(0, this.config.speedSampleSize);
    if (!sample.length) return;
    const tester = this.opts.speedTester ?? new SpeedTester({ userAgent: this.config.userAgent, timeoutMs: this.config.speedTimeoutMs, policy: this.opts.policy });
    const results: SpeedResult[] = [];
    try {
      for (const p of sample) {
        if (Date.now() > this.deadline || (await siteAuditRepository.cancelRequested(this.audit.id))) break;
        const compressed = /\b(gzip|br|deflate|zstd)\b/i.test(p.contentEncoding ?? '');
        for (const device of ['desktop', 'mobile'] as const) results.push(await tester.measure(p.url, device, { compressed }));
      }
    } finally {
      await tester.close();
    }

    // Optional PageSpeed Insights: homepage + 10 slowest (mobile).
    const psi = new Map<string, number>();
    const mobile = results.filter((r) => r.device === 'mobile' && !r.error);
    const slowest = [...mobile].sort((a, b) => (b.loadMs ?? 0) - (a.loadMs ?? 0));
    const psiTargets = [...new Set([ctx.resolve(this.site.homepage), ...slowest.slice(0, 10).map((r) => r.url)])];
    if (env.PAGESPEED_API_KEY) {
      for (const url of psiTargets) {
        const score = await pageSpeedScore(url);
        if (score !== null) psi.set(url, score);
      }
    }

    await prisma.siteAuditSpeed.createMany({
      data: results.map((r) => ({
        organizationId: this.org,
        auditId: this.audit.id,
        url: r.url,
        device: r.device,
        ttfbMs: r.ttfbMs,
        fcpMs: r.fcpMs,
        lcpMs: r.lcpMs,
        loadMs: r.loadMs,
        pageBytes: r.pageBytes,
        requests: r.requests,
        causes: r.causes,
        psiScore: r.device === 'mobile' ? (psi.get(r.url) ?? null) : null,
        error: r.error,
      })),
    });
    const avg = (device: 'desktop' | 'mobile', key: 'loadMs' | 'lcpMs' | 'fcpMs' | 'ttfbMs') => {
      const vals = results.filter((r) => r.device === device && r[key] !== null).map((r) => r[key]!);
      return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    };
    const summary = {
      sampled: new Set(results.map((r) => r.url)).size,
      method: 'Lab test in headless Chromium; mobile uses 4× CPU slowdown and simulated slow-4G network',
      desktop: { loadMs: avg('desktop', 'loadMs'), lcpMs: avg('desktop', 'lcpMs'), fcpMs: avg('desktop', 'fcpMs'), ttfbMs: avg('desktop', 'ttfbMs') },
      mobile: { loadMs: avg('mobile', 'loadMs'), lcpMs: avg('mobile', 'lcpMs'), fcpMs: avg('mobile', 'fcpMs'), ttfbMs: avg('mobile', 'ttfbMs') },
      slowest: slowest.slice(0, 10).map((r) => ({ url: r.url, loadMs: r.loadMs, lcpMs: r.lcpMs, pageBytes: r.pageBytes, causes: r.causes, psiScore: psi.get(r.url) ?? null })),
      pageSpeedInsights: { enabled: Boolean(env.PAGESPEED_API_KEY), tested: psi.size },
      failed: results.filter((r) => r.error).length,
    };
    await siteAuditRepository.update(this.audit.id, { speedSummary: summary as Prisma.InputJsonValue });
  }

  // ── analysis ──
  async analyze() {
    await siteAuditRepository.update(this.audit.id, { phase: 'analyzing' });
    const ctx = buildContext(this.site, this.urls.values(), this.links);
    const outcomes = runChecks(ctx);
    const { pageCount, pagesDiscovered } = await storeResults({ id: this.audit.id, organizationId: this.org, websiteId: this.audit.website.id }, outcomes, ctx, this.config);
    const prev = await prisma.siteAudit.findFirst({
      where: {
        websiteId: this.audit.website.id,
        id: { not: this.audit.id },
        status: { in: ['COMPLETED', 'PARTIAL'] },
        mode: this.audit.mode,
        targetUrl: this.audit.targetUrl,
        createdAt: { lt: this.audit.createdAt },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, score: true },
    });
    await siteAuditRepository.update(this.audit.id, {
      siteInfo: { ...this.site, robotsBlocked: this.site.robotsBlocked.slice(0, 500), pageCount, pagesDiscovered } as unknown as Prisma.InputJsonValue,
      previousAuditId: prev?.id ?? null,
      previousScore: prev?.score ?? null,
    });
    return summarize(this.audit.id);
  }

  async finish(error: string | null): Promise<SiteAuditStatus> {
    await this.renderer?.close();
    let status: SiteAuditStatus;
    let message = error;
    if (error) status = 'FAILED';
    else if (this.stopReason === 'cancelled') status = 'CANCELLED';
    else if (this.fetchedPages > 0 && this.failed === this.fetchedPages) {
      status = 'FAILED';
      message = 'Every page request failed (timeouts or network errors). The site may be down or blocking our crawler.';
    } else if (this.stopReason) {
      status = 'PARTIAL';
      message = this.stopReason === 'page_limit' ? `Stopped at the page limit (${this.config.maxPages} pages)` : 'Stopped at the time limit';
    } else status = 'COMPLETED';

    await prisma.$transaction(async (tx) => {
      await tx.siteAudit.update({ where: { id: this.audit.id }, data: { status, error: message, phase: 'done', completedAt: new Date(), pagesCrawled: this.fetchedPages, pagesFailed: this.failed } });
      await auditRepository.record(
        { organizationId: this.org, projectId: this.audit.website.projectId, action: `site_audit.${status.toLowerCase()}`, entityType: 'SiteAudit', entityId: this.audit.id, metadata: { pages: this.fetchedPages, error: message } },
        tx,
      );
    });
    this.log({ status, pages: this.fetchedPages, error: message }, 'Audit finished');
    return status;
  }

  /** Homepage blocked or erroring for our bot: fail with a clear message instead of an empty report. */
  homepageBlocked(): string | null {
    if (this.audit.mode === 'single') return null;
    const home = this.urls.get(this.site.homepage);
    if (!home) return null;
    const s = home.finalStatus ?? home.statusCode;
    if (s === 401 || s === 403 || s === 429 || s === 503) {
      return `The site answered HTTP ${s} to our crawler (${this.config.userAgent}) on the homepage. It is probably blocking bots: allow this user agent in your firewall/CDN and run the audit again.`;
    }
    if (home.errorCode && RETRYABLE.has(home.errorCode)) return `The homepage could not be reached (${home.errorCode}: ${home.errorMessage}).`;
    return null;
  }
}

/** Runs one audit end to end. Page-level problems never throw. */
export async function runSiteAudit(auditId: string, opts: AuditRunOptions = {}): Promise<SiteAuditStatus> {
  const audit = await siteAuditRepository.loadForRun(auditId);
  if (!audit) throw new Error(`Audit ${auditId} not found`);
  if (audit.cancelRequestedAt && audit.status === 'PENDING') {
    await siteAuditRepository.transition(auditId, ['PENDING'], { status: 'CANCELLED', completedAt: new Date() });
    return 'CANCELLED';
  }
  const resume = audit.status === 'RUNNING';
  if (!resume) {
    const started = await siteAuditRepository.transition(auditId, ['PENDING'], { status: 'RUNNING', startedAt: new Date() });
    if (!started) throw new Error(`Audit ${auditId} is not pending`);
  }
  const config = auditCrawlConfig(audit.config as Partial<AuditCrawlConfig>);
  const run = new AuditRun(audit, audit.mode === 'single' ? { ...config, maxPages: 1 } : config, opts);
  try {
    await run.discover(resume);
    await run.crawl();
    const blocked = run.homepageBlocked();
    if (blocked) return await run.finish(blocked);
    await run.checkLinks();
    if ((await siteAuditRepository.cancelRequested(auditId)) === false) {
      await run.probeSite();
      await run.speedTest();
      await run.analyze();
    }
    return await run.finish(null);
  } catch (err) {
    logger.error({ auditId, err }, 'Site audit failed');
    return run.finish((err as Error).message.slice(0, 500));
  }
}
