import { defineCheck } from './helpers.js';

export default defineCheck(
  {
    type: 'large_html',
    category: 'Performance',
    severity: 'WARNING',
    difficulty: 'HARD',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'with an HTML document larger than 2 MB',
    passedLabel: 'HTML documents are a reasonable size',
    explanation: {
      what: 'The HTML of these pages (not counting images or scripts) is larger than 2 MB.',
      why: 'Huge documents load slowly, and Google stops reading HTML after the first 15 MB.',
      fix: ['Remove inlined images (base64), big inline JSON/state blobs and repeated markup.', 'Paginate very long lists.'],
    },
    columns: [{ key: 'htmlBytes', label: 'HTML size', format: 'bytes' }],
  },
  (ctx) => ({
    affected: [...ctx.urls.values()]
      .filter((u) => u.kind === 'page' && ((u.htmlBytes ?? 0) > ctx.t.largeHtmlBytes || u.errorCode === 'TOO_LARGE'))
      .map((u) => ({ url: u.url, details: { htmlBytes: u.htmlBytes, note: u.errorCode === 'TOO_LARGE' ? u.errorMessage : undefined } })),
  }),
);
