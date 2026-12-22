import { defineCheck, siteIssue } from './helpers.js';

export default defineCheck(
  {
    type: 'www_not_redirected',
    category: 'Site & security',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'site',
    label: 'www and non-www versions both load without redirecting to one',
    passedLabel: 'www and non-www resolve to one version',
    explanation: {
      what: 'Your site answers on both www.example.com and example.com without one redirecting to the other.',
      why: 'Search engines can see two copies of every page, which splits links and ranking signals.',
      fix: ['Choose one version (www or non-www) and 301-redirect the other to it, for every path.', 'Use the chosen version in canonicals, the sitemap and internal links.'],
    },
    columns: [
      { key: 'problem', label: 'Problem' },
      { key: 'status', label: 'HTTP status' },
    ],
  },
  (ctx) => {
    const p = ctx.site.altHostProbe;
    if (!p) return { affected: [], notApplicable: 'The www / non-www twin was not checked' };
    if (p.error) return { affected: [], note: `${new URL(p.url).host} does not respond (${p.error}), which is fine.` };
    const redirected = p.firstHopStatus !== null;
    if (redirected) {
      const temporary = p.firstHopStatus !== 301 && p.firstHopStatus !== 308;
      return temporary ? { affected: [siteIssue(p.url, { problem: `Redirects with a temporary ${p.firstHopStatus}`, status: p.firstHopStatus })] } : { affected: [] };
    }
    if (p.status !== null && p.status < 400) return { affected: [siteIssue(p.url, { problem: 'Loads without redirecting to the main host', status: p.status })] };
    return { affected: [] };
  },
);
