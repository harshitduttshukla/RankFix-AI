import { defineCheck, siteIssue } from './helpers.js';

export default defineCheck(
  {
    type: 'http_not_redirected',
    category: 'Site & security',
    severity: 'CRITICAL',
    difficulty: 'EASY',
    impact: 'HIGH',
    unit: 'site',
    label: 'HTTP version of the site does not 301 redirect to HTTPS',
    passedLabel: 'HTTP redirects to HTTPS with a 301',
    explanation: {
      what: 'Opening your site with http:// does not send visitors to the https:// version with a permanent redirect (or HTTPS is not available).',
      why: 'Two versions of every page split ranking signals, and visitors on http:// get an insecure connection.',
      fix: ['Enable HTTPS on your host or CDN.', 'Add a server-wide 301 redirect from http:// to https:// (most hosts and CDNs have an "Always use HTTPS" switch).'],
    },
    columns: [
      { key: 'problem', label: 'Problem' },
      { key: 'status', label: 'HTTP response' },
    ],
  },
  (ctx) => {
    const s = ctx.site;
    if (!s.isHttps) {
      const p = s.httpsProbe;
      const works = p && p.status !== null && p.status < 400;
      return {
        affected: [
          siteIssue(s.origin.replace(/^http:/, 'https:'), {
            problem: works ? 'HTTPS works, but the site is served on HTTP without redirecting' : 'HTTPS is not available',
            status: p?.status ?? p?.error ?? '—',
          }),
        ],
      };
    }
    const p = s.httpProbe;
    if (!p || p.error) return { affected: [], note: p?.error ? `http:// is not reachable (${p.error}), so there is nothing to redirect.` : undefined };
    if (p.firstHopStatus === 301 || p.firstHopStatus === 308) {
      return p.finalUrl?.startsWith('https:') ? { affected: [] } : { affected: [siteIssue(p.url, { problem: `Redirects to ${p.finalUrl}, not HTTPS`, status: p.firstHopStatus })] };
    }
    const problem = p.firstHopStatus ? `Temporary redirect (${p.firstHopStatus}) instead of 301` : 'http:// serves the page without redirecting';
    return { affected: [siteIssue(p.url, { problem, status: p.firstHopStatus ?? p.status })] };
  },
);
