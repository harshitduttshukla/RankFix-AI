import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/config/database.js';
import { closeRedis, redis } from '../src/config/redis.js';
import { closeAIAnalysisQueue } from '../src/queues/ai-analysis.queue.js';
import { closeApplyVerifyQueue } from '../src/queues/apply-verify.queue.js';
import { closeCrawlQueue } from '../src/queues/crawl.queue.js';
import { closeMeasurementQueue, measurementQueue } from '../src/queues/measurement.queue.js';
import { gscRepository } from '../src/repositories/gsc.repository.js';
import { setAIProvider } from '../src/services/ai/ai.provider.js';
import { runAIAnalysis } from '../src/services/ai/opportunity-analysis.service.js';
import { runApplyVerification } from '../src/services/apply/apply.service.js';
import { runCrawl } from '../src/services/crawler/crawl-runner.js';
import { DEFAULT_POLICY, setNetworkPolicy } from '../src/services/crawler/safe-fetch.js';
import { googleGscApiClient, setGscApiClient } from '../src/services/gsc/gsc-api.client.js';
import { measurementContext, measurementReport, runMeasurement } from '../src/services/measurement/measurement.service.js';
import { encryptSecret } from '../src/utils/crypto.js';
import { FakeAI } from './ai-fixtures.js';
import { FakeGsc } from './fake-gsc.js';
import { FixtureSite, testPolicy } from './fixture-server.js';
import { clientWithProject, resetDb, enableAi } from './helpers.js';

/*
 * Phase 8 against the real test database: a change is applied and verified through the real Phase 7a flow, then
 * measured from stored Search Console rows. Dates are fixed (baseline Sep 13 – Oct 10, verified Oct 15, settle 7 days
 * → post window Oct 22 – Nov 18) so the windows don't depend on when the tests run.
 */

let site: FixtureSite;
let gsc: FakeGsc;
const PATH = '/blog/react-guide';
const NEW_TITLE = 'React Guide: Hooks and State';
const filler = 'This guide explains how components render, how props flow down the tree, and how state changes trigger updates across a typical application built with React today.';
const html = (title = 'React Guide') => `<html><head><title>${title}</title><meta name="description" content="Learn React."></head>
<body><main><h1>React Guide</h1><p>${filler} ${filler}</p><h2>React hooks tutorial</h2><p>Hooks let you use state in function components.</p>
<h2>State management</h2><p>Context and reducers share state between components without prop drilling.</p></main></body></html>`;

const API = (projectId: string) => `/api/projects/${projectId}/optimization`;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const LATER = new Date('2027-01-10T12:00:00Z'); // every window is final by then

async function seed(name = 'alice', opts: { gsc?: boolean } = {}) {
  const c = await clientWithProject(name);
  await enableAi(c.project.organizationId);
  const scope = { organizationId: c.project.organizationId, projectId: c.project.id };
  const website = await prisma.website.create({ data: { ...scope, baseUrl: site.url('blog.test').replace(/\/$/, ''), hostname: 'blog.test', blogPathPrefix: '/blog/' } });
  site.routes.set(PATH, html());
  expect(await runCrawl((await c.post(`/api/websites/${website.id}/crawl`).expect(202)).body.id)).toBe('COMPLETED');
  const page = await prisma.contentPage.findFirstOrThrow({ where: { websiteId: website.id } });
  let property: { id: string } | null = null;
  if (opts.gsc !== false) {
    const connection = await prisma.gSCConnection.create({ data: { ...scope, connectedById: c.user.id, googleEmail: 'a@example.com', refreshTokenEnc: encryptSecret('refresh-token-from-google'), scope: 'x' } });
    property = await prisma.gSCProperty.create({ data: { ...scope, connectionId: connection.id, websiteId: website.id, siteUrl: 'sc-domain:blog.test', permissionLevel: 'siteOwner', lastSyncedDate: day('2026-10-10') } });
  }
  const opp = await prisma.optimizationOpportunity.create({
    data: {
      ...scope,
      websiteId: website.id,
      pageId: page.id,
      pageUrl: page.url,
      pageTitle: 'React Guide',
      type: 'LOW_CTR',
      score: 72,
      scoreBreakdown: [],
      dateRangeStart: day('2026-09-01'),
      dateRangeEnd: day('2026-09-28'),
      clicks: 300,
      impressions: 30000,
      ctr: 0.01,
      position: 7.2,
      metrics: { current: { start: '2026-09-01', end: '2026-09-28', clicks: 300, impressions: 30000, ctr: 0.01, position: 7.2 } },
      evidence: [{ type: 'LOW_CTR', primary: true, metric: 'ctr', value: 1, threshold: 2.3, comparison: '<', text: 'CTR was 1.0%' }],
      topQueries: [
        { query: 'react guide', clicks: 120, impressions: 12000, ctr: 0.01, position: 6.5 },
        { query: 'react hooks tutorial', clicks: 80, impressions: 8000, ctr: 0.01, position: 7.4 },
        { query: 'react performance', clicks: 10, impressions: 3000, ctr: 0.0033, position: 9.1 },
      ],
    },
  });
  return { ...c, scope, website, page, opp, property };
}
type Ctx = Awaited<ReturnType<typeof seed>>;

const row = (ctx: Ctx, propertyId: string, date: string, clicks: number, impressions: number, position: number, page?: string, query = '') => ({
  ...ctx.scope,
  propertyId,
  date: day(date),
  page: page ?? ctx.page.url,
  query,
  clicks,
  impressions,
  ctr: clicks / impressions,
  position,
});

/** Baseline-window rows (Sep 13 – Oct 10) plus older data so the baseline window is fully covered. */
async function baselineRows(ctx: Ctx, propertyId = ctx.property!.id) {
  await prisma.gSCSearchAnalytics.createMany({
    data: [row(ctx, propertyId, '2026-08-01', 500, 5000, 2), row(ctx, propertyId, '2026-10-01', 10, 1000, 5), row(ctx, propertyId, '2026-10-10', 30, 1000, 7)],
  });
}

/** Analyze → approve a title change → apply on the fixture site → verified; verification pinned to Oct 15. */
async function appliedTitle(ctx: Ctx) {
  const run0 = (await ctx.post(`${API(ctx.project.id)}/opportunities/${ctx.opp.id}/analyze`).expect(202)).body;
  await runAIAnalysis(run0.id);
  const review = (await ctx.get(`${API(ctx.project.id)}/opportunities/${ctx.opp.id}/review`).expect(200)).body;
  const recId = review.recommendations[0].id;
  const r = (await ctx.post(`${API(ctx.project.id)}/opportunities/${ctx.opp.id}/recommendations/${recId}/approve`, { proposedValue: NEW_TITLE }).expect(200)).body;
  const proposalId = r.recommendations[0].proposals[0].id as string;
  await ctx.post(`${API(ctx.project.id)}/opportunities/${ctx.opp.id}/proposals/${proposalId}/approve`, {}).expect(200);
  site.routes.set(PATH, html(NEW_TITLE));
  await ctx.post(`${API(ctx.project.id)}/opportunities/${ctx.opp.id}/proposals/${proposalId}/mark-applied`).expect(202);
  const run = await prisma.optimizationRun.findUniqueOrThrow({ where: { proposalId } });
  expect(await runApplyVerification(run.id, 1)).toMatchObject({ status: 'APPLIED' });
  await prisma.optimizationRun.update({ where: { id: run.id }, data: { verifiedAt: new Date('2026-10-15T14:00:00Z') } });
  return run.id;
}

const syncedThrough = (ctx: Ctx, date: string) => prisma.gSCProperty.update({ where: { id: ctx.property!.id }, data: { lastSyncedDate: day(date) } });
const report = async (ctx: Ctx) => (await ctx.get(`${API(ctx.project.id)}/opportunities/${ctx.opp.id}/review`).expect(200)).body.recommendations[0].proposals[0].apply.run.measurement;
const oppStatus = async (ctx: Ctx) => (await prisma.optimizationOpportunity.findUniqueOrThrow({ where: { id: ctx.opp.id } })).status;

beforeAll(async () => {
  site = await new FixtureSite().start();
});
beforeEach(async () => {
  await resetDb();
  await redis().flushdb();
  setNetworkPolicy(testPolicy());
  site.routes.clear();
  site.routes.set('/robots.txt', { type: 'text/plain', body: `User-agent: *\nAllow: /\nSitemap: ${site.url('blog.test', '/sitemap.xml')}` });
  site.routes.set('/sitemap.xml', { type: 'application/xml', body: `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${site.url('blog.test', PATH)}</loc></url></urlset>` });
  setAIProvider(new FakeAI());
  gsc = new FakeGsc();
  setGscApiClient(gsc);
});
afterEach(() => {
  setAIProvider(null);
  setGscApiClient(googleGscApiClient);
});
afterAll(async () => {
  setNetworkPolicy(DEFAULT_POLICY);
  await site.stop();
  await closeMeasurementQueue();
  await closeApplyVerifyQueue();
  await closeAIAnalysisQueue();
  await closeCrawlQueue();
  await closeRedis();
  await prisma.$disconnect();
});

describe('post-change measurement', () => {
  it('measures the post window from this page and property only, once, and completes the opportunity', async () => {
    const ctx = await seed();
    await baselineRows(ctx);
    const runId = await appliedTitle(ctx);
    const other = await prisma.gSCProperty.create({ data: { ...ctx.scope, connectionId: (await prisma.gSCConnection.findFirstOrThrow()).id, websiteId: null, detachedAt: new Date(), siteUrl: 'https://old.blog.test/', permissionLevel: 'siteOwner' } });
    await prisma.gSCSearchAnalytics.createMany({
      data: [
        row(ctx, ctx.property!.id, '2026-10-15', 999, 9999, 1), // excluded: rollout / recrawl period
        row(ctx, ctx.property!.id, '2026-10-25', 50, 1500, 5),
        row(ctx, ctx.property!.id, '2026-11-18', 10, 500, 4), // last day of the post window
        row(ctx, ctx.property!.id, '2026-11-19', 777, 7777, 1), // after the window
        row(ctx, ctx.property!.id, '2026-11-01', 5, 100, 3, ctx.page.url, 'react guide'), // a query row, not a page total
        row(ctx, ctx.property!.id, '2026-11-01', 400, 4000, 1, `${ctx.page.url}-other`), // another page
        row(ctx, other.id, '2026-11-01', 300, 3000, 1), // same URL, another property
      ],
    });

    // Not final yet → nothing recorded.
    await syncedThrough(ctx, '2026-11-18');
    expect(await runMeasurement(ctx.scope, new Date('2026-11-20T12:00:00Z'))).toMatchObject({ recorded: 0, pending: 1 });
    expect(await report(ctx)).toMatchObject({ status: 'PENDING', reason: 'AWAITING_FINAL_DATA', plannedPost: { start: '2026-10-22', end: '2026-11-18' }, excluded: { start: '2026-10-11', end: '2026-10-21' } });

    // Final and synced → recorded exactly once, even with concurrent passes.
    await Promise.all([1, 2, 3].map(() => runMeasurement(ctx.scope, LATER)));
    await runMeasurement(ctx.scope, LATER);
    const post = await prisma.optimizationMeasurement.findMany({ where: { runId, kind: 'POST' } });
    expect(post).toHaveLength(1);
    expect(post[0]).toMatchObject({ propertyId: ctx.property!.id, pageUrl: ctx.page.url, clicks: 60, impressions: 2000, ctr: 0.03, position: 4.75, daysWithData: 2, dataComplete: true });
    expect(post[0]!.windowStart).toEqual(day('2026-10-22'));
    expect(post[0]!.windowEnd).toEqual(day('2026-11-18'));
    expect(await prisma.auditLog.count({ where: { action: 'measurement.recorded' } })).toBe(1);
    expect(await oppStatus(ctx)).toBe('COMPLETED');
    expect(await prisma.auditLog.count({ where: { action: 'opportunity.completed' } })).toBe(1);

    const r = await report(ctx);
    expect(r).toMatchObject({
      status: 'MEASURED',
      baseline: { window: { start: '2026-09-13', end: '2026-10-10' }, clicks: 40, impressions: 2000, position: 6, dataComplete: true },
      post: { window: { start: '2026-10-22', end: '2026-11-18' }, clicks: 60, impressions: 2000, position: 4.75, dataComplete: true },
      excluded: { start: '2026-10-11', end: '2026-10-21' },
      comparable: true,
      warnings: [],
      difference: { clicks: 20, impressions: 0, ctr: 0.01, position: -1.25 },
    });
    expect(r.caveat).toMatch(/do not show that the change caused/);

    const list = (await ctx.get(`${API(ctx.project.id)}/measurements`).expect(200)).body;
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ runId, change: { changeType: 'TITLE', proposedValue: NEW_TITLE }, report: { status: 'MEASURED' } });
  });

  it('records zero impressions as zero with no CTR/position, and flags it', async () => {
    const ctx = await seed();
    await baselineRows(ctx);
    await appliedTitle(ctx);
    await syncedThrough(ctx, '2026-12-31');
    await runMeasurement(ctx.scope, LATER);
    expect(await prisma.optimizationMeasurement.findFirstOrThrow({ where: { kind: 'POST' } })).toMatchObject({ clicks: 0, impressions: 0, position: null, daysWithData: 0, dataComplete: true });
    expect(await report(ctx)).toMatchObject({
      status: 'MEASURED',
      post: { impressions: 0, ctr: null, position: null },
      warnings: ['NO_IMPRESSIONS', 'LOW_VOLUME'],
      difference: { clicks: -40, impressions: -2000, ctr: null, position: null },
    });
  });

  it('withholds the comparison when the baseline window was not fully covered', async () => {
    const ctx = await seed();
    await prisma.gSCSearchAnalytics.createMany({ data: [row(ctx, ctx.property!.id, '2026-10-01', 10, 1000, 5)] }); // data starts inside the window
    await appliedTitle(ctx);
    await syncedThrough(ctx, '2026-12-31');
    await runMeasurement(ctx.scope, LATER);
    expect(await report(ctx)).toMatchObject({ status: 'MEASURED', baseline: { dataComplete: false }, comparable: false, difference: null, warnings: expect.arrayContaining(['BASELINE_INCOMPLETE']) });
  });

  it('waits while the sync is behind, and says so when Search Console is disconnected', async () => {
    const ctx = await seed();
    await baselineRows(ctx);
    const runId = await appliedTitle(ctx);
    await syncedThrough(ctx, '2026-11-17');
    expect(await runMeasurement(ctx.scope, LATER)).toMatchObject({ recorded: 0, pending: 1 });
    // Evaluated "later" (the API evaluates at the real current time, when the window isn't final yet).
    const reportAt = async (now: Date) => {
      const run = await prisma.optimizationRun.findUniqueOrThrow({ where: { id: runId }, include: { measurements: true } });
      return measurementReport(run, await measurementContext(ctx.scope, ctx.website.id), now);
    };
    expect(await reportAt(LATER)).toMatchObject({ status: 'PENDING', reason: 'SYNC_BEHIND', plannedPost: { start: '2026-10-22', end: '2026-11-18' } });
    await ctx.delete(`/api/projects/${ctx.project.id}/gsc`).expect(204);
    expect(await reportAt(LATER)).toMatchObject({ status: 'PENDING', reason: 'GSC_DISCONNECTED' });
    expect(await runMeasurement(ctx.scope, LATER)).toMatchObject({ recorded: 0, pending: 1 });
    expect(await oppStatus(ctx)).toBe('APPLIED');
  });

  it('is not measurable without a baseline; the opportunity still completes', async () => {
    const ctx = await seed('alice', { gsc: false });
    await appliedTitle(ctx);
    expect(await runMeasurement(ctx.scope, LATER)).toMatchObject({ recorded: 0, notMeasurable: 1 });
    expect(await report(ctx)).toMatchObject({ status: 'NOT_MEASURABLE', reason: 'NO_BASELINE', difference: null });
    expect(await oppStatus(ctx)).toBe('COMPLETED');
  });

  it('enforces tenant isolation and roles on the measurement API', async () => {
    const ctx = await seed();
    const other = await clientWithProject('mallory');
    await other.get(`${API(ctx.project.id)}/measurements`).expect(404);
    await other.post(`${API(ctx.project.id)}/measurements/refresh`).expect(404);
    const viewer = await clientWithProject('vic');
    await prisma.membership.create({ data: { userId: viewer.user.id, organizationId: ctx.project.organizationId, role: 'VIEWER' } });
    await viewer.get(`${API(ctx.project.id)}/measurements`).expect(200);
    await viewer.post(`${API(ctx.project.id)}/measurements/refresh`).expect(403);
    expect((await ctx.post(`${API(ctx.project.id)}/measurements/refresh`).expect(202)).body).toEqual({ queued: true });
    expect(await measurementQueue().count()).toBe(1);
    expect((await other.get(`${API(other.project.id)}/measurements`).expect(200)).body.items).toEqual([]);
  });
});

describe('GSC-01: property remapping keeps history separate', () => {
  it('detaches the old property (data kept, never mixed) and makes old runs not measurable', async () => {
    const ctx = await seed();
    await baselineRows(ctx);
    await appliedTitle(ctx);
    const before = await prisma.gSCSearchAnalytics.count();
    const tenant = { ...ctx.scope, userId: ctx.user.id, role: 'OWNER' as const };
    const connectionId = (await prisma.gSCConnection.findFirstOrThrow()).id;
    const remapped = await prisma.$transaction((tx) => gscRepository.upsertProperty(tenant, { connectionId, websiteId: ctx.website.id, siteUrl: 'https://blog.test/', permissionLevel: 'siteOwner' }, tx));
    expect(remapped.detachedPropertyId).toBe(ctx.property!.id);
    expect(remapped.id).not.toBe(ctx.property!.id);
    expect(await prisma.gSCProperty.findUniqueOrThrow({ where: { id: ctx.property!.id } })).toMatchObject({ websiteId: null, siteUrl: 'sc-domain:blog.test' });
    expect(await prisma.gSCSearchAnalytics.count()).toBe(before); // nothing deleted
    expect(await prisma.optimizationMeasurement.count({ where: { kind: 'BASELINE' } })).toBe(1);

    // New property data for the same URL is never combined with the old property's baseline.
    await prisma.gSCSearchAnalytics.create({ data: row(ctx, remapped.id, '2026-11-01', 300, 3000, 1) });
    await prisma.gSCProperty.update({ where: { id: remapped.id }, data: { lastSyncedDate: day('2026-12-31') } });
    expect(await runMeasurement(ctx.scope, LATER)).toMatchObject({ recorded: 0, notMeasurable: 1 });
    expect(await report(ctx)).toMatchObject({ status: 'NOT_MEASURABLE', reason: 'PROPERTY_CHANGED' });

    // Live views list only the attached property; site-level performance excludes detached history.
    const status = (await ctx.get(`/api/projects/${ctx.project.id}/gsc`).expect(200)).body;
    expect(status.properties.map((p: { id: string }) => p.id)).toEqual([remapped.id]);
    const perf = (await ctx.get(`/api/projects/${ctx.project.id}/gsc/performance?start=2026-08-01&end=2026-12-31`).expect(200)).body;
    expect(perf.totals).toMatchObject({ clicks: 300, impressions: 3000 });
  });

  it('remapping to the same property keeps its synced data and id', async () => {
    const ctx = await seed();
    const tenant = { ...ctx.scope, userId: ctx.user.id, role: 'OWNER' as const };
    const connectionId = (await prisma.gSCConnection.findFirstOrThrow()).id;
    const same = await prisma.$transaction((tx) => gscRepository.upsertProperty(tenant, { connectionId, websiteId: ctx.website.id, siteUrl: 'sc-domain:blog.test', permissionLevel: 'siteFullUser' }, tx));
    expect(same).toMatchObject({ id: ctx.property!.id, detachedPropertyId: null, permissionLevel: 'siteFullUser' });
    expect((await prisma.gSCProperty.findUniqueOrThrow({ where: { id: ctx.property!.id } })).lastSyncedDate).toEqual(day('2026-10-10'));
  });
});

describe('GSC-02: disconnect keeps history unless deletion is explicit', () => {
  it('a plain disconnect revokes and erases the token but keeps properties, analytics and measurements', async () => {
    const ctx = await seed();
    await baselineRows(ctx);
    await appliedTitle(ctx);
    await ctx.delete(`/api/projects/${ctx.project.id}/gsc`).expect(204);
    expect(gsc.revoked).toEqual(['refresh-token-from-google']);
    expect(await prisma.gSCConnection.findFirstOrThrow()).toMatchObject({ refreshTokenEnc: '' });
    expect(await prisma.gSCProperty.count()).toBe(1);
    expect(await prisma.gSCSearchAnalytics.count()).toBe(3);
    expect((await ctx.get(`/api/projects/${ctx.project.id}/gsc`).expect(200)).body).toMatchObject({ connected: false, revoked: false, disconnected: true });
    await ctx.post(`/api/projects/${ctx.project.id}/gsc/sync`, {}).expect(409); // no syncing without a connection
    expect(await prisma.auditLog.findFirstOrThrow({ where: { action: 'gsc.disconnected' } })).toMatchObject({ metadata: { dataDeleted: false } });
  });

  it('deleteData=true removes Search Console data, but stored measurements survive', async () => {
    const ctx = await seed();
    await baselineRows(ctx);
    await appliedTitle(ctx);
    await ctx.delete(`/api/projects/${ctx.project.id}/gsc?deleteData=true`).expect(204);
    expect(await prisma.gSCConnection.count()).toBe(0);
    expect(await prisma.gSCSearchAnalytics.count()).toBe(0);
    expect(await prisma.optimizationMeasurement.count({ where: { kind: 'BASELINE' } })).toBe(1);
    expect(await report(ctx)).toMatchObject({ status: 'NOT_MEASURABLE', reason: 'PROPERTY_CHANGED', baseline: { clicks: 40 } });
  });
});
