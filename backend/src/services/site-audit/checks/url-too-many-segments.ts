import { defineCheck } from './helpers.js';

const segments = (url: string) => {
  try {
    return new URL(url).pathname.split('/').filter(Boolean).length;
  } catch {
    return 0;
  }
};

export default defineCheck(
  {
    type: 'url_too_many_segments',
    category: 'URLs',
    severity: 'RECOMMENDATION',
    difficulty: 'HARD',
    impact: 'LOW',
    unit: 'url',
    label: 'with more than 5 folders in the path',
    passedLabel: 'URL paths are shallow',
    explanation: {
      what: 'These URLs are nested more than 5 folders deep (/a/b/c/d/e/f).',
      why: 'Deep paths are hard to read and often reflect a structure where pages are buried.',
      fix: ['Flatten the URL structure for new pages; for existing ones only change URLs with a 301 plan.'],
    },
    columns: [{ key: 'segments', label: 'Folders', format: 'number' }],
  },
  (ctx) => ({
    affected: [...ctx.urls.values()]
      .filter((u) => u.kind === 'page' && segments(u.url) > ctx.t.urlMaxPathSegments)
      .map((u) => ({ url: u.url, details: { segments: segments(u.url) } })),
  }),
);
