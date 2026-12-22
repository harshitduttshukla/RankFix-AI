import { defineCheck } from './helpers.js';

const TEMPORARY = new Set([302, 303, 307]);

export default defineCheck(
  {
    type: 'temporary_redirects',
    category: 'Crawlability',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'url',
    label: 'using a temporary redirect (302/307) that should be a 301',
    passedLabel: 'No temporary (302/307) redirects',
    explanation: {
      what: 'These URLs redirect with a temporary status (302, 303 or 307). That tells search engines the move is not permanent.',
      why: 'With a temporary redirect Google may keep the old URL indexed and not pass ranking signals to the new one.',
      fix: ['If the move is permanent, change the redirect to 301 (or 308) in your server, CMS or CDN rules.', 'Keep 302 only for genuinely temporary situations (A/B tests, maintenance).'],
    },
    columns: [
      { key: 'status', label: 'Status', format: 'number' },
      { key: 'target', label: 'Redirects to', format: 'url' },
    ],
  },
  (ctx) => ({
    affected: [...ctx.urls.values()]
      .filter((u) => u.kind === 'page' && u.redirectChain.some((h) => TEMPORARY.has(h.status)))
      .map((u) => ({ url: u.url, details: { status: u.redirectChain.find((h) => TEMPORARY.has(h.status))!.status, target: u.finalUrl } })),
  }),
);
