import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'too_many_links',
    category: 'Mobile, social & technical',
    severity: 'RECOMMENDATION',
    difficulty: 'MODERATE',
    impact: 'LOW',
    unit: 'page',
    label: 'with more than 300 links on the page',
    passedLabel: 'Pages have a reasonable number of links',
    explanation: {
      what: 'These pages contain more than 300 links.',
      why: 'Very link-heavy pages split authority thinly and are hard to use. Usually it is a mega-menu or a long tag cloud.',
      fix: ['Trim navigation and footer links to what users need; paginate long lists.'],
    },
    columns: [{ key: 'links', label: 'Links', format: 'number' }],
  },
  (ctx) => perPage(ctx, (p) => (p.html.linkCount > ctx.t.maxOnPageLinks ? { links: p.html.linkCount } : null)),
);
