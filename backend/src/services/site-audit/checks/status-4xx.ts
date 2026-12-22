import { defineCheck, linkedFrom } from './helpers.js';

export default defineCheck(
  {
    type: 'pages_4xx',
    category: 'Crawlability',
    severity: 'CRITICAL',
    difficulty: 'MODERATE',
    impact: 'HIGH',
    unit: 'page',
    label: 'returning a 4XX error (page not found or forbidden)',
    passedLabel: 'No pages return 4XX errors',
    explanation: {
      what: 'These URLs on your site answer with a 4XX status (usually 404 Not Found or 410 Gone), so visitors and Google get an error instead of a page. Files you link to with a normal link (e.g. a full-size image or PDF) count too.',
      why: 'Links to dead pages waste crawl budget, lose the link value pointing at them and frustrate visitors.',
      fix: [
        'If the page moved, add a 301 redirect from the old URL to the new one.',
        'If it is gone for good, update or remove every internal link listed under "Linked from".',
        'If it should exist, restore the page.',
      ],
    },
    columns: [
      { key: 'status', label: 'Status', format: 'number' },
      { key: 'linkedFromCount', label: 'Linking pages', format: 'number' },
      { key: 'linkedFrom', label: 'Linked from', format: 'list' },
    ],
  },
  (ctx) => {
    // Internal files reached through <a href> (not <img>) are pages to a visitor, so a 4XX there counts as well.
    const anchored = new Set(ctx.links.filter((l) => l.kind === 'a' && l.isInternal).map((l) => l.targetUrl));
    return {
      affected: [...ctx.urls.values()]
        .filter((u) => (u.kind === 'page' || (u.kind === 'resource' && anchored.has(u.url))) && u.redirectChain.length === 0 && u.statusCode !== null && u.statusCode >= 400 && u.statusCode < 500)
        .map((u) => ({ url: u.url, details: { status: u.statusCode, ...linkedFrom(ctx, u.url) } })),
    };
  },
);
