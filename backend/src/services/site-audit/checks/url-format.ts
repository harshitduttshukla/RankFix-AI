import { defineCheck, firstTitle, isHomepage, isIndexable, isPaginated, perPage } from './helpers.js';

// Whole words of two or more letters are compared, short ones included ("in" in /in/mumbai/ matches "… in Mumbai"),
// which is how Ubersuggest's keyword check behaves; only these filler words are ignored.
const STOP = new Set(['the', 'and', 'for', 'with', 'you', 'your', 'are', 'how', 'what', 'why', 'our', 'from', 'this', 'that', 'page', 'home', 'www', 'html', 'php', 'index']);
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length >= 2 && !STOP.has(w)));

/** True when no whole word of the title (or H1, if there is no title) appears in the URL path. */
export function urlLacksKeyword(url: string, title: string | null | undefined, h1?: string | null): boolean | null {
  const heading = words(title || h1 || '');
  if (!heading.size) return null;
  let path = new URL(url).pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    /* keep raw */
  }
  return ![...words(path.replace(/[-_/.]+/g, ' '))].some((w) => heading.has(w));
}

/** Why a URL is poorly formatted (empty list = fine). */
export function urlFormatProblems(raw: string): string[] {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return ['Unparsable URL'];
  }
  const path = u.pathname;
  const problems: string[] = [];
  // Percent-encoding hex digits (%C3) are not "uppercase letters".
  if (/[A-Z]/.test(path.replace(/%[0-9a-f]{2}/gi, ''))) problems.push('Uppercase letters');
  if (path.includes('_')) problems.push('Underscores');
  if (/%20|\+|%[0-9a-f]{2}/i.test(path)) {
    let decoded = path;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      /* keep raw */
    }
    if (/[^\x00-\x7f]/.test(decoded)) problems.push('Non-ASCII characters');
    if (/%20|\+|\s/.test(path) || /\s/.test(decoded)) problems.push('Spaces');
    else if (!/[^\x00-\x7f]/.test(decoded)) problems.push('Encoded characters');
  }
  if (path.includes('//')) problems.push('Double slashes');
  return problems;
}

/**
 * Ubersuggest's "poorly formatted URL" for indexable pages: a URL fails if any of three checks fails —
 * characters (uppercase, underscores, spaces, encoded or non-ASCII characters, double slashes),
 * dynamic (query parameters) or keywords (no word of the title in the URL; skipped for the homepage and page 2, 3 …).
 */
export default defineCheck(
  {
    type: 'url_poorly_formatted',
    category: 'URLs',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'with a poorly formatted URL for SEO',
    passedLabel: 'URLs are clean, static and descriptive',
    explanation: {
      what: 'The URL of these indexable pages fails at least one of three checks: characters (uppercase, underscores, spaces, encoded characters, double slashes), dynamic (query parameters such as ?page=2) or keywords (no word from the page title).',
      why: 'Clean, descriptive URLs are easier to read and share, tell Google what the page is about, and do not multiply into duplicate URLs.',
      fix: [
        'Use lowercase words separated by hyphens that describe the page, e.g. /in/mumbai/andheri/.',
        'Prefer static paths over query parameters for pages that should rank (e.g. /blog/page/2/ instead of /blog/?page=2).',
        'Change the slug in your CMS, add a 301 redirect from the old URL, and update internal links.',
      ],
    },
    columns: [
      { key: 'characters', label: 'Characters check' },
      { key: 'dynamic', label: 'Dynamic check' },
      { key: 'keywords', label: 'Keywords check' },
      { key: 'problems', label: 'Problems', format: 'list' },
    ],
  },
  (ctx) =>
    perPage(ctx, (p) => {
      if (!isIndexable(ctx, p)) return null;
      const problems = urlFormatProblems(p.url);
      const query = new URL(p.url).search;
      if (query) problems.push(`Query parameters (${query.length > 40 ? `${query.slice(0, 40)}…` : query})`);
      const lacks = isHomepage(ctx, p.url) || isPaginated(p.url) ? false : urlLacksKeyword(p.url, firstTitle(p), p.html.h1s[0]);
      if (lacks) problems.push('No word from the title in the URL');
      if (!problems.length) return null;
      const fail = (b: boolean) => (b ? 'Failed' : 'Passed');
      return { characters: fail(urlFormatProblems(p.url).length > 0), dynamic: fail(!!query), keywords: fail(!!lacks), problems };
    }),
);
