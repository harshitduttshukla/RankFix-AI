import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'open_graph_missing',
    category: 'Mobile, social & technical',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'page',
    label: 'missing Open Graph tags (og:title, og:description, og:image)',
    passedLabel: 'Open Graph tags are present',
    explanation: {
      what: 'These pages lack one or more Open Graph tags that control how links look when shared on Facebook, LinkedIn, Slack, WhatsApp and others.',
      why: 'Without them, shared links show a random image or none, and get fewer clicks.',
      fix: ['Add og:title, og:description and og:image (1200×630 px) meta tags to the <head>. SEO plugins can generate them.'],
    },
    columns: [{ key: 'missing', label: 'Missing tags', format: 'list' }],
  },
  (ctx) => perPage(ctx, (p) => { const missing = ['title', 'description', 'image'].filter((k) => !p.html.og[k]).map((k) => `og:${k}`); return missing.length ? { missing } : null; }),
);
