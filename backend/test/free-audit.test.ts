import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/config/database.js';
import { closeRedis } from '../src/config/redis.js';
import { closeFreeAuditQueue } from '../src/queues/free-audit.queue.js';
import { DEFAULT_POLICY, setNetworkPolicy } from '../src/services/crawler/safe-fetch.js';
import { BrowserRenderer, collectPage } from '../src/services/free-audit/collect.js';
import { buildReport, RULES } from '../src/services/free-audit/engine.js';
import { freeAuditService, parseAuditInput } from '../src/services/free-audit/free-audit.service.js';
import { CATEGORIES, labPerformanceScore } from '../src/services/free-audit/score.js';
import type { FreeAuditReport } from '../src/services/free-audit/types.js';
import { FixtureSite, testPolicy } from './fixture-server.js';
import { client, resetDb } from './helpers.js';

let site: FixtureSite;

const SECURE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
  'content-security-policy': "default-src 'self'; frame-ancestors 'self'",
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=()',
  'cross-origin-opener-policy': 'same-origin',
  'cache-control': 'public, max-age=300',
};

const prose = Array.from({ length: 40 }, (_, i) => `Our guide explains step ${i + 1} of choosing a good pair of running shoes for your feet and the roads you run on.`).join(' ');

function goodPage(origin: string) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Running shoes: how to choose the right pair for you</title>
<meta name="description" content="A practical guide to choosing running shoes: cushioning, fit, drop and terrain explained, with a checklist to take to the shop and the mistakes to avoid.">
<link rel="canonical" href="${origin}/running-shoes-guide"><link rel="icon" href="/favicon.png">
<meta property="og:title" content="Running shoes guide"><meta property="og:description" content="How to choose"><meta property="og:image" content="${origin}/og.png"><meta property="og:url" content="${origin}/running-shoes-guide"><meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","@id":"${origin}/#org","name":"Shoe Lab","url":"${origin}/","logo":"${origin}/logo.png","sameAs":["https://www.instagram.com/shoelab","https://www.linkedin.com/company/shoelab","https://www.youtube.com/shoelab"]},{"@type":"WebSite","@id":"${origin}/#site","name":"Shoe Lab","url":"${origin}/"},{"@type":"Article","headline":"Running shoes: how to choose the right pair for you","image":"${origin}/og.png","datePublished":"2026-11-01","dateModified":"2026-12-01","author":{"@type":"Person","name":"Asha Rao","url":"${origin}/team/asha"}}]}</script>
</head><body><a href="#main">Skip to content</a><header><nav><a href="/">Home</a> <a href="/about">About</a> <a href="/contact">Contact</a></nav></header>
<main id="main"><article><h1>How to choose running shoes</h1><p class="byline">By <a rel="author" href="/team/asha">Asha Rao</a>, <time datetime="2026-12-01">1 December 2026</time></p>
<h2>Fit comes first</h2><p>${prose}</p><h2>Checklist</h2><ul><li>Cushioning</li><li>Drop</li><li>Terrain</li></ul>
<figure><img src="/shoe.webp" alt="Side view of a neutral road running shoe" width="800" height="500" fetchpriority="high"><figcaption>A neutral road shoe.</figcaption></figure>
<p>Sources: <a href="https://example.org/research">a gait study</a>. Customer reviews rated us 4.8 of 5.</p></article></main>
<footer><a href="/privacy">Privacy policy</a> <a href="/terms">Terms</a> <address>12 High Street, Leeds LS1 4AB</address> <a href="https://www.instagram.com/shoelab">Instagram</a> © ${new Date().getFullYear()} Shoe Lab</footer></body></html>`;
}

const BAD_PAGE = `<html><head><meta name="robots" content="noindex"></head><body><div><span>Welcome {{ user.name }}</span><img src="/IMG_0042.jpg"><a href="javascript:void(0)">click here</a></div></body></html>`;

function registerSites() {
  const good = site.url('good.test').replace(/\/$/, '');
  site.routes.set('/running-shoes-guide', { body: goodPage(good), headers: SECURE_HEADERS });
  site.routes.set('/shoe.webp', { type: 'image/webp', body: Buffer.alloc(2000, 1) });
  site.routes.set('/robots.txt', { type: 'text/plain', body: 'User-agent: *\nAllow: /\nSitemap: /sitemap.xml\n' });
  site.routes.set('/sitemap.xml', { type: 'application/xml', body: '<?xml version="1.0"?><urlset><url><loc>/running-shoes-guide</loc></url></urlset>' });
  site.routes.set('/llms.txt', { type: 'text/plain', body: '# Shoe Lab\n> Guides to choosing running shoes.\n' });
  site.routes.set('/bad', BAD_PAGE);
  site.routes.set('/IMG_0042.jpg', { status: 404, body: 'nope' });
}

const audit = async (path: string, host = 'good.test') => {
  const { data } = await collectPage(site.url(host, path), { userAgent: 'RankFixBot/1.0', timeoutMs: 10_000, renderer: null });
  return buildReport(data, { startedAt: Date.now(), hasScreenshot: false });
};
const rule = (r: FreeAuditReport, id: string) => {
  const x = r.rules.find((y) => y.id === id);
  if (!x) throw new Error(`no rule ${id}`);
  return x;
};

beforeAll(async () => {
  site = await new FixtureSite().start();
  registerSites();
  setNetworkPolicy(testPolicy());
});
afterAll(async () => {
  setNetworkPolicy(DEFAULT_POLICY);
  await site.stop();
  await closeFreeAuditQueue();
  await closeRedis();
  await prisma.$disconnect();
});
beforeEach(resetDb);

describe('free audit engine', () => {
  it('has unique rules in every category and weights that sum to 100', () => {
    expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
    expect(RULES.length).toBeGreaterThanOrEqual(250);
    expect(CATEGORIES.reduce((a, c) => a + c.weight, 0)).toBe(100);
    for (const c of CATEGORIES) expect(RULES.some((r) => r.cat === c.id)).toBe(true);
  });

  it('scores a well-built page highly and explains what is left', async () => {
    const r = await audit('/running-shoes-guide');
    expect(r.status).toBe(200);
    expect(r.caps).toEqual([]);
    expect(r.score).toBeGreaterThanOrEqual(80);
    expect(['A', 'B']).toContain(r.grade);
    for (const id of ['core-title-present', 'core-description-present', 'core-h1-present', 'core-canonical-present', 'schema-present', 'schema-valid', 'images-alt-present', 'geo-llms-txt', 'geo-semantic-html', 'i18n-lang-attribute', 'eeat-about-page', 'eeat-privacy-policy', 'social-og-image']) {
      expect(rule(r, id).status, id).toBe('pass');
    }
    // Over plain http the fixture cannot pass the HTTPS checks.
    expect(rule(r, 'security-https').status).toBe('fail');
    expect(rule(r, 'security-https').fix).toMatch(/https/i);
    // Browser-only checks are left out of the score without a render.
    expect(rule(r, 'cwv-lcp').status).toBe('na');
    expect(r.lab).toBeNull();
    expect(r.totals.checks).toBe(RULES.length);
    expect(r.totals.passed + r.totals.warnings + r.totals.failed + r.totals.notApplicable).toBe(RULES.length);
  });

  it('caps a noindex page and fails the basics on a broken one', async () => {
    const r = await audit('/bad', 'bad.test');
    expect(r.caps.map((c) => c.id)).toContain('noindex');
    expect(r.score).toBeLessThanOrEqual(20);
    expect(r.grade).toBe('F');
    expect(r.uncappedScore).toBeGreaterThan(r.score);
    for (const id of ['core-title-present', 'core-viewport-present', 'core-h1-present', 'htmlval-missing-doctype', 'images-alt-present', 'images-broken', 'content-placeholder-text', 'i18n-lang-attribute']) {
      expect(rule(r, id).status, id).toBe('fail');
    }
    expect(rule(r, 'images-broken').items[0]).toContain('404');
    expect(rule(r, 'core-robots-meta').status).toBe('warn');
  });

  it('scores lab metrics on Lighthouse curves', () => {
    expect(labPerformanceScore({ ttfbMs: 100, fcpMs: 900, lcpMs: 1200, cls: 0, tbtMs: 0, loadMs: 1500 })).toBeGreaterThanOrEqual(95);
    expect(labPerformanceScore({ ttfbMs: 2000, fcpMs: 6000, lcpMs: 9000, cls: 0.4, tbtMs: 1500, loadMs: 12000 })).toBeLessThan(20);
    const mid = labPerformanceScore({ ttfbMs: 600, fcpMs: 3000, lcpMs: 4000, cls: 0.25, tbtMs: 600, loadMs: 5000 })!;
    expect(mid).toBeGreaterThanOrEqual(45);
    expect(mid).toBeLessThanOrEqual(55);
  });

  it('accepts bare domains and rejects junk', () => {
    expect(parseAuditInput('example.com')).toBe('https://example.com/');
    expect(parseAuditInput('  https://Example.com/Page?utm_source=x ')).toBe('https://example.com/Page');
    expect(parseAuditInput('not a url')).toBeNull();
    expect(parseAuditInput('localhost')).toBeNull();
    expect(parseAuditInput('ftp://example.com')).toBeNull();
  });
});

describe('free audit API (no account)', () => {
  it('queues an audit, runs it and serves the report', async () => {
    const c = await client();
    const url = site.url('good.test', '/running-shoes-guide');
    const started = (await c.post('/api/public/free-audits', { url }).expect(201)).body;
    expect(started.reused).toBe(false);
    expect((await c.get(`/api/public/free-audits/${started.id}`).expect(200)).body.status).toBe('QUEUED');

    await freeAuditService.run(started.id, { renderer: null, psi: false });
    const done = (await c.get(`/api/public/free-audits/${started.id}`).expect(200)).body;
    expect(done.status).toBe('COMPLETED');
    expect(done.score).toBe(done.report.score);
    expect(done.report.categories).toHaveLength(CATEGORIES.length);
    expect(done.report.lighthouse.source).toBe('estimate');
    await c.get(`/api/public/free-audits/${started.id}/screenshot.jpg`).expect(404);

    // The same URL within the cache window reuses the finished audit.
    const again = (await c.post('/api/public/free-audits', { url }).expect(200)).body;
    expect(again).toEqual({ id: started.id, reused: true });
  });

  it('reports a page that cannot be fetched as a failed audit', async () => {
    const c = await client();
    site.routes.set('/file.pdf', { type: 'application/pdf', body: '%PDF' });
    const { id } = (await c.post('/api/public/free-audits', { url: site.url('good.test', '/file.pdf') }).expect(201)).body;
    await freeAuditService.run(id, { renderer: null, psi: false });
    const r = (await c.get(`/api/public/free-audits/${id}`).expect(200)).body;
    expect(r.status).toBe('FAILED');
    expect(r.error.code).toBe('NOT_HTML');
  });

  it('rejects junk, private addresses, and too many audits from one visitor', async () => {
    const c = await client();
    await c.post('/api/public/free-audits', { url: 'not a website' }).expect(400);
    setNetworkPolicy(DEFAULT_POLICY);
    try {
      await c.post('/api/public/free-audits', { url: 'http://127.0.0.1/' }).expect(400);
    } finally {
      setNetworkPolicy(testPolicy());
    }
    for (let i = 0; i < 10; i++) await c.post('/api/public/free-audits', { url: site.url(`s${i}.test`, '/running-shoes-guide') }).expect(201);
    const limited = await c.post('/api/public/free-audits', { url: site.url('s99.test', '/running-shoes-guide') }).expect(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });

  it('needs the CSRF token like every other write', async () => {
    const c = await client();
    await c.agent.post('/api/public/free-audits').send({ url: 'example.com' }).expect(403);
    await c.get('/api/public/free-audits/doesnotexist0000').expect(404);
  });
});

describe('free audit in a real browser', () => {
  it('renders the page, measures it and takes a screenshot', { timeout: 90_000 }, async () => {
    const renderer = new BrowserRenderer({ userAgent: 'RankFixBot/1.0', timeoutMs: 30_000 });
    try {
      const { data, screenshot } = await collectPage(site.url('good.test', '/running-shoes-guide'), { userAgent: 'RankFixBot/1.0', timeoutMs: 10_000, renderer });
      expect(screenshot?.subarray(0, 2).toString('hex')).toBe('ffd8'); // JPEG
      expect(data.rendered?.metrics.fcpMs).toBeGreaterThan(0);
      expect(data.rendered?.mobile.viewportWidth).toBe(393);
      expect(data.rendered?.mobile.scrollWidth).toBeLessThanOrEqual(400);
      const r = buildReport(data, { startedAt: Date.now(), hasScreenshot: true });
      expect(rule(r, 'cwv-lcp').status).not.toBe('na');
      expect(rule(r, 'mobile-horizontal-scroll').status).toBe('pass');
      expect(r.lab?.requests).toBeGreaterThan(0);
      expect(r.lighthouse.performance).toBeGreaterThan(0);
    } finally {
      await renderer.close();
    }
  });
});
