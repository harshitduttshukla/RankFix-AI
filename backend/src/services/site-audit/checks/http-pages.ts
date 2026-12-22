import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'http_pages',
    category: 'Site & security',
    severity: 'CRITICAL',
    difficulty: 'MODERATE',
    impact: 'HIGH',
    unit: 'page',
    label: 'served over insecure HTTP instead of HTTPS',
    passedLabel: 'All pages are served over HTTPS',
    explanation: {
      what: 'These pages load over plain http://, without encryption.',
      why: 'Browsers mark HTTP pages "Not secure", and HTTPS is a Google ranking signal.',
      fix: ['Install a TLS certificate (free from Let\'s Encrypt or your host/CDN).', 'Redirect every http:// URL to its https:// version with a 301.', 'Update internal links, canonicals and the sitemap to https://.'],
    },
    columns: [{ key: 'protocol', label: 'Protocol' }],
  },
  (ctx) => perPage(ctx, (p) => (p.url.startsWith('http:') ? { protocol: 'HTTP' } : null)),
);
