import { defineCheck, firstTitle, isHomepage, perPage } from './helpers.js';

const STOP = new Set(['the', 'and', 'for', 'with', 'you', 'your', 'are', 'how', 'what', 'why', 'our', 'from', 'this', 'that', 'page', 'home', 'www', 'html', 'php', 'index']);
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter((w) => !STOP.has(w)));

export default defineCheck(
  {
    type: 'url_no_keyword',
    category: 'URLs',
    severity: 'RECOMMENDATION',
    difficulty: 'MODERATE',
    impact: 'LOW',
    unit: 'page',
    label: 'whose URL contains no word from the title or H1',
    passedLabel: 'URLs describe their pages',
    explanation: {
      what: 'The URL of these pages shares no meaningful word with the page title or H1 (e.g. /p/8812 for "Best hiking boots").',
      why: 'Descriptive URLs help users and search engines understand the page before they click.',
      fix: ['For new pages, use a slug built from the main keyword.', 'For existing ones, only change the URL if it is worth a 301 redirect.'],
    },
    columns: [
      { key: 'title', label: 'Title / H1' },
      { key: 'slug', label: 'URL path' },
    ],
  },
  (ctx) =>
    perPage(ctx, (p) => {
      if (isHomepage(ctx, p.url)) return null;
      const heading = [firstTitle(p), p.html.h1s[0]].filter(Boolean).join(' ');
      const headingWords = words(heading);
      if (!headingWords.size) return { skip: 'Title/H1 has no Latin-alphabet words to compare' };
      const path = decodeURIComponent(new URL(p.url).pathname);
      const pathWords = words(path.replace(/[-_/.]+/g, ' '));
      if ([...pathWords].some((w) => headingWords.has(w) || [...headingWords].some((h) => h.startsWith(w) || w.startsWith(h)))) return null;
      return { title: heading, slug: path };
    }),
);
