import { defineCheck, perPage } from './helpers.js';
import { normalizeAuditUrl } from '../audit-url.js';

const CODE = /^(x-default|[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?)$/i;

export default defineCheck(
  {
    type: 'hreflang_invalid',
    category: 'Mobile, social & technical',
    severity: 'WARNING',
    difficulty: 'MODERATE',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'with invalid hreflang annotations',
    passedLabel: 'hreflang annotations are valid',
    explanation: {
      what: 'The hreflang tags of these pages use invalid language codes, have no URL, repeat a language, or do not include the page itself.',
      why: 'Google ignores broken hreflang, so visitors may get the wrong language version.',
      fix: ['Use ISO codes like en, en-GB, pt-BR or x-default.', 'Give every language version a full URL.', 'Include a self-referencing hreflang on each page, and link back from every alternate.'],
    },
    columns: [{ key: 'problems', label: 'Problems', format: 'list' }],
  },
  (ctx) => {
    if (!ctx.pages.some((p) => p.html.hreflang.length)) return { affected: [], notApplicable: 'No page uses hreflang' };
    return perPage(ctx, (p) => {
      const tags = p.html.hreflang;
      if (!tags.length) return null;
      const problems: string[] = [];
      for (const t of tags) {
        if (!CODE.test(t.lang)) problems.push(`Invalid code "${t.lang}"`);
        if (!t.href) problems.push(`No URL for "${t.lang}"`);
      }
      const langs = tags.map((t) => t.lang.toLowerCase());
      const dupes = [...new Set(langs.filter((l, i) => langs.indexOf(l) !== i))];
      if (dupes.length) problems.push(`Repeated: ${dupes.join(', ')}`);
      if (!tags.some((t) => t.href && normalizeAuditUrl(t.href) === p.url)) problems.push('No self-referencing hreflang');
      return problems.length ? { problems } : null;
    });
  },
);
