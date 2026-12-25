import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/config/database.js';
import { closeRedis } from '../src/config/redis.js';
import { closeSiteAuditQueue } from '../src/queues/site-audit.queue.js';
import { runSiteAudit } from '../src/services/site-audit/audit-runner.js';
import type { SpeedTesterLike } from '../src/services/site-audit/speed.js';
import { DEFAULT_POLICY, setNetworkPolicy } from '../src/services/crawler/safe-fetch.js';
import { registerShop } from './audit-fixture-site.js';
import { FixtureSite, testPolicy } from './fixture-server.js';
import { clientWithProject, registeredClient, resetDb, grantPlan } from './helpers.js';

/** Deterministic stand-in for the Playwright speed test (the real one is covered in site-audit-speed.test.ts). */
const fakeSpeed: SpeedTesterLike = {
  measure: async (url, device, hints) => ({
    url,
    device,
    ttfbMs: 50,
    fcpMs: device === 'mobile' ? 1800 : 600,
    lcpMs: device === 'mobile' ? 2600 : 900,
    loadMs: url.includes('/slow') ? 4000 : device === 'mobile' ? 2200 : 800,
    pageBytes: 30_000,
    requests: 4,
    causes: hints.compressed ? [] : ['no_compression'],
    error: null,
  }),
  close: async () => {},
};

let site: FixtureSite;
type C = Awaited<ReturnType<typeof clientWithProject>>;
type Overview = {
  audit: { id: string; status: string; score: number; previousScore: number | null; pagesCrawled: number; error: string | null };
  band: { key: string; label: string };
  counters: Record<string, number>;
  pagesDiscovered: { buckets: Record<string, number>; reasons: Record<string, number>; total: number };
  topIssues: { type: string; pages: number }[];
  checks: { type: string; status: string; count: number; pages: number; severity: string; label: string; unit: string; added: number | null; removed: number | null; handledByCanonical: number }[];
  history: { score: number }[];
  speed: { sampled: number; mobile: { loadMs: number } } | null;
};

async function websiteFor(c: C) {
  return prisma.website.create({
    data: { organizationId: c.project.organizationId, projectId: c.project.id, baseUrl: site.url('shop.test').replace(/\/$/, ''), hostname: 'shop.test' },
  });
}

async function audit(c: C, websiteId: string, body: object = {}) {
  const started = (await c.post(`/api/websites/${websiteId}/audits`, body).expect(202)).body;
  const status = await runSiteAudit(started.id, { speedTester: fakeSpeed });
  const overview = (await c.get(`/api/websites/${websiteId}/audits/${started.id}`).expect(200)).body as Overview;
  return { id: started.id as string, status, overview };
}

const check = (o: Overview, type: string) => {
  const c = o.checks.find((x) => x.type === type);
  if (!c) throw new Error(`no check ${type}`);
  return c;
};

beforeAll(async () => {
  site = await new FixtureSite().start();
  registerShop(site);
  setNetworkPolicy(testPolicy());
});
afterAll(async () => {
  setNetworkPolicy(DEFAULT_POLICY);
  await site.stop();
  await closeSiteAuditQueue();
  await closeRedis();
  await prisma.$disconnect();
});
beforeEach(resetDb);

describe('site audit end to end (fixture site)', () => {
  it('crawls the fixture site, runs every check and reports what is wrong', { timeout: 120_000 }, async () => {
    const c = await clientWithProject('auditor');
    await grantPlan(c.project.organizationId, 'basic'); // the fixture site has more pages than the Free cap
    const web = await websiteFor(c);
    await c.put(`/api/websites/${web.id}/audit-settings`, { maxPages: 200, speedSampleSize: 3 }).expect(200);
    const { id, status, overview: o } = await audit(c, web.id);

    expect(status).toBe('COMPLETED');
    expect(o.audit.pagesCrawled).toBeGreaterThan(50);
    expect(o.audit.score).toBeGreaterThanOrEqual(0);
    expect(o.audit.score).toBeLessThan(90);
    expect(['structural', 'quick_fixes', 'sound']).toContain(o.band.key);
    expect(site.userAgents.some((ua) => ua.startsWith('RankFixBot/1.0'))).toBe(true);
    expect(site.hits.some((h) => h.startsWith('/private/'))).toBe(false); // robots.txt respected

    const mismatches: string[] = [];
    const failed = (t: string) => check(o, t).status !== 'FAILED' && mismatches.push(`${t}: ${check(o, t).status} (expected FAILED)`);
    const passed = (t: string) => check(o, t).status !== 'PASSED' && mismatches.push(`${t}: ${check(o, t).status} (expected PASSED)`);
    // A. crawlability
    for (const t of ['pages_4xx', 'pages_5xx', 'pages_unreachable', 'redirects_3xx', 'temporary_redirects', 'redirect_chains', 'redirect_loops', 'links_to_redirects',
      'broken_internal_links', 'broken_external_links', 'broken_images', 'robots_blocked_linked', 'noindex_pages', 'blocked_pages_linked', 'nofollow_internal_links',
      'orphan_pages', 'single_incoming_link', 'deep_pages', 'unlinked_pagination']) failed(t);
    // B. site-level (fixture is HTTP-only on a random port)
    for (const t of ['sitemap_bad_urls', 'http_pages', 'http_not_redirected', 'www_not_redirected']) failed(t);
    passed('robots_txt_missing');
    passed('sitemap_issues');
    passed('favicon_missing');
    expect(check(o, 'ssl_certificate').status).toBe('NOT_APPLICABLE');
    expect(check(o, 'mixed_content').status).toBe('PASSED'); // HTTP pages cannot have mixed content
    // C–J. on-page
    for (const t of ['title_missing', 'title_too_long', 'title_too_short', 'title_duplicate', 'title_multiple', 'meta_description_missing', 'meta_description_too_long',
      'meta_description_too_short', 'meta_description_multiple', 'h1_missing', 'low_word_count', 'duplicate_content', 'url_poorly_formatted',
      'parameter_page_patterns', 'canonical_missing', 'canonical_bad_target', 'canonical_multiple', 'canonical_mismatch', 'slow_pages', 'uncompressed_pages',
      'images_missing_alt', 'images_missing_dimensions', 'viewport_missing', 'lang_missing', 'charset_missing', 'doctype_missing', 'json_ld_invalid', 'hreflang_invalid',
      'too_many_links']) failed(t);
    expect(mismatches).toEqual([]);
    expect(check(o, 'broken_external_links').count).toBe(1); // 404 counted, 403 (bot-blocked) not
    expect(check(o, 'title_duplicate').pages).toBe(10);
    expect(check(o, 'duplicate_content').handledByCanonical).toBeGreaterThanOrEqual(1);

    // Duplicate titles grouped by the shared value.
    const grouped = (await c.get(`/api/websites/${web.id}/audits/${id}/issues?type=title_duplicate&grouped=true`).expect(200)).body;
    expect(grouped.totalGroups).toBe(1);
    expect(grouped.groups[0]).toMatchObject({ label: 'Blog post | Shop', count: 10 });

    // Near + exact duplicate content, canonicalised copy handled separately.
    const dupes = (await c.get(`/api/websites/${web.id}/audits/${id}/issues?type=duplicate_content&grouped=true`).expect(200)).body;
    expect(dupes.totalGroups).toBe(2);
    const matches = dupes.groups.flatMap((g: { items: { details: { match: string; similarity: number } }[] }) => g.items.map((i) => i.details));
    expect(matches.some((m: { match: string; similarity: number }) => m.match === 'Near-duplicate' && m.similarity >= 0.9 && m.similarity < 1)).toBe(true);
    expect(dupes.check.handledByCanonical.some((h: { url: string }) => h.url.endsWith('/canonical-dup'))).toBe(true);

    // Pages Discovered buckets and reasons.
    expect(o.pagesDiscovered.buckets.successful).toBeGreaterThan(20);
    expect(o.pagesDiscovered.buckets.redirected).toBe(3); // /old-page, /temp, /chain-a (loops count as broken)
    expect(o.pagesDiscovered.buckets.broken).toBeGreaterThanOrEqual(4);
    expect(o.pagesDiscovered.reasons).toMatchObject({ robots_txt: 1, x_robots_tag: 1, meta_robots: 25, non_html: 3 }); // non-HTML: the PDF and two image URLs
    expect(o.pagesDiscovered.reasons.canonicalised).toBeGreaterThanOrEqual(2);
    const blocked = (await c.get(`/api/websites/${web.id}/audits/${id}/pages?bucket=blocked&reason=x_robots_tag`).expect(200)).body;
    expect(blocked.items[0]).toMatchObject({ reasons: ['Blocked (X-Robots-Tag header)'] });
    const pagesCsv = (await c.get(`/api/websites/${web.id}/audits/${id}/pages/export?bucket=broken`).expect(200)).text;
    expect(pagesCsv).toContain('/server-error');

    // Parameter pattern.
    const params = (await c.get(`/api/websites/${web.id}/audits/${id}/issues?type=parameter_page_patterns`).expect(200)).body;
    const listing = params.items.find((i: { details: { pattern: string } }) => i.details.pattern.includes('/listing?category&q'));
    expect(listing.details).toMatchObject({ pages: 25, crawled: 25, noindex: 25 });
    expect(params.items.some((i: { details: { pattern: string; pages: number } }) => i.details.pattern.includes('/about?ref') && i.details.pages === 310)).toBe(true);

    // Specific details.
    const long = (await c.get(`/api/websites/${web.id}/audits/${id}/issues?type=title_too_long`).expect(200)).body;
    expect(long.items[0].details.length).toBeGreaterThan(60);
    const fix = (await c.get(`/api/websites/${web.id}/audits/${id}/issues/${long.items[0].id}/fix`).expect(200)).body;
    expect(fix.current.join(' ')).toMatch(/characters/);
    expect(fix.ai.available).toBe(false);
    const broken = (await c.get(`/api/websites/${web.id}/audits/${id}/issues?type=broken_internal_links`).expect(200)).body;
    const brokenRow = broken.items.find((i: { details: { targets: string[] } }) => i.details.targets.some((t) => t.endsWith('/missing')));
    expect(brokenRow.details.statuses[brokenRow.details.targets.findIndex((t: string) => t.endsWith('/missing'))]).toBe('404');

    // Overview extras.
    expect(o.topIssues.length).toBe(5);
    expect(o.counters.critical).toBeGreaterThan(0);
    expect(o.speed?.sampled).toBe(3);

    // CSV export (all, one type, selected rows).
    const all = (await c.get(`/api/websites/${web.id}/audits/${id}/export?format=csv`).expect(200)).text;
    expect(all.split('\r\n')[0]).toContain('issue_type,issue,severity');
    const sel = (await c.post(`/api/websites/${web.id}/audits/${id}/export`, { type: 'title_too_long', ids: [long.items[0].id] }).expect(200)).text;
    expect(sel.trim().split('\r\n')).toHaveLength(2);

    if (process.env.AUDIT_PRINT) printSummary(o, grouped);
  });

  it('ignores pages for an issue (now and in future audits), compares with the previous audit, and undoes', { timeout: 120_000 }, async () => {
    const c = await clientWithProject('ignorer');
    await grantPlan(c.project.organizationId, 'basic'); // the fixture site has more pages than the Free cap
    const web = await websiteFor(c);
    await c.put(`/api/websites/${web.id}/audit-settings`, { maxPages: 200, speedTest: false, speedSampleSize: 0 }).expect(200);
    const first = await audit(c, web.id);
    const urls = (await c.get(`/api/websites/${web.id}/audits/${first.id}/issues?type=title_duplicate&pageSize=100`).expect(200)).body.items.map((i: { url: string }) => i.url);
    expect(urls).toHaveLength(10);

    const ignored = (await c.post(`/api/websites/${web.id}/audits/${first.id}/ignores`, { issueType: 'title_duplicate', urls }).expect(200)).body;
    expect(ignored.issue).toMatchObject({ count: 0, ignored: 10, status: 'PASSED' });
    expect(ignored.score).toBeGreaterThan(first.overview.audit.score);
    const shown = (await c.get(`/api/websites/${web.id}/audits/${first.id}/issues?type=title_duplicate&ignored=only`).expect(200)).body;
    expect(shown.total).toBe(10);

    const second = await audit(c, web.id);
    expect(check(second.overview, 'title_duplicate')).toMatchObject({ status: 'PASSED', count: 0 });
    expect(second.overview.audit.previousScore).toBe(ignored.score);
    expect(check(second.overview, 'pages_4xx')).toMatchObject({ added: 0, removed: 0 });
    expect(second.overview.history).toHaveLength(2);

    const undone = (await c.post(`/api/websites/${web.id}/audits/${second.id}/ignores/remove`, { issueType: 'title_duplicate', urls }).expect(200)).body;
    expect(undone.issue).toMatchObject({ count: 10, ignored: 0 });
    expect(await prisma.siteAuditIgnore.count()).toBe(0);
  });

  it('audits a single page without crawling the site', { timeout: 60_000 }, async () => {
    const c = await clientWithProject('single');
    const web = await websiteFor(c);
    site.hits.length = 0;
    const { status, overview } = await audit(c, web.id, { mode: 'single', url: site.url('shop.test', '/long-title') });
    expect(status).toBe('COMPLETED');
    expect(overview.audit.pagesCrawled).toBe(1);
    expect(check(overview, 'title_too_long').count).toBe(1);
    expect(site.hits.filter((h) => h.startsWith('/blog/post'))).toHaveLength(0);
    await c.post(`/api/websites/${web.id}/audits`, { mode: 'single', url: 'https://elsewhere.example/page' }).expect(400);
  });

  it('honours exclude patterns, ignoreParams and robots settings', { timeout: 60_000 }, async () => {
    const c = await clientWithProject('settings');
    await grantPlan(c.project.organizationId, 'basic'); // the fixture site has more pages than the Free cap
    const web = await websiteFor(c);
    await c.put(`/api/websites/${web.id}/audit-settings`, { maxPages: 200, excludePatterns: ['/blog/'], ignoreParams: true, respectRobots: false, speedTest: false, speedSampleSize: 0 }).expect(200);
    site.hits.length = 0;
    const { overview } = await audit(c, web.id);
    expect(site.hits.some((h) => h.startsWith('/blog/post'))).toBe(false);
    expect(site.hits.filter((h) => h.startsWith('/listing'))).toHaveLength(1); // ?category&q variants collapse into one URL
    expect(site.hits.some((h) => h.startsWith('/private/'))).toBe(true);
    expect(overview.pagesDiscovered.reasons.robots_txt).toBe(1); // still reported as blocked by robots.txt
  });

  it('fails with a clear message when the site blocks the bot', async () => {
    const blocker = await new FixtureSite().start();
    blocker.routes.set('/robots.txt', { type: 'text/plain', body: 'User-agent: *\nDisallow:' });
    blocker.routes.set('/', { status: 403, body: 'Forbidden' });
    const c = await clientWithProject('blocked');
    const web = await prisma.website.create({ data: { organizationId: c.project.organizationId, projectId: c.project.id, baseUrl: blocker.url('blocked.test').replace(/\/$/, ''), hostname: 'blocked.test' } });
    const { status, overview } = await audit(c, web.id);
    await blocker.stop();
    expect(status).toBe('FAILED');
    expect(overview.audit.error).toMatch(/HTTP 403.*blocking bots/);
  });

  it('follows trailing-slash redirects and audits the destination pages (sitemap lists /a, server 308s to /a/)', { timeout: 60_000 }, async () => {
    const slash = await new FixtureSite().start();
    try {
      const u = (p: string) => slash.url('slash.test', p);
      const page = (path: string, title: string, links: string[]) =>
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><link rel="canonical" href="${u(path)}"></head><body><h1>${title}</h1>${links.map((l) => `<a href="${l}">${l}</a>`).join(' ')}</body></html>`;
      const to = (location: string) => ({ status: 308, headers: { location } });
      slash.routes.set('/robots.txt', { type: 'text/plain', body: `User-agent: *\nSitemap: ${u('/sitemap.xml')}\n` });
      slash.routes.set('/sitemap.xml', { type: 'application/xml', body: `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/guide', '/pricing'].map((p) => `<url><loc>${u(p)}</loc></url>`).join('')}</urlset>` });
      slash.routes.set('/', page('/', 'Home of the slash site with two guides', ['/guide/', '/pricing/']));
      slash.routes.set('/guide', to(u('/guide/')));
      slash.routes.set('/pricing', to(u('/pricing/')));
      slash.routes.set('/guide/', page('/guide/', 'Same title on both pages', ['/']));
      slash.routes.set('/pricing/', page('/pricing/', 'Same title on both pages', ['/']));

      const c = await clientWithProject('slash');
      const web = await prisma.website.create({
        data: { organizationId: c.project.organizationId, projectId: c.project.id, baseUrl: u('').replace(/\/$/, ''), hostname: 'slash.test' },
      });
      const { status, overview: o } = await audit(c, web.id);
      expect(status).toBe('COMPLETED');
      // Both sitemap URLs redirect, and both destinations are parsed as real pages.
      expect(o.pagesDiscovered.buckets.redirected).toBe(2);
      expect(o.pagesDiscovered.buckets.successful).toBe(3);
      expect(check(o, 'sitemap_bad_urls').count).toBe(2);
      // Page-level checks ran on the destinations: the duplicate title is found.
      expect(check(o, 'title_duplicate').count).toBe(2);
    } finally {
      await slash.stop();
    }
  });

  it('status-checks internal pages left over at the page limit, so links to them are not reported as unchecked', { timeout: 60_000 }, async () => {
    const small = await new FixtureSite().start();
    try {
      const u = (p: string) => small.url('limit.test', p);
      const page = (title: string, links: string[]) =>
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1>${links.map((l) => `<a href="${l}">${l}</a>`).join(' ')}</body></html>`;
      small.routes.set('/robots.txt', { type: 'text/plain', body: 'User-agent: *\n' });
      small.routes.set('/', page('Home page of the small site with five sections', ['/one', '/two', '/three', '/four', '/gone']));
      for (const p of ['/one', '/two', '/three', '/four']) small.routes.set(p, page(`Section ${p} of the small site with a long title`, ['/', '/gone']));

      const c = await clientWithProject('limit');
      const web = await prisma.website.create({
        data: { organizationId: c.project.organizationId, projectId: c.project.id, baseUrl: u('').replace(/\/$/, ''), hostname: 'limit.test' },
      });
      await c.put(`/api/websites/${web.id}/audit-settings`, { maxPages: 2, speedTest: false, speedSampleSize: 0 }).expect(200);
      const { id, overview: o } = await audit(c, web.id);
      expect(o.audit.pagesCrawled).toBe(2);
      // /gone was never crawled (page limit), but its 404 is known from the status check after the crawl.
      expect(check(o, 'pages_4xx').count).toBe(1);
      const broken = (await c.get(`/api/websites/${web.id}/audits/${id}/issues?type=broken_internal_links`).expect(200)).body;
      expect(JSON.stringify(broken)).toContain(u('/gone'));
      const row = await prisma.siteAuditCheck.findFirst({ where: { auditId: id, issueType: 'broken_internal_links' } });
      expect((row?.skipped as { skippedCount?: number } | null)?.skippedCount ?? 0).toBe(0);
    } finally {
      await small.stop();
    }
  });

  it('a resumed audit still checks images and external links found before the restart', { timeout: 120_000 }, async () => {
    const c = await clientWithProject('resume');
    const web = await websiteFor(c);
    const first = await audit(c, web.id);
    expect(check(first.overview, 'broken_images').status).toBe('FAILED');
    // Simulate a worker that died after the crawl, before the link checks: pages and links are stored, status checks are not.
    await prisma.siteAuditPage.deleteMany({ where: { auditId: first.id, kind: { in: ['resource', 'external'] } } });
    await prisma.siteAudit.update({ where: { id: first.id }, data: { status: 'RUNNING', phase: 'crawling', completedAt: null, score: null } });
    await runSiteAudit(first.id, { speedTester: fakeSpeed });
    const after = (await c.get(`/api/websites/${web.id}/audits/${first.id}`).expect(200)).body as Overview;
    expect(check(after, 'broken_images')).toMatchObject({ status: 'FAILED', count: check(first.overview, 'broken_images').count });
    expect(check(after, 'broken_external_links').count).toBe(check(first.overview, 'broken_external_links').count);
    expect(await prisma.siteAuditPage.count({ where: { auditId: first.id, kind: 'external' } })).toBeGreaterThan(0);
  });

  it('enforces roles and tenant isolation', async () => {
    const owner = await clientWithProject('owner');
    const web = await websiteFor(owner);
    const started = (await owner.post(`/api/websites/${web.id}/audits`).expect(202)).body;
    await owner.post(`/api/websites/${web.id}/audits`).expect(409); // one active audit per website

    const stranger = await registeredClient('stranger');
    await stranger.get(`/api/websites/${web.id}/audits/${started.id}`).expect(404);
    await stranger.get(`/api/websites/${web.id}/audits/${started.id}/issues`).expect(404);
    await stranger.get(`/api/websites/${web.id}/audits/${started.id}/export?format=csv`).expect(404);
    await stranger.post(`/api/websites/${web.id}/audits`).expect(404);

    // A viewer in the same organization can read but not start.
    const viewer = await registeredClient('viewer');
    await prisma.membership.create({ data: { organizationId: owner.project.organizationId, userId: viewer.user.id, role: 'VIEWER' } });
    await viewer.get(`/api/websites/${web.id}/audits/${started.id}`).expect(200);
    await viewer.post(`/api/websites/${web.id}/audits/${started.id}/cancel`).expect(403);
    await viewer.put(`/api/websites/${web.id}/audit-settings`, { maxPages: 10 }).expect(403);

    await owner.post(`/api/websites/${web.id}/audits/${started.id}/cancel`).expect(200);
  });
});

function printSummary(o: Overview, grouped: { totalRows: number; totalGroups: number; groups: { label: string; count: number; items: { url: string }[] }[] }) {
  const sev = { CRITICAL: 'Critical', WARNING: 'Warning', RECOMMENDATION: 'Recommendation' } as Record<string, string>;
  const lines = [
    `SCORE ${o.audit.score} (${o.band.label}) · pages crawled ${o.audit.pagesCrawled} · critical ${o.counters.critical} · warnings ${o.counters.warnings} · recommendations ${o.counters.recommendations} · blocked ${o.counters.blocked} · redirects ${o.counters.redirects} · broken ${o.counters.broken}`,
    `PAGES DISCOVERED ${JSON.stringify(o.pagesDiscovered)}`,
    `TOP ${JSON.stringify(o.topIssues)}`,
    'ISSUES',
    ...o.checks.filter((c) => c.status === 'FAILED').map((c) => `| ${sev[c.severity]} | ${c.count} ${c.unit}${c.count === 1 ? '' : 's'} ${c.label} | ${c.type} |`),
    'PASSED',
    ...o.checks.filter((c) => c.status !== 'FAILED').map((c) => `| ${c.status} | ${c.type} |`),
    `GROUPED title_duplicate rows=${grouped.totalRows} groups=${grouped.totalGroups}`,
    ...grouped.groups.map((g) => `  "${g.label}" — ${g.count} pages: ${g.items.map((i) => new URL(i.url).pathname).join(', ')}`),
  ];
  console.log(lines.join('\n'));
}
