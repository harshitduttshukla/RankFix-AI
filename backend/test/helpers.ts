import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/database.js';
import { env } from '../src/config/env.js';

export const app = createApp();

/** The plan catalogue INSERTs from the billing migration, so tests start from exactly what production is seeded with. */
const CATALOGUE_SEED = (() => {
  const dir = fileURLToPath(new URL('../prisma/migrations/', import.meta.url));
  const migration = readdirSync(dir).find((d) => d.endsWith('_billing'))!;
  const sql = readFileSync(`${dir}${migration}/migration.sql`, 'utf8');
  return sql
    .slice(sql.indexOf('-- ───────────── Initial catalogue'))
    .split(/;\s*\n/)
    .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);
})();

export async function seedCatalogue() {
  await prisma.$executeRawUnsafe('TRUNCATE "PlanFeature", "PlanPriceProviderRef", "PlanPrice", "Feature", "Plan" RESTART IDENTITY CASCADE');
  for (const stmt of CATALOGUE_SEED) await prisma.$executeRawUnsafe(stmt);
}

export async function resetDb() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) {
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"public"."${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
  }
  await seedCatalogue();
  env.AI_FEATURES_ENABLED = false;
}

/**
 * For tests of the AI pipeline itself: switches customer AI on, grants it on Pro, and puts the organization on a
 * complimentary Pro plan. Free organizations never get AI (see billing tests).
 */
export async function enableAi(organizationId: string) {
  env.AI_FEATURES_ENABLED = true;
  await prisma.feature.update({ where: { key: 'ai_requests' }, data: { isEnabled: true, isProductionReady: true } });
  await prisma.planFeature.update({ where: { planId_featureKey: { planId: 'pro', featureKey: 'ai_requests' } }, data: { enabled: true, limit: 100_000 } });
  await prisma.subscription.create({
    data: { organizationId, planId: 'pro', status: 'ACTIVE', renewalMode: 'MANUAL', source: 'PROMO', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000), note: 'test' },
  });
}

/** Puts an organization on a paid plan without payment (complimentary grant), for tests that need higher limits. */
export async function grantPlan(organizationId: string, planId: string) {
  await prisma.subscription.create({
    data: { organizationId, planId, status: 'ACTIVE', renewalMode: 'MANUAL', source: 'PROMO', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000), note: 'test' },
  });
}

/** A cookie-persisting client that performs the CSRF handshake like the browser app does. */
export async function client() {
  const agent = request.agent(app);
  const res = await agent.get('/api/auth/csrf').expect(200);
  const csrf: string = res.body.csrfToken;
  const send = (method: 'post' | 'put' | 'patch' | 'delete', url: string, body?: object) =>
    agent[method](url).set('x-csrf-token', csrf).send(body ?? {});
  return {
    agent,
    csrf,
    get: (url: string) => agent.get(url),
    post: (url: string, body?: object) => send('post', url, body),
    put: (url: string, body?: object) => send('put', url, body),
    patch: (url: string, body?: object) => send('patch', url, body),
    delete: (url: string) => send('delete', url),
  };
}

let seq = 0;
export async function registeredClient(name = 'user') {
  const c = await client();
  const email = `${name}${++seq}@example.com`;
  const res = await c.post('/api/auth/register', { email, password: 'correct horse battery', name }).expect(201);
  return { ...c, user: res.body.user as { id: string; email: string }, email };
}

export async function clientWithProject(name = 'user') {
  const c = await registeredClient(name);
  const project = (await c.post('/api/projects', { name: `${name} project` }).expect(201)).body;
  return { ...c, project: project as { id: string; organizationId: string } };
}

export async function stateFromAuthUrl(authUrl: string) {
  return new URL(authUrl).searchParams.get('state')!;
}
