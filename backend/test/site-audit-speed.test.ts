import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SpeedTester } from '../src/services/site-audit/speed.js';
import { FixtureSite, testPolicy } from './fixture-server.js';

let site: FixtureSite;
const tester = new SpeedTester({ userAgent: 'RankFixBot/1.0', timeoutMs: 20_000, policy: testPolicy() });

beforeAll(async () => {
  site = await new FixtureSite().start();
  const big = Buffer.alloc(400 * 1024, 1);
  site.routes.set('/', `<!doctype html><html><head><title>Speed</title>${Array.from({ length: 4 }, (_, i) => `<script src="/s${i}.js"></script>`).join('')}</head><body><h1>Hello</h1><p>Some text for paint.</p><img src="/big.png" width="10" height="10" alt="big"></body></html>`);
  for (let i = 0; i < 4; i++) site.routes.set(`/s${i}.js`, { type: 'application/javascript', body: 'void 0;' });
  site.routes.set('/big.png', { type: 'image/png', body: big });
});
afterAll(async () => {
  await tester.close();
  await site.stop();
});

describe('lab speed test (real Playwright)', () => {
  it('measures desktop and mobile, with mobile throttled, and names the causes', { timeout: 90_000 }, async () => {
    const url = site.url('speed.test', '/');
    const desktop = await tester.measure(url, 'desktop', { compressed: false });
    const mobile = await tester.measure(url, 'mobile', { compressed: false });
    for (const r of [desktop, mobile]) {
      expect(r.error).toBeNull();
      expect(r.loadMs).toBeGreaterThan(0);
      expect(r.fcpMs).toBeGreaterThan(0);
      expect(r.requests).toBe(6);
      expect(r.pageBytes).toBeGreaterThan(400 * 1024);
      expect(r.causes).toEqual(expect.arrayContaining(['big_images', 'render_blocking_scripts', 'no_compression']));
    }
    expect(mobile.loadMs!).toBeGreaterThan(desktop.loadMs!);
  });
});
