import { defineCheck, siteIssue } from './helpers.js';
import type { AffectedItem } from '../types.js';

export default defineCheck(
  {
    type: 'sitemap_issues',
    category: 'Site & security',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'site',
    label: 'sitemap.xml problems (missing, invalid or not listed in robots.txt)',
    passedLabel: 'sitemap.xml exists, is valid and is listed in robots.txt',
    explanation: {
      what: 'We could not find a valid XML sitemap, or robots.txt does not tell crawlers where it is.',
      why: 'A sitemap helps search engines find every page you want indexed, especially new or weakly linked ones.',
      fix: [
        'Generate a sitemap (most CMSs and SEO plugins can) at /sitemap.xml.',
        'Make sure it is valid XML (<urlset> or <sitemapindex>) and lists only live, canonical, indexable URLs.',
        'Add "Sitemap: https://yourdomain/sitemap.xml" to robots.txt and submit it in Search Console.',
      ],
    },
    columns: [{ key: 'problem', label: 'Problem' }],
  },
  (ctx) => {
    const s = ctx.site.sitemap;
    const sitemapUrl = s.declaredInRobots[0] ?? new URL('/sitemap.xml', ctx.site.origin).toString();
    const affected: AffectedItem[] = [];
    // A 404 on a guessed default location is not "invalid"; only declared or readable-but-broken files are.
    const realErrors = s.errors.filter((e) => s.declaredInRobots.includes(e.url) || e.message !== 'HTTP 404');
    if (!s.filesRead.length) affected.push(siteIssue(sitemapUrl, { problem: 'sitemap.xml not found' }, 'missing'));
    for (const e of realErrors) affected.push(siteIssue(e.url, { problem: `Invalid or unreadable: ${e.message}` }, `invalid|${e.url}`));
    if (s.filesRead.length && !s.declaredInRobots.length) affected.push(siteIssue(s.filesRead[0]!, { problem: 'Not listed in robots.txt' }, 'not_in_robots'));
    if (s.filesRead.length && s.urlCount === 0) affected.push(siteIssue(s.filesRead[0]!, { problem: 'Sitemap lists no URLs' }, 'empty'));
    return { affected };
  },
);
