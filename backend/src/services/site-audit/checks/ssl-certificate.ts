import { defineCheck, siteIssue } from './helpers.js';

export default defineCheck(
  {
    type: 'ssl_certificate',
    category: 'Site & security',
    severity: 'CRITICAL',
    difficulty: 'MODERATE',
    impact: 'HIGH',
    unit: 'site',
    label: 'SSL certificate is invalid or expires within 30 days',
    passedLabel: 'SSL certificate is valid',
    explanation: {
      what: 'The TLS/SSL certificate of your site is invalid (expired, self-signed, wrong hostname) or about to expire.',
      why: 'An invalid certificate shows a full-page browser warning; almost every visitor leaves, and crawlers may stop.',
      fix: ['Renew or reissue the certificate with your host, CDN or Let\'s Encrypt.', 'Turn on automatic renewal so it never lapses.', 'Make sure the certificate covers both www and non-www.'],
    },
    columns: [
      { key: 'problem', label: 'Problem' },
      { key: 'expires', label: 'Expires' },
    ],
  },
  (ctx) => {
    const ssl = ctx.site.ssl;
    if (!ctx.site.isHttps || !ssl) return { affected: [], notApplicable: 'The site is not served over HTTPS' };
    if (!ssl.checked) return { affected: [], notApplicable: ssl.error ?? 'The certificate could not be checked' };
    const host = ctx.site.origin;
    if (ssl.valid === false) return { affected: [siteIssue(host, { problem: `Invalid certificate: ${ssl.error}`, expires: ssl.validTo ?? '—' })] };
    if (ssl.daysLeft !== null && ssl.daysLeft < ctx.t.sslExpiryWarnDays) {
      const problem = ssl.daysLeft < 0 ? 'Expired' : `Expires in ${ssl.daysLeft} day${ssl.daysLeft === 1 ? '' : 's'}`;
      return { affected: [siteIssue(host, { problem, expires: ssl.validTo })] };
    }
    return { affected: [], note: ssl.daysLeft !== null ? `Expires in ${ssl.daysLeft} days` : undefined };
  },
);
