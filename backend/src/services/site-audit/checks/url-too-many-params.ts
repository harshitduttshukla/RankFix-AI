import { defineCheck } from './helpers.js';

const paramCount = (url: string) => {
  try {
    return [...new URL(url).searchParams.keys()].length;
  } catch {
    return 0;
  }
};

export default defineCheck(
  {
    type: 'url_too_many_params',
    category: 'URLs',
    severity: 'RECOMMENDATION',
    difficulty: 'MODERATE',
    impact: 'LOW',
    unit: 'url',
    label: 'with more than 2 query parameters',
    passedLabel: 'URLs use few query parameters',
    explanation: {
      what: 'These URLs carry more than two query parameters (?a=1&b=2&c=3).',
      why: 'Parameter combinations multiply into thousands of near-identical URLs that waste crawl budget.',
      fix: ['Use clean paths for pages that should rank (/shoes/red/ instead of ?cat=shoes&color=red).', 'Canonicalise or noindex filter combinations, and avoid linking to them.'],
    },
    columns: [{ key: 'params', label: 'Parameters', format: 'number' }],
  },
  (ctx) => ({
    affected: [...ctx.urls.values()]
      .filter((u) => u.kind === 'page' && paramCount(u.url) > ctx.t.urlMaxQueryParams)
      .map((u) => ({ url: u.url, details: { params: paramCount(u.url) } })),
  }),
);
