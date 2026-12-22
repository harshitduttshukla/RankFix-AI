import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'low_text_html_ratio',
    category: 'Headings & content',
    severity: 'RECOMMENDATION',
    difficulty: 'MODERATE',
    impact: 'LOW',
    unit: 'page',
    label: 'with a low text-to-HTML ratio (under 10%)',
    passedLabel: 'Text-to-HTML ratio is healthy',
    explanation: {
      what: 'Visible text makes up less than 10% of these pages\' HTML; the rest is markup, inline scripts and styles.',
      why: 'Heavy markup slows pages down and can signal little real content.',
      fix: ['Move inline CSS/JS into external files.', 'Remove unused markup and page-builder wrappers.', 'Add meaningful text where the page is thin.'],
    },
    columns: [{ key: 'ratio', label: 'Text ratio', format: 'percent' }],
  },
  (ctx) => perPage(ctx, (p) => (p.html.textHtmlRatio < ctx.t.minTextHtmlRatio ? { ratio: p.html.textHtmlRatio } : null)),
);
