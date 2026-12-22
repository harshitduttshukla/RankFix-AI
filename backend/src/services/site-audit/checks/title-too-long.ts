import { defineCheck, estimateTitlePixels, firstTitle, isIndexable, isPaginated, perPage } from './helpers.js';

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
      what: 'These indexable pages have a title longer than 65 characters, so Google is likely to cut it off with "...". Page 2, 3 … of a list are not counted.',
      why: 'A truncated title hides part of your message and can lower click-through rate.',
      fix: ['Shorten the title to 50–60 characters (Google shows about 580 pixels).', 'Put the main keyword and the most important words first.', 'Drop filler like repeated brand names or "Home |".'],
    },
    columns: [
      { key: 'title', label: 'Current title' },
      { key: 'length', label: 'Characters', format: 'number' },
      { key: 'pixelWidth', label: 'Est. pixels', format: 'number' },
    ],
  },
  (ctx) =>
    perPage(ctx, (p) => {
      if (!isIndexable(ctx, p) || isPaginated(p.url)) return null;
      const title = firstTitle(p);
      if (!title || title.length <= ctx.t.titleMaxChars) return null;
      return { title, length: title.length, pixelWidth: estimateTitlePixels(title), target: '50–60' };
    }),
);
