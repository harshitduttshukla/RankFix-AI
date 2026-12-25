import type { CheckMeta } from './types.js';
import { AUDIT_THRESHOLDS } from './audit.config.js';

export interface FixGuide {
  issueType: string;
  url: string;
  /** Plain-language facts about this exact page, e.g. "Your title is 74 characters". */
  current: string[];
  /** Steps for this page, then the general steps for the issue. */
  steps: string[];
  /**
   * Phase 2 hook: AI-generated fix suggestions will be offered here (title, meta description, link replacement,
   * slug + redirect) and go through the existing human-approval flow. Always false in Phase 1.
   */
  ai: { available: false; reason: string };
}

const q = (v: unknown) => `"${String(v)}"`;

/** Page-specific "Fix it" steps built from the stored issue details. */
export function buildFixGuide(meta: CheckMeta, url: string, details: Record<string, unknown>): FixGuide {
  const d = details;
  const current: string[] = [];
  const steps: string[] = [];
  switch (meta.type) {
    case 'title_too_long':
    case 'title_too_short':
      current.push(`Current title: ${q(d.title)}`, `Length: ${d.length} characters${d.pixelWidth ? ` (about ${d.pixelWidth}px wide; Google shows ~580px)` : ''}`);
      steps.push(`Rewrite the title to ${d.target ?? '50–60'} characters, keeping the main keyword near the start.`);
      break;
    case 'title_duplicate':
    case 'meta_description_duplicate':
    case 'h1_duplicate':
      current.push(`Shared value: ${q(d.title ?? d.description ?? d.h1)}`, `Used by ${d.groupSize} pages`);
      steps.push('Write a value that describes only this page, or canonicalise this page to the main one if it is a true duplicate.');
      break;
    case 'meta_description_too_long':
    case 'meta_description_too_short':
      current.push(`Current description: ${q(d.description)}`, `Length: ${d.length} characters`);
      steps.push(`Rewrite it to ${d.target ?? '140–160'} characters.`);
      break;
    case 'broken_internal_links':
      for (const l of (d.links as string[] | undefined) ?? []) current.push(`Broken link: ${l}`);
      steps.push(`Open ${url} and fix each link above: point it to a live page or remove it.`);
      break;
    case 'broken_external_links':
      current.push(`Broken link: ${d.target}`, `Anchor text: ${q(d.anchor ?? '')}`, `Status: ${d.status}`);
      steps.push(`Open ${url}, find the link "${d.anchor ?? d.target}", and point it to a live page or remove it.`);
      break;
    case 'slow_pages':
      current.push(`Load time: ${d.loadMs} ms`, `Server response (TTFB): ${d.ttfbMs} ms`);
      steps.push(Number(d.ttfbMs) > AUDIT_THRESHOLDS.slowTtfbMs ? 'The server is slow to respond: add page caching or a CDN, then check slow queries.' : 'The server is fine; reduce HTML size and blocking resources.');
      break;
    case 'low_word_count':
      current.push(`Main-content words: ${d.wordCount} (target ${d.target}+)`);
      if (typeof d.wordCountAll === 'number') current.push(`All words, menus and footer included: ${d.wordCountAll}`);
      break;
    case 'url_poorly_formatted':
      current.push(`Problems: ${(d.problems as string[]).join(', ')}`);
      steps.push('Choose a lowercase, hyphenated, static slug with the main keyword, change it in your CMS and add a 301 redirect from this URL.');
      break;
    default:
      for (const col of meta.columns) {
        const v = d[col.key];
        if (v !== undefined && v !== null && v !== '') current.push(`${col.label}: ${Array.isArray(v) ? v.join(', ') : String(v)}`);
      }
  }
  return {
    issueType: meta.type,
    url,
    current,
    steps: [...steps, ...meta.explanation.fix],
    ai: { available: false, reason: 'Not available.' }, // internal hook only; customers never see unfinished AI
  };
}
