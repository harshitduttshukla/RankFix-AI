import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'too_many_resources',
    category: 'Performance',
    severity: 'RECOMMENDATION',
    difficulty: 'HARD',
    impact: 'LOW',
    unit: 'page',
    label: 'loading more than 30 scripts and stylesheets',
    passedLabel: 'Pages load a reasonable number of scripts and styles',
    explanation: {
      what: 'These pages reference more than 30 external JavaScript and CSS files.',
      why: 'Every file is a request; many of them delay rendering, especially on mobile.',
      fix: ['Bundle and minify scripts/styles.', 'Remove unused plugins and third-party tags.', 'Load non-critical scripts with defer/async.'],
    },
    columns: [
      { key: 'scripts', label: 'Scripts', format: 'number' },
      { key: 'stylesheets', label: 'Stylesheets', format: 'number' },
    ],
  },
  (ctx) =>
    perPage(ctx, (p) =>
      p.html.scriptCount + p.html.stylesheetCount > ctx.t.maxResources ? { scripts: p.html.scriptCount, stylesheets: p.html.stylesheetCount } : null,
    ),
);
