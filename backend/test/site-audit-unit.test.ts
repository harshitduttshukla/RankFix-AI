import { describe, expect, it } from 'vitest';
import { AUDIT_THRESHOLDS } from '../src/services/site-audit/audit.config.js';
import { matchesPattern } from '../src/services/site-audit/audit-runner.js';
import { normalizeAuditUrl, urlPattern } from '../src/services/site-audit/audit-url.js';
import { CHECKS, CHECK_BY_TYPE } from '../src/services/site-audit/checks/index.js';
import { estimateTitlePixels } from '../src/services/site-audit/checks/helpers.js';
import { urlFormatProblems, urlLacksKeyword } from '../src/services/site-audit/checks/url-format.js';
import { buildContext } from '../src/services/site-audit/context.js';
import { csvCell, toCsv } from '../src/services/site-audit/csv.js';
import { buildFixGuide } from '../src/services/site-audit/fix-guide.js';
import { extractAuditFacts } from '../src/services/site-audit/page-facts.js';
import { runChecks } from '../src/services/site-audit/run-checks.js';
import { computeScore, scoreBand } from '../src/services/site-audit/score.js';
import { decodeMinhash, minhash, minhashSimilarity } from '../src/services/site-audit/similarity.js';
import type { AuditContext, LinkFact, SiteFacts, UrlFact } from '../src/services/site-audit/types.js';

const O = 'https://ex.com';
const isSameSite = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '') === 'ex.com';
  } catch {
    return false;
  }
};
const text = (n: number, seed: string) => Array.from({ length: n }, (_, i) => `${seed}${['alpha', 'river', 'stone', 'cloud', 'maple', 'orbit'][i % 6]}${i}`).join(' ');

interface Spec {
  path: string;
  title?: string[];
  meta?: string[];
  h1?: string[];
  canonical?: string[];
  body?: string;
  links?: string[];
  head?: string;
  imgs?: string;
  doctype?: boolean;
  lang?: boolean;
  charset?: boolean;
  viewport?: boolean;
  og?: boolean;
  twitter?: boolean;
  jsonLd?: string | null;
  favicon?: boolean;
  fact?: Partial<UrlFact>;
  xRobots?: string;
}

const pad = (s: string, n: number) => (s + ' — helpful detail for readers'.repeat(10)).slice(0, n);

/** Five healthy pages, all interlinked, all in the sitemap; slugs share words with titles. */
function healthySpecs(): Spec[] {
  const pages = [
    { path: '/', name: 'Example shop home' },
    { path: '/guides/seo-checklist', name: 'SEO checklist guide' },
    { path: '/guides/link-building', name: 'Link building guide' },
    { path: '/products/blue-widget', name: 'Blue widget product' },
    { path: '/about-us', name: 'About us and our team' },
  ];
  return pages.map((p) => ({
    path: p.path,
    title: [pad(p.name, 50)],
    meta: [pad(`${p.name} explained clearly`, 150)],
    h1: [`${p.name} overview`],
    links: pages.filter((o) => o.path !== p.path).map((o) => o.path),
    imgs: `<img src="${O}/img${p.path === '/' ? '/home' : p.path}.png" alt="Picture" width="10" height="10">`,
  }));
}

function render(s: Spec, all: Spec[]) {
  const url = `${O}${s.path === '/' ? '/' : s.path}`;
  const arr = <T>(v: T[] | undefined, d: T[]) => v ?? d;
  return [
    s.doctype === false ? '' : '<!DOCTYPE html>',
    `<html${s.lang === false ? '' : ' lang="en"'}><head>`,
    s.charset === false ? '' : '<meta charset="utf-8">',
    s.viewport === false ? '' : '<meta name="viewport" content="width=device-width">',
    ...arr(s.title, []).map((t) => `<title>${t}</title>`),
    ...arr(s.meta, []).map((m) => `<meta name="description" content="${m}">`),
    ...arr(s.canonical, [url]).map((c) => `<link rel="canonical" href="${c}">`),
    s.og === false ? '' : '<meta property="og:title" content="t"><meta property="og:description" content="d"><meta property="og:image" content="https://ex.com/og.png">',
    s.twitter === false ? '' : '<meta name="twitter:card" content="summary">',
    s.jsonLd === null ? '' : `<script type="application/ld+json">${s.jsonLd ?? '{"@type":"WebPage"}'}</script>`,
    s.favicon === false ? '' : '<link rel="icon" href="/favicon.ico">',
    s.head ?? '',
    '</head><body><main>',
    ...arr(s.h1, []).map((h) => `<h1>${h}</h1>`),
    s.body ?? `<p>${text(240, s.path.replace(/\W/g, '') || 'home')}</p>`,
    ...(s.links ?? []).map((l) => `<a href="${l}">${l}</a>`),
    s.imgs ?? '',
    '</main></body></html>',
  ].join('');
}

function fact(url: string, kind: UrlFact['kind'], extra: Partial<UrlFact> = {}): UrlFact {
  return {
    url, kind, finalUrl: url, statusCode: 200, finalStatus: 200, errorCode: null, errorMessage: null, redirectChain: [], contentType: kind === 'page' ? 'text/html' : 'image/png',
    contentEncoding: 'gzip', ttfbMs: 120, loadMs: 400, htmlBytes: 9000, inSitemap: false, isHtml: kind === 'page', robotsBlocked: false, html: null, ...extra,
  };
}

function healthySite(over: Partial<SiteFacts> = {}): SiteFacts {
  return {
    origin: O,
    homepage: `${O}/`,
    isHttps: true,
    robots: { status: 'found', httpStatus: 200, sitemaps: [`${O}/sitemap.xml`], blocksAll: false },
    sitemap: { declaredInRobots: [`${O}/sitemap.xml`], filesRead: [`${O}/sitemap.xml`], errors: [], urlCount: 5, truncated: false },
    httpProbe: { url: 'http://ex.com/', status: 200, firstHopStatus: 301, finalUrl: `${O}/`, error: null },
    httpsProbe: null,
    altHostProbe: { url: 'https://www.ex.com/', status: 200, firstHopStatus: 301, finalUrl: `${O}/`, error: null },
    ssl: { checked: true, valid: true, error: null, validTo: '2027-12-01T00:00:00.000Z', daysLeft: 200 },
    favicon: { url: `${O}/favicon.ico`, status: 200, declared: true, error: null },
    limits: { pageLimitReached: false, timeLimitReached: false, patternCapped: 0, urlChecksCapped: 0 },
    robotsBlocked: [],
    paramPatterns: [],
    ...over,
  };
}

/** Parses specs into facts + links, adds resource facts for every image, and builds the context. */
function build(mutate: (specs: Spec[]) => Spec[] | void = () => {}, opts: { site?: Partial<SiteFacts>; extra?: UrlFact[]; extraLinks?: LinkFact[] } = {}): AuditContext {
  const specs = healthySpecs();
  const out = mutate(specs) ?? specs;
  const urls: UrlFact[] = [];
  const links: LinkFact[] = [];
  for (const s of out) {
    const url = normalizeAuditUrl(`${O}${s.path}`)!;
    const html = render(s, out);
    const { facts, links: l } = extractAuditFacts({ html, pageUrl: url, isSameSite, userAgent: 'RankFixBot/1.0', htmlBytes: html.length, xRobotsTag: s.xRobots ?? null, contentType: 'text/html' });
    urls.push(fact(url, 'page', { html: facts, inSitemap: true, htmlBytes: html.length > 1400 ? html.length : 9000, ...s.fact }));
    for (const x of l) links.push({ sourceUrl: url, targetUrl: x.targetUrl, anchorText: x.anchorText, kind: x.kind, isInternal: x.isInternal, nofollow: x.nofollow });
  }
  for (const l of links) if (l.kind === 'img' && !urls.some((u) => u.url === l.targetUrl) && !opts.extra?.some((e) => e.url === l.targetUrl)) urls.push(fact(l.targetUrl, 'resource'));
  urls.push(...(opts.extra ?? []));
  return buildContext(healthySite(opts.site), urls, [...links, ...(opts.extraLinks ?? [])]);
}

const statusOf = (ctx: AuditContext, type: string) => runChecks(ctx, [CHECK_BY_TYPE.get(type)!])[0]!;
const words400 = text(400, 'dupe');

/** One scenario per check that must make exactly that check fail. */
const FAILING: Record<string, () => AuditContext> = {
  pages_4xx: () => build(undefined, { extra: [fact(`${O}/gone`, 'page', { statusCode: 404, finalStatus: 404 })] }),
  pages_5xx: () => build(undefined, { extra: [fact(`${O}/err`, 'page', { statusCode: 503, finalStatus: 503 })] }),
  pages_unreachable: () => build(undefined, { extra: [fact(`${O}/slow`, 'page', { statusCode: null, finalStatus: null, errorCode: 'TIMEOUT' })] }),
  redirects_3xx: () => build(undefined, { extra: [fact(`${O}/old`, 'page', { statusCode: 301, finalUrl: `${O}/about-us`, redirectChain: [{ url: `${O}/old`, status: 301 }] })] }),
  temporary_redirects: () => build(undefined, { extra: [fact(`${O}/tmp`, 'page', { statusCode: 302, finalUrl: `${O}/about-us`, redirectChain: [{ url: `${O}/tmp`, status: 302 }] })] }),
  redirect_chains: () => build(undefined, { extra: [fact(`${O}/a`, 'page', { statusCode: 301, finalUrl: `${O}/about-us`, redirectChain: [{ url: `${O}/a`, status: 301 }, { url: `${O}/b`, status: 301 }] })] }),
  redirect_loops: () => build(undefined, { extra: [fact(`${O}/loop`, 'page', { statusCode: 301, finalStatus: null, errorCode: 'REDIRECT_LOOP' })] }),
  links_to_redirects: () =>
    build((s) => void s[0]!.links!.push('/old'), { extra: [fact(`${O}/old`, 'page', { statusCode: 301, finalUrl: `${O}/about-us`, redirectChain: [{ url: `${O}/old`, status: 301 }] })] }),
  broken_internal_links: () => build((s) => void s[0]!.links!.push('/gone'), { extra: [fact(`${O}/gone`, 'page', { statusCode: 404, finalStatus: 404 })] }),
  broken_external_links: () => build((s) => void s[0]!.links!.push('https://other.org/x'), { extra: [fact('https://other.org/x', 'external', { statusCode: 404, finalStatus: 404 })] }),
  broken_images: () => build((s) => void (s[1]!.imgs = `<img src="${O}/broken.png" alt="x" width="1" height="1">`), { extra: [fact(`${O}/broken.png`, 'resource', { statusCode: 404, finalStatus: 404 })] }),
  robots_blocked_linked: () =>
    build((s) => void s[0]!.links!.push('/private'), { extra: [fact(`${O}/private`, 'page', { statusCode: null, finalStatus: null, errorCode: 'ROBOTS_BLOCKED', robotsBlocked: true })] }),
  noindex_pages: () => build((s) => void (s[4]!.head = '<meta name="robots" content="noindex">')),
  blocked_pages_linked: () => build((s) => void (s[4]!.xRobots = 'noindex')),
  nofollow_internal_links: () => build((s) => void (s[0]!.body = '<p>' + text(240, 'home') + '</p><a href="/about-us" rel="nofollow">x</a>')),
  orphan_pages: () => build((s) => [...s, { ...s[4]!, path: '/lonely-page', title: ['Lonely page that nobody links to at all ok'], h1: ['Lonely page'], meta: [pad('Lonely page meta', 150)], links: ['/'] }]),
  single_incoming_link: () => build((s) => s.map((p) => (p.path === '/' ? p : { ...p, links: p.links!.filter((l) => l !== '/about-us') }))),
  deep_pages: () =>
    build((s) => {
      const chain = Array.from({ length: 6 }, (_, i) => ({ ...s[4]!, path: `/deep/level-${i + 1}`, title: [pad(`Deep level ${i + 1}`, 50)], meta: [pad(`Deep level ${i + 1} meta`, 150)], h1: [`Deep level ${i + 1}`], links: [i < 5 ? `/deep/level-${i + 2}` : '/', '/'] }));
      s[4]!.links!.push('/deep/level-1');
      return [...s, ...chain];
    }),
  unlinked_pagination: () => build((s) => void (s[1]!.head = `<link rel="next" href="${O}/guides/seo-checklist?page=2">`)),
  robots_txt_missing: () => build(undefined, { site: { robots: { status: 'missing', httpStatus: 404, sitemaps: [], blocksAll: false } } }),
  sitemap_issues: () => build(undefined, { site: { sitemap: { declaredInRobots: [], filesRead: [], errors: [], urlCount: 0, truncated: false } } }),
  sitemap_bad_urls: () => build(undefined, { extra: [fact(`${O}/gone`, 'page', { statusCode: 404, finalStatus: 404, inSitemap: true })] }),
  http_pages: () => build(undefined, { extra: [] , site: {} }).urls && buildHttp(),
  http_not_redirected: () => build(undefined, { site: { httpProbe: { url: 'http://ex.com/', status: 200, firstHopStatus: null, finalUrl: 'http://ex.com/', error: null } } }),
  www_not_redirected: () => build(undefined, { site: { altHostProbe: { url: 'https://www.ex.com/', status: 200, firstHopStatus: null, finalUrl: 'https://www.ex.com/', error: null } } }),
  mixed_content: () => build((s) => void (s[1]!.head = '<script src="http://cdn.ex.org/a.js"></script>')),
  ssl_certificate: () => build(undefined, { site: { ssl: { checked: true, valid: true, error: null, validTo: '2027-01-10T00:00:00.000Z', daysLeft: 12 } } }),
  title_missing: () => build((s) => void (s[1]!.title = [])),
  title_too_long: () => build((s) => void (s[1]!.title = ['This title is definitely longer than sixty characters in total length'])),
  title_too_short: () => build((s) => void (s[1]!.title = ['Short'])),
  title_duplicate: () => build((s) => void (s[2]!.title = s[1]!.title)),
  title_multiple: () => build((s) => void s[1]!.title!.push('Another title')),
  meta_description_missing: () => build((s) => void (s[1]!.meta = [])),
  meta_description_too_long: () => build((s) => void (s[1]!.meta = ['x'.repeat(170)])),
  meta_description_too_short: () => build((s) => void (s[1]!.meta = ['Too short'])),
  meta_description_duplicate: () => build((s) => void (s[2]!.meta = s[1]!.meta)),
  meta_description_multiple: () => build((s) => void s[1]!.meta!.push('second')),
  h1_missing: () => build((s) => void (s[1]!.h1 = [])),
  h1_multiple: () => build((s) => void s[1]!.h1!.push('Second heading')),
  h1_duplicate: () => build((s) => void (s[2]!.h1 = s[1]!.h1)),
  h1_equals_title: () => build((s) => void (s[1]!.h1 = s[1]!.title)),
  low_word_count: () => build((s) => void (s[1]!.body = `<p>${text(80, 'thin')}</p>`)),
  low_text_html_ratio: () => build((s) => void (s[1]!.head = `<style>${'.a{color:red}'.repeat(12000)}</style>`)),
  duplicate_content: () => build((s) => void ((s[1]!.body = `<p>${words400}</p>`), (s[2]!.body = `<p>${words400}</p>`))),
  url_poorly_formatted: () => build((s) => void ((s[3]!.title = [pad('Completely unrelated heading words', 50)]), (s[3]!.h1 = ['Nothing in common here']))),
  url_too_long: () => build(undefined, { extra: [fact(`${O}/${'a'.repeat(120)}`, 'page', { statusCode: 404, finalStatus: 404 })] }),
  url_too_many_params: () => build(undefined, { extra: [fact(`${O}/x?a=1&b=2&c=3`, 'page', { statusCode: 404, finalStatus: 404 })] }),
  url_too_many_segments: () => build(undefined, { extra: [fact(`${O}/a/b/c/d/e/f`, 'page', { statusCode: 404, finalStatus: 404 })] }),
  parameter_page_patterns: () => build(undefined, { site: { paramPatterns: [{ pattern: 'ex.com/blog?category&q', discovered: 40, examples: [`${O}/blog?category=a&q=b`] }] } }),
  canonical_missing: () => build((s) => void (s[1]!.canonical = [])),
  canonical_bad_target: () => build((s) => void (s[1]!.canonical = ['https://other-domain.org/page'])),
  canonical_multiple: () => build((s) => void (s[1]!.canonical = [`${O}/guides/seo-checklist`, `${O}/about-us`])),
  canonical_mismatch: () => build((s) => void (s[1]!.canonical = [`${O}/about-us`])),
  slow_pages: () => build((s) => void (s[1]!.fact = { loadMs: 3500 })),
  large_html: () => build((s) => void (s[1]!.fact = { htmlBytes: 3 * 1024 * 1024 })),
  too_many_resources: () => build((s) => void (s[1]!.head = Array.from({ length: 31 }, (_, i) => `<script src="/s${i}.js"></script>`).join(''))),
  uncompressed_pages: () => build((s) => void (s[1]!.fact = { contentEncoding: null })),
  images_missing_alt: () => build((s) => void (s[1]!.imgs = `<img src="${O}/img/guides/seo-checklist.png" width="1" height="1">`)),
  images_missing_dimensions: () => build((s) => void (s[1]!.imgs = `<img src="${O}/img/guides/seo-checklist.png" alt="x">`)),
  viewport_missing: () => build((s) => void (s[1]!.viewport = false)),
  lang_missing: () => build((s) => void (s[1]!.lang = false)),
  charset_missing: () => build((s) => void (s[1]!.charset = false)),
  doctype_missing: () => build((s) => void (s[1]!.doctype = false)),
  open_graph_missing: () => build((s) => void (s[1]!.og = false)),
  twitter_card_missing: () => build((s) => void (s[1]!.twitter = false)),
  structured_data_missing: () => build((s) => void (s[1]!.jsonLd = null)),
  json_ld_invalid: () => build((s) => void (s[1]!.jsonLd = '{"@type": "Article",}')),
  hreflang_invalid: () => build((s) => void (s[1]!.head = `<link rel="alternate" hreflang="english" href="${O}/about-us">`)),
  favicon_missing: () => build(undefined, { site: { favicon: { url: `${O}/favicon.ico`, status: 404, declared: false, error: null } } }),
  too_many_links: () => build((s) => void (s[1]!.body = `<p>${text(240, 'links')}</p>` + Array.from({ length: 305 }, (_, i) => `<a href="/about-us#${i}">x</a>`).join(''))),
};

function buildHttp() {
  const ctx = build();
  const page = ctx.pages[1]!;
  const httpUrl = page.url.replace('https:', 'http:');
  return buildContext(ctx.site, [...ctx.urls.values(), { ...page, url: httpUrl }], ctx.links);
}

describe('site audit checks', () => {
  it('a healthy site passes every check (or the check does not apply)', () => {
    const outcomes = runChecks(build());
    const notPassing = outcomes.filter((o) => o.status !== 'PASSED' && !(o.status === 'NOT_APPLICABLE' && o.type === 'hreflang_invalid'));
    expect(notPassing.map((o) => `${o.type}: ${o.status} ${JSON.stringify(o.affected.slice(0, 2))}`)).toEqual([]);
  });

  it('has a failing scenario for every registered check', () => {
    expect(Object.keys(FAILING).sort()).toEqual(CHECKS.map((c) => c.type).sort());
  });

  for (const c of CHECKS) {
    it(`${c.type} fails on its fixture`, () => {
      const o = statusOf(FAILING[c.type]!(), c.type);
      expect(o.status, JSON.stringify(o.note)).toBe('FAILED');
      expect(o.affected.length).toBeGreaterThan(0);
    });
  }

  it('every check has explanation, columns and a valid severity/difficulty/impact', () => {
    for (const c of CHECKS) {
      expect(c.explanation.fix.length, c.type).toBeGreaterThan(0);
      expect(c.columns.length, c.type).toBeGreaterThan(0);
      expect(['CRITICAL', 'WARNING', 'RECOMMENDATION']).toContain(c.severity);
      expect(['EASY', 'MODERATE', 'HARD']).toContain(c.difficulty);
      expect(['LOW', 'MEDIUM', 'HIGH']).toContain(c.impact);
    }
  });

  it('a throwing check is recorded as ERROR and never stops the others', () => {
    const boom = { ...CHECK_BY_TYPE.get('title_missing')!, type: 'boom', run: () => { throw new Error('kaboom'); } };
    const out = runChecks(build(), [boom, CHECK_BY_TYPE.get('title_missing')!]);
    expect(out.map((o) => o.status)).toEqual(['ERROR', 'PASSED']);
    expect(out[0]!.note).toContain('kaboom');
  });
});

describe('details and edge cases', () => {
  it('title too long reports chars, pixels and target', () => {
    const o = statusOf(FAILING.title_too_long!(), 'title_too_long');
    expect(o.affected[0]!.details).toMatchObject({ length: 69, target: '50–60' });
    expect(estimateTitlePixels('WWWWWWWWWW')).toBeGreaterThan(estimateTitlePixels('iiiiiiiiii'));
  });

  it('empty alt is decorative, not missing', () => {
    const ctx = build((s) => void (s[1]!.imgs = `<img src="${O}/img/guides/seo-checklist.png" alt="" width="1" height="1">`));
    expect(statusOf(ctx, 'images_missing_alt').status).toBe('PASSED');
  });

  it('broken external links ignore bot-blocking statuses (403/429/999)', () => {
    const ctx = build((s) => void s[0]!.links!.push('https://linkedin.example/x'), { extra: [fact('https://linkedin.example/x', 'external', { statusCode: 999, finalStatus: 999 })] });
    expect(statusOf(ctx, 'broken_external_links').status).toBe('PASSED');
  });

  it('broken internal links: one row per page listing each broken target with anchor and status', () => {
    const o = statusOf(FAILING.broken_internal_links!(), 'broken_internal_links');
    expect(o.affected).toHaveLength(1);
    expect(o.affected[0]).toMatchObject({ url: `${O}/`, details: { count: 1, targets: [`${O}/gone`], links: [`${O}/gone (/gone) – 404`] } });
  });

  it('low word count only counts indexable pages', () => {
    const ctx = build((s) => void ((s[1]!.body = `<p>${text(80, 'thin')}</p>`), (s[1]!.head = '<meta name="robots" content="noindex">')));
    expect(statusOf(ctx, 'low_word_count').status).toBe('PASSED');
  });

  it('ssl reports "Expires in N days"', () => {
    expect(statusOf(FAILING.ssl_certificate!(), 'ssl_certificate').affected[0]!.details).toMatchObject({ problem: 'Expires in 12 days' });
  });

  it('url format reasons', () => {
    expect(urlFormatProblems('https://ex.com/Big_Widget')).toEqual(['Uppercase letters', 'Underscores']);
    expect(urlFormatProblems('https://ex.com/a%20b')).toEqual(['Spaces']);
    expect(urlFormatProblems('https://ex.com/caf%C3%A9')).toEqual(['Non-ASCII characters']);
    expect(urlFormatProblems('https://ex.com/a//b')).toEqual(['Double slashes']);
    expect(urlFormatProblems('https://ex.com/good-url')).toEqual([]);
  });

  it('URL normalisation keeps double and trailing slashes but strips fragments and tracking params', () => {
    expect(normalizeAuditUrl('https://EX.com/a//b/?utm_source=x&b=2&a=1#top')).toBe('https://ex.com/a//b/?a=1&b=2');
    // /a and /a/ are different URLs to a server (one usually redirects to the other).
    expect(normalizeAuditUrl('https://ex.com/a')).not.toBe(normalizeAuditUrl('https://ex.com/a/'));
    expect(normalizeAuditUrl('https://ex.com')).toBe('https://ex.com/');
    expect(urlPattern('https://ex.com/blog?category=Travel&q=Pune')).toBe('ex.com/blog?category&q');
    expect(urlPattern('https://ex.com/2024/05/01')).toBe('ex.com/{n}/{n}/{n}');
  });

  it('include/exclude patterns: substring or glob', () => {
    expect(matchesPattern('https://ex.com/wp-admin/x', '/wp-admin/')).toBe(true);
    expect(matchesPattern('https://ex.com/s?q=1', '?q=')).toBe(true);
    expect(matchesPattern('https://ex.com/blog/2024/x', '/blog/*/x')).toBe(true);
    expect(matchesPattern('https://ex.com/shop', '/blog/*')).toBe(false);
  });

  it('page facts: X-Robots-Tag vs meta robots, mixed content, pagination, hreflang', () => {
    const html = `<!doctype html><html><head><title>t</title><meta name="robots" content="noindex"><link rel="next" href="/p?page=2"><link rel="alternate" hreflang="en" href="/en"></head><body><img src="http://cdn.org/a.png"></body></html>`;
    const { facts } = extractAuditFacts({ html, pageUrl: `${O}/p`, isSameSite, userAgent: 'RankFixBot/1.0', htmlBytes: html.length, xRobotsTag: 'noindex' });
    expect(facts).toMatchObject({ metaNoindex: true, headerNoindex: true, hasDoctype: true, mixedContent: ['http://cdn.org/a.png'], pagination: [`${O}/p?page=2`] });
    expect(facts.hreflang).toEqual([{ lang: 'en', href: `${O}/en` }]);
  });

  it('Pages Discovered buckets and blocked reasons', () => {
    const ctx = build((s) => void ((s[3]!.xRobots = 'noindex'), (s[4]!.canonical = [`${O}/`])), {
      extra: [
        fact(`${O}/private`, 'page', { statusCode: null, finalStatus: null, errorCode: 'ROBOTS_BLOCKED', robotsBlocked: true }),
        fact(`${O}/old`, 'page', { statusCode: 301, redirectChain: [{ url: `${O}/old`, status: 301 }] }),
        fact(`${O}/gone`, 'page', { statusCode: 404, finalStatus: 404 }),
        fact(`${O}/file.pdf`, 'resource', { contentType: 'application/pdf' }),
      ],
    });
    const c = (url: string) => ctx.classify(ctx.urls.get(url)!);
    expect(c(`${O}/`)).toEqual({ bucket: 'successful', reasons: [] });
    expect(c(`${O}/products/blue-widget`)).toEqual({ bucket: 'blocked', reasons: ['x_robots_tag'] });
    expect(c(`${O}/about-us`)).toEqual({ bucket: 'blocked', reasons: ['canonicalised'] });
    expect(c(`${O}/private`)).toEqual({ bucket: 'blocked', reasons: ['robots_txt'] });
    expect(c(`${O}/old`).bucket).toBe('redirected');
    expect(c(`${O}/gone`).bucket).toBe('broken');
    expect(c(`${O}/file.pdf`)).toEqual({ bucket: 'blocked', reasons: ['non_html'] });
  });

  it('click depth and incoming links', () => {
    const ctx = FAILING.deep_pages!();
    expect(ctx.depth.get(`${O}/`)).toBe(0);
    expect(ctx.depth.get(`${O}/deep/level-6`)).toBe(7);
    expect(ctx.incoming.get(`${O}/about-us`)?.size).toBe(4);
  });
});

describe('duplicate grouping', () => {
  it('groups pages by the shared value and skips canonicalised and noindex pages', () => {
    const ctx = build((s) => {
      for (const i of [1, 2, 3, 4]) s[i]!.title = ['Same title on every one of these pages here'];
      s[3]!.canonical = [`${O}/guides/seo-checklist`]; // handled by canonical
      s[4]!.head = '<meta name="robots" content="noindex">'; // not indexed: not a competitor
    });
    const o = statusOf(ctx, 'title_duplicate');
    expect(o.affected.map((a) => a.url).sort()).toEqual([`${O}/guides/link-building`, `${O}/guides/seo-checklist`]);
    expect(new Set(o.affected.map((a) => a.details!.groupKey)).size).toBe(1);
    expect(o.affected[0]!.details).toMatchObject({ groupSize: 2, title: 'Same title on every one of these pages here' });
    expect(o.extra).toEqual({ handledByCanonical: [{ url: `${O}/products/blue-widget`, canonical: `${O}/guides/seo-checklist`, value: 'Same title on every one of these pages here' }] });
  });

  it('separate groups per value', () => {
    const ctx = build((s) => void ((s[1]!.meta = s[2]!.meta = [pad('Group one description', 150)]), (s[3]!.meta = s[4]!.meta = [pad('Group two description', 150)])));
    const o = statusOf(ctx, 'meta_description_duplicate');
    expect(new Set(o.affected.map((a) => a.details!.groupKey)).size).toBe(2);
  });
});

describe('near-duplicate detection', () => {
  const base = text(400, 'article');
  const sim = (a: string, b: string) => minhashSimilarity(decodeMinhash(minhash(a))!, decodeMinhash(minhash(b))!);
  /** Replaces words [from, from + n) of a space-separated text. */
  const swap = (t: string, from: number, n: number, seed: string) =>
    t.split(' ').map((w, i) => (i >= from && i < from + n ? `${seed}${i}` : w)).join(' ');

  it('identical text has similarity 1; a few changed words stays ≥ 85%; unrelated text is far apart', () => {
    const nearly = base.replace('articlealpha0', 'changed').replace('articleriver1', 'edited').replace('articlestone2', 'tweaked');
    expect(sim(base, base)).toBe(1);
    expect(sim(base, nearly)).toBeGreaterThanOrEqual(AUDIT_THRESHOLDS.nearDuplicateSimilarity);
    expect(sim(base, text(400, 'unrelated'))).toBeLessThan(0.2);
  });

  it('a signature from an older version or of empty text decodes to null', () => {
    expect(minhash('')).toBeNull();
    expect(decodeMinhash('ff00ff00ff00ff00')).toBeNull();
    expect(decodeMinhash(null)).toBeNull();
  });

  it('a block repeated many times (URL-encoded HTML in a post) does not make unrelated pages near-duplicates', () => {
    // "%3Cdiv%20style...%0D%0A%20%20%20%20" splits into tokens like "20 20 20" and "0d 0a 20", hundreds of times.
    const junk = Array.from({ length: 300 }, () => '%0D%0A%20%20%20%20%3Ctable%20style%3D%22width%3A100%25%22%3E').join('');
    const a = `${text(500, 'pune')} ${junk}`;
    const b = `${text(300, 'property')} ${junk}`;
    expect(sim(a, b)).toBeLessThan(AUDIT_THRESHOLDS.nearDuplicateSimilarity);
  });

  it('template pages that share a layout but differ in place names and some lines are not near-duplicates', () => {
    const template = text(300, 'servicedapartment');
    const city = (name: string) => `${template} ${text(100, name)}`;
    expect(sim(city('nagpur'), city('manhattan'))).toBeLessThan(AUDIT_THRESHOLDS.nearDuplicateSimilarity);
    const ctx = build((s) => void ((s[1]!.body = `<p>${city('nagpur')}</p>`), (s[2]!.body = `<p>${city('manhattan')}</p>`), (s[3]!.body = `<p>${city('lowerparel')}</p>`)));
    expect(statusOf(ctx, 'duplicate_content').affected).toHaveLength(0);
  });

  it('duplicate_content clusters exact and near duplicates with a similarity %', () => {
    const nearly = base.replace('articlealpha0', 'changed').replace('articleriver1', 'edited');
    const ctx = build((s) => void ((s[1]!.body = `<p>${base}</p>`), (s[2]!.body = `<p>${nearly}</p>`), (s[3]!.body = `<p>${words400}</p>`), (s[4]!.body = `<p>${words400}</p>`), (s[3]!.links = ['/']), (s[4]!.links = ['/']), (s[4]!.h1 = s[3]!.h1)));
    const o = statusOf(ctx, 'duplicate_content');
    const groups = new Map<string, Record<string, unknown>[]>();
    for (const a of o.affected) groups.set(String(a.details!.groupKey), [...(groups.get(String(a.details!.groupKey)) ?? []), a.details!]);
    expect(groups.size).toBe(2);
    const kinds = [...groups.values()].map((g) => g[0]!.match).sort();
    expect(kinds).toEqual(['Exact', 'Near-duplicate']);
    const near = [...groups.values()].find((g) => g[0]!.match === 'Near-duplicate')!;
    expect(near[0]!.similarity).toBeGreaterThanOrEqual(AUDIT_THRESHOLDS.nearDuplicateSimilarity);
    expect(near[0]!.similarity).toBeLessThan(1);
  });

  it('does not chain pages into one group: B is like A and C is like B, but C is not like A', () => {
    const a = text(1000, 'chain');
    const b = swap(a, 0, 80, 'startedit');
    const c = swap(b, 920, 80, 'endedit');
    expect(sim(a, b)).toBeGreaterThanOrEqual(AUDIT_THRESHOLDS.nearDuplicateSimilarity);
    expect(sim(b, c)).toBeGreaterThanOrEqual(AUDIT_THRESHOLDS.nearDuplicateSimilarity);
    expect(sim(a, c)).toBeLessThan(AUDIT_THRESHOLDS.nearDuplicateSimilarity);
    // /about-us is the shortest URL of the three, so it leads the group.
    const ctx = build((s) => void ((s[4]!.body = `<p>${a}</p>`), (s[1]!.body = `<p>${b}</p>`), (s[2]!.body = `<p>${c}</p>`)));
    const o = statusOf(ctx, 'duplicate_content');
    const urls = o.affected.map((x) => new URL(x.url).pathname).sort();
    expect(urls).toEqual(['/about-us', '/guides/seo-checklist']);
    expect(o.affected.every((x) => x.details!.groupSize === 2)).toBe(true);
  });
});

describe('score', () => {
  it('bands: 0–69 structural, 70–89 quick fixes, 90–100 sound', () => {
    expect(scoreBand(0).key).toBe('structural');
    expect(scoreBand(69).key).toBe('structural');
    expect(scoreBand(70).key).toBe('quick_fixes');
    expect(scoreBand(89).key).toBe('quick_fixes');
    expect(scoreBand(90)).toMatchObject({ key: 'sound', label: 'Technically sound' });
    expect(scoreBand(100).key).toBe('sound');
  });

  it('weights severity and share of pages affected; ignored pages raise the score', () => {
    expect(computeScore([], 100)).toBe(100);
    const crit = computeScore([{ severity: 'CRITICAL', unit: 'page', affectedPages: 100 }], 100);
    const warn = computeScore([{ severity: 'WARNING', unit: 'page', affectedPages: 100 }], 100);
    const rec = computeScore([{ severity: 'RECOMMENDATION', unit: 'page', affectedPages: 100 }], 100);
    expect(crit).toBeLessThan(warn);
    expect(warn).toBeLessThan(rec);
    const few = computeScore([{ severity: 'CRITICAL', unit: 'page', affectedPages: 1 }], 100);
    expect(few).toBeGreaterThan(crit);
    expect(few).toBeLessThan(100);
    // Ignoring pages reduces affectedPages, which can only raise the score.
    const before = computeScore([{ severity: 'WARNING', unit: 'page', affectedPages: 50 }], 100);
    const afterIgnore = computeScore([{ severity: 'WARNING', unit: 'page', affectedPages: 10 }], 100);
    const allIgnored = computeScore([{ severity: 'WARNING', unit: 'page', affectedPages: 0 }], 100);
    expect(afterIgnore).toBeGreaterThan(before);
    expect(allIgnored).toBe(100);
  });

  it('a site that fails everything stays within 0–100', () => {
    const all = CHECKS.map((c) => ({ severity: c.severity, unit: c.unit, affectedPages: 100 }));
    const s = computeScore(all, 100);
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThan(20);
  });
});

describe('exports and fix guide', () => {
  it('CSV escapes quotes/newlines and neutralises formulas', () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell(['a', 'b'])).toBe('a | b');
    expect(toCsv(['h'], [['v']])).toBe('h\r\nv\r\n');
  });

  it('fix guide gives page-specific steps and keeps the Phase 2 AI hook closed', () => {
    const g = buildFixGuide(CHECK_BY_TYPE.get('title_too_long')!, `${O}/x`, { title: 'Long title', length: 74, pixelWidth: 690, target: '50–60' });
    expect(g.current).toEqual(['Current title: "Long title"', 'Length: 74 characters (about 690px wide; Google shows ~580px)']);
    expect(g.steps[0]).toContain('50–60 characters');
    expect(g.ai.available).toBe(false);
  });
});

// Rules fitted to Ubersuggest Pro's audit of a real site (URL-by-URL comparison of its CSV exports).
describe('Ubersuggest-compatible rules', () => {
  const affectedUrls = (ctx: AuditContext, type: string) => statusOf(ctx, type).affected.map((a) => a.url);

  it('title too long: over 65 characters, indexable pages only, not page 2, 3 …', () => {
    const t65 = 'a'.repeat(51) + ' guide title x'; // 65 characters
    const t66 = t65 + 'y';
    expect(t65).toHaveLength(65);
    expect(statusOf(build((s) => void (s[1]!.title = [t65])), 'title_too_long').status).toBe('PASSED');
    expect(affectedUrls(build((s) => void (s[1]!.title = [t66])), 'title_too_long')).toHaveLength(1);
    // A canonicalised copy and a paginated page with the same long title are not counted.
    const ctx = build((s) => [
      ...s,
      { ...s[1]!, path: '/guides/seo-checklist/page/2/', title: [t66] },
      { ...s[1]!, path: '/guides/copy', title: [t66], canonical: [`${O}/guides/seo-checklist`] },
    ]);
    expect(statusOf(ctx, 'title_too_long').status).toBe('PASSED');
  });

  it('4XX counts files linked with <a href>, not files only used as <img>', () => {
    const ctx = build((s) => void (s[0]!.links = [...s[0]!.links!, '/files/full-size.jpg']), {
      extra: [fact(`${O}/files/full-size.jpg`, 'resource', { statusCode: 404, finalStatus: 404, isHtml: false }), fact(`${O}/files/thumb.jpg`, 'resource', { statusCode: 404, finalStatus: 404, isHtml: false })],
      extraLinks: [{ sourceUrl: `${O}/`, targetUrl: `${O}/files/thumb.jpg`, anchorText: null, kind: 'img', isInternal: true, nofollow: false }],
    });
    expect(affectedUrls(ctx, 'pages_4xx')).toEqual([`${O}/files/full-size.jpg`]);
    // A link to a broken file is not a broken page link (it is reported by 4XX).
    expect(statusOf(ctx, 'broken_internal_links').status).toBe('PASSED');
  });

  it('broken links: a canonicalised copy or page 2 that repeats the link is not counted again', () => {
    const ctx = build(
      (s) => [...s, { ...s[1]!, path: '/guides/seo-checklist/page/2/', links: ['/gone'] }, { ...s[1]!, path: '/guides/copy', links: ['/gone'], canonical: [`${O}/guides/seo-checklist`] }, { ...s[1]!, links: [...s[1]!.links!, '/gone'] }].filter((p, i, a) => a.findLastIndex((q) => q.path === p.path) === i),
      { extra: [fact(`${O}/gone`, 'page', { statusCode: 404, finalStatus: 404 })] },
    );
    expect(affectedUrls(ctx, 'broken_internal_links')).toEqual([`${O}/guides/seo-checklist`]);
  });

  it('poorly formatted URL = characters, dynamic or keywords check failed, on indexable pages', () => {
    const dyn = build((s) => [...s.map((p) => ({ ...p, links: [...p.links!, '/guides/seo-checklist?ref=x'] })), { ...s[1]!, path: '/guides/seo-checklist?ref=x', canonical: [] }]);
    const row = statusOf(dyn, 'url_poorly_formatted').affected.find((a) => a.url.includes('?ref=x'));
    expect(row?.details).toMatchObject({ characters: 'Passed', dynamic: 'Failed', keywords: 'Passed' });
    // Keywords compare whole words, short ones included: "in" in /in/mumbai/ matches "Apartments in Bangalore".
    expect(urlLacksKeyword('https://ex.com/in/bengaluru/', 'Service Apartments in Bangalore')).toBe(false);
    expect(urlLacksKeyword('https://ex.com/sg/', 'Service Apartments in Singapore')).toBe(true);
    expect(urlLacksKeyword('https://ex.com/jp/sappora/', 'Service Apartments in Sapporo Japan')).toBe(true);
    expect(urlLacksKeyword('https://ex.com/th/hatyai/', 'Service Apartments in Hat Yai')).toBe(true);
    // An uppercase URL canonicalised to its lowercase twin is not reported (only indexable pages are).
    const upper = build((s) => [...s, { ...s[1]!, path: '/Guides/SEO-Checklist', canonical: [`${O}/guides/seo-checklist`] }]);
    expect(statusOf(upper, 'url_poorly_formatted').status).toBe('PASSED');
  });

  it('slow pages: load time over 3 s; a slow server response alone does not flag', () => {
    expect(statusOf(build((s) => void (s[1]!.fact = { loadMs: 900, ttfbMs: 850 })), 'slow_pages').status).toBe('PASSED');
    expect(affectedUrls(build((s) => void (s[1]!.fact = { loadMs: 3200, ttfbMs: 300 })), 'slow_pages')).toHaveLength(1);
  });
});
