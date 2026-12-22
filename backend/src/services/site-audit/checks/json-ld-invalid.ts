import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'json_ld_invalid',
    category: 'Mobile, social & technical',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'with invalid JSON-LD structured data',
    passedLabel: 'Structured data is valid JSON',
    explanation: {
      what: 'At least one <script type="application/ld+json"> block on these pages is not valid JSON.',
      why: 'Search engines ignore broken structured data, so the page loses rich-result eligibility.',
      fix: ['Validate the block with Google\'s Rich Results Test and fix the JSON syntax (trailing commas, unescaped quotes).'],
    },
    columns: [{ key: 'invalid', label: 'Invalid blocks', format: 'number' }, { key: 'valid', label: 'Valid blocks', format: 'number' }],
  },
  (ctx) => perPage(ctx, (p) => (p.html.jsonLdInvalid ? { invalid: p.html.jsonLdInvalid, valid: p.html.jsonLdValid } : null)),
);
