import { defineCheck } from './helpers.js';
import type { AffectedItem } from '../types.js';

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

export default defineCheck(
  {
    type: 'url_poorly_formatted',
    category: 'URLs',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'url',
    label: 'with poorly formatted URLs',
    passedLabel: 'URLs are clean (lowercase, hyphens, no spaces)',
    explanation: {
      what: 'These URLs contain uppercase letters, underscores, spaces, encoded or non-ASCII characters, or double slashes.',
      why: 'Messy URLs are harder to read and share, and case or slash variants can create duplicate URLs for the same page.',
      fix: [
        'Use lowercase words separated by hyphens, e.g. /blog/seo-checklist.',
        'Change the slug in your CMS, then add a 301 redirect from the old URL to the new one.',
        'Update internal links to the new URL.',
      ],
    },
    columns: [{ key: 'problems', label: 'Problems', format: 'list' }],
  },
  (ctx) => {
    const affected: AffectedItem[] = [];
    for (const u of ctx.urls.values()) {
      if (u.kind !== 'page') continue;
      const problems = urlFormatProblems(u.url);
      if (problems.length) affected.push({ url: u.url, details: { problems } });
    }
    return { affected };
  },
);
