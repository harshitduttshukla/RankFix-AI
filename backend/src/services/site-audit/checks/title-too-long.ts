import { defineCheck, estimateTitlePixels, firstTitle, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'title_too_long',
    category: 'Titles',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'with a <title> tag that is too long',
    passedLabel: 'No titles are too long',
    explanation: {
      what: 'These titles are longer than 60 characters (or wider than about 580 pixels), so Google cuts them off with "...".',
      why: 'A truncated title hides part of your message and can lower click-through rate.',
      fix: ['Shorten the title to 50–60 characters.', 'Put the main keyword and the most important words first.', 'Drop filler like repeated brand names or "Home |".'],
    },
    columns: [
      { key: 'title', label: 'Current title' },
      { key: 'length', label: 'Characters', format: 'number' },
      { key: 'pixelWidth', label: 'Est. pixels', format: 'number' },
    ],
  },
  (ctx) =>
    perPage(ctx, (p) => {
      const title = firstTitle(p);
      if (!title) return null;
      const pixelWidth = estimateTitlePixels(title);
      return title.length > ctx.t.titleMaxChars || pixelWidth > ctx.t.titleMaxPixels ? { title, length: title.length, pixelWidth, target: `50–${ctx.t.titleMaxChars}` } : null;
    }),
);
