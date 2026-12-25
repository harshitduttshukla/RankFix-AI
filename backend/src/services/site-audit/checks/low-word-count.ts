import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'low_word_count',
    category: 'Headings & content',
    severity: 'WARNING',
    difficulty: 'HARD',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'with a low word count (thin content)',
    passedLabel: 'No thin pages',
    explanation: {
      what: 'These indexable pages have fewer than 200 words of main content. Menus, header, footer and sidebars are not counted; "All words" counts them too, the way Ubersuggest and similar tools do.',
      why: 'Thin pages rarely answer a search well and can drag down how Google sees the whole site.',
      fix: ['Expand the page with genuinely useful content (answers, examples, details), or', 'merge it into a stronger related page and 301-redirect, or', 'mark it noindex if it is a utility page.'],
    },
    columns: [
      { key: 'wordCount', label: 'Main-content words', format: 'number' },
      { key: 'wordCountAll', label: 'All words (incl. menus)', format: 'number' },
    ],
  },
  (ctx) => {
    const result = perPage(ctx, (p) => {
      if (ctx.classify(p).bucket !== 'successful') return null; // only indexable pages
      if (p.html.appShell && !p.html.rendered) return { skip: 'Looks like a JavaScript app; content is not in the HTML (enable JS rendering)' };
      return p.html.wordCount < ctx.t.thinContentWords ? { wordCount: p.html.wordCount, wordCountAll: p.html.wordCountAll ?? null, target: ctx.t.thinContentWords } : null;
    });
    // The same pages counted the way Ubersuggest does (every visible word), so the two reports can be compared.
    const counted = result.affected.filter((a) => typeof a.details?.wordCountAll === 'number');
    const thinAllText = counted.filter((a) => (a.details!.wordCountAll as number) < ctx.t.thinContentWords).length;
    const note = counted.length ? `${thinAllText} of these ${thinAllText === 1 ? 'is' : 'are'} also under ${ctx.t.thinContentWords} words when menus and footer are counted (how Ubersuggest counts)` : undefined;
    return { ...result, note: [result.note, note].filter(Boolean).join('. ') || undefined };
  },
);
