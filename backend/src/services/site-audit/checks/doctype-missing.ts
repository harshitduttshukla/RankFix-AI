import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'doctype_missing',
    category: 'Mobile, social & technical',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'page',
    label: 'without a <!DOCTYPE html> declaration',
    passedLabel: 'Pages declare a doctype',
    explanation: {
      what: 'These pages do not start with <!DOCTYPE html>.',
      why: 'Without a doctype, browsers render in quirks mode, which can break layout and styling.',
      fix: ['Add <!DOCTYPE html> as the very first line of the HTML.'],
    },
    columns: [{ key: 'problem', label: 'Problem' }],
  },
  (ctx) => perPage(ctx, (p) => (p.html.hasDoctype ? null : { problem: 'No doctype' })),
);
