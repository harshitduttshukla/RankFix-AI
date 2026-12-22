import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'mixed_content',
    category: 'Site & security',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'HTTPS pages loading insecure http:// resources (mixed content)',
    passedLabel: 'No mixed content',
    explanation: {
      what: 'These HTTPS pages load scripts, styles, images or frames over insecure http://.',
      why: 'Browsers block or warn about mixed content, which can break the page and remove the padlock.',
      fix: ['Change each listed resource URL to https:// (or a protocol-relative/relative URL).', 'If the resource host does not support HTTPS, host the file yourself.'],
    },
    columns: [
      { key: 'count', label: 'Insecure resources', format: 'number' },
      { key: 'resources', label: 'Resources', format: 'list' },
    ],
  },
  (ctx) => perPage(ctx, (p) => (p.html.mixedContent.length ? { count: p.html.mixedContent.length, resources: p.html.mixedContent.slice(0, 20) } : null)),
);
