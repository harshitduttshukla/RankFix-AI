import { defineCheck, siteIssue } from './helpers.js';

export default defineCheck(
  {
    type: 'favicon_missing',
    category: 'Mobile, social & technical',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'site',
    label: 'no working favicon',
    passedLabel: 'Favicon found',
    explanation: {
      what: 'Your site has no favicon (the small icon in browser tabs and next to your result in Google mobile search), or it fails to load.',
      why: 'Google shows the favicon beside your listing; a missing one looks unprofessional and is less recognisable.',
      fix: ['Add a square icon (at least 48×48 px) and reference it with <link rel="icon" href="/favicon.ico"> on every page.'],
    },
    columns: [
      { key: 'problem', label: 'Problem' },
      { key: 'status', label: 'Status' },
    ],
  },
  (ctx) => {
    const f = ctx.site.favicon;
    if (!f) return { affected: [], notApplicable: 'Favicon not checked' };
    const ok = f.status !== null && f.status >= 200 && f.status < 300;
    if (ok) return { affected: [] };
    return {
      affected: [siteIssue(f.url, { problem: f.declared ? 'Declared favicon does not load' : 'No <link rel="icon"> and /favicon.ico not found', status: f.status ?? f.error ?? '—' })],
    };
  },
);
