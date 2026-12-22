import { defineCheck, siteIssue } from './helpers.js';

export default defineCheck(
  {
    type: 'robots_txt_missing',
    category: 'Site & security',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'site',
    label: 'robots.txt is missing or unreachable',
    passedLabel: 'robots.txt exists',
    explanation: {
      what: 'Your site has no robots.txt file at /robots.txt, or it could not be loaded.',
      why: 'robots.txt tells crawlers what not to crawl and where your sitemap is. Without it you cannot steer crawlers or point them at the sitemap.',
      fix: ['Create a plain-text file at https://yourdomain/robots.txt.', 'At minimum add "User-agent: *", "Allow: /" and a "Sitemap: https://yourdomain/sitemap.xml" line.'],
    },
    columns: [
      { key: 'problem', label: 'Problem' },
      { key: 'status', label: 'HTTP status' },
    ],
  },
  (ctx) => {
    const r = ctx.site.robots;
    if (r.status === 'found') return { affected: [] };
    return {
      affected: [siteIssue(new URL('/robots.txt', ctx.site.origin).toString(), { problem: r.status === 'missing' ? 'Not found' : 'Unreachable', status: r.httpStatus ?? '—' })],
    };
  },
);
