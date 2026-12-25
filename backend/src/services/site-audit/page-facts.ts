import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import type { CheerioAPI } from 'cheerio';
import { countWords, extractPage, normText } from '../crawler/extract.js';
import { robotsToken } from '../crawler/robots.service.js';
import { minhash } from './similarity.js';
import { normalizeAuditUrl } from './audit-url.js';
import type { ExtractedAuditLink, HtmlFacts, PageImage } from './types.js';

export interface PageFactsInput {
  html: string;
  pageUrl: string; // final URL the HTML was served from
  isSameSite: (url: string) => boolean;
  contentType?: string;
  xRobotsTag?: string | null;
  userAgent: string;
  htmlBytes: number;
}

const MAX_LINKS_PER_PAGE = 1500;
const MAX_IMAGES_PER_PAGE = 500;

function absolute(raw: string | undefined, base: string): string | null {
  if (!raw) return null;
  const v = raw.trim();
  if (!v || v.startsWith('#') || /^(javascript|mailto|tel|data|sms|about|blob|ftp):/i.test(v)) return null;
  try {
    const u = new URL(v, base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

const relTokens = ($: CheerioAPI, el: Parameters<CheerioAPI>[0]) => ($(el).attr('rel') ?? '').toLowerCase().split(/\s+/).filter(Boolean);

/** Parses one HTML page into the facts the audit checks need, and its outgoing links/images. Pure: no I/O. */
export function extractAuditFacts(input: PageFactsInput, rendered = false): { facts: HtmlFacts; links: ExtractedAuditLink[] } {
  const { html, pageUrl } = input;
  // Reuse the content extractor for content-level facts (word count, JSON-LD, social tags, noindex).
  const page = extractPage(html, {
    pageUrl,
    isSameSite: input.isSameSite,
    minContentWords: 40,
    userAgentToken: robotsToken(input.userAgent),
    xRobotsTag: input.xRobotsTag ?? null,
    contentType: input.contentType,
  });

  const $ = cheerio.load(html);
  const base = absolute($('base[href]').attr('href'), pageUrl) ?? pageUrl;
  const isHttpsPage = pageUrl.startsWith('https:');

  const titles = $('title')
    .filter((_, el) => $(el).closest('svg').length === 0)
    .toArray()
    .map((el) => normText($(el).text()));
  const metaDescriptions = $('meta')
    .filter((_, el) => ($(el).attr('name') ?? '').toLowerCase() === 'description')
    .toArray()
    .map((el) => normText($(el).attr('content') ?? ''));
  const canonicals = $('link[rel]')
    .filter((_, el) => relTokens($, el).includes('canonical'))
    .toArray()
    .map((el) => absolute($(el).attr('href'), base) ?? ($(el).attr('href') ?? '').trim());
  const h1s = $('h1')
    .toArray()
    .map((el) => normText($(el).text()))
    .filter(Boolean);

  const httpEquivCharset = $('meta[http-equiv]')
    .filter((_, el) => ($(el).attr('http-equiv') ?? '').toLowerCase() === 'content-type')
    .attr('content')
    ?.match(/charset=([\w-]+)/i)?.[1];
  const charset =
    ($('meta[charset]').attr('charset') ?? httpEquivCharset ?? input.contentType?.match(/charset=([\w-]+)/i)?.[1] ?? null)?.toLowerCase() ?? null;

  const hreflang = $('link[rel][hreflang]')
    .filter((_, el) => relTokens($, el).includes('alternate'))
    .toArray()
    .map((el) => ({ lang: ($(el).attr('hreflang') ?? '').trim(), href: absolute($(el).attr('href'), base) }));

  const favicons = $('link[rel]')
    .filter((_, el) => {
      const rel = relTokens($, el);
      return rel.includes('icon') || rel.includes('shortcut');
    })
    .toArray()
    .map((el) => absolute($(el).attr('href'), base))
    .filter((x): x is string => Boolean(x));

  const scriptCount = $('script[src]').length;
  const stylesheetCount = $('link[rel][href]').filter((_, el) => relTokens($, el).includes('stylesheet')).length;

  const mixedContent: string[] = [];
  if (isHttpsPage) {
    const subresources: [string, string][] = [
      ['script[src]', 'src'], ['img[src]', 'src'], ['iframe[src]', 'src'], ['video[src]', 'src'], ['audio[src]', 'src'],
      ['source[src]', 'src'], ['embed[src]', 'src'], ['object[data]', 'data'], ['track[src]', 'src'],
    ];
    for (const [sel, attr] of subresources) {
      $(sel).each((_, el) => {
        const v = ($(el).attr(attr) ?? '').trim();
        if (/^http:\/\//i.test(v)) mixedContent.push(v);
      });
    }
    $('link[rel][href]').each((_, el) => {
      const v = ($(el).attr('href') ?? '').trim();
      if (relTokens($, el).some((r) => r === 'stylesheet' || r === 'icon' || r === 'preload') && /^http:\/\//i.test(v)) mixedContent.push(v);
    });
  }

  // Links: the raw DOM (nav, footer and hidden menus included), unlike the content extractor.
  const links: ExtractedAuditLink[] = [];
  const seenLinks = new Set<string>();
  let linkCount = 0;
  $('a[href]').each((_, a) => {
    const target = absolute($(a).attr('href'), base);
    if (!target) return;
    linkCount++;
    const isInternal = input.isSameSite(target);
    const targetUrl = isInternal ? (normalizeAuditUrl(target) ?? target) : target;
    const anchorText = (normText($(a).text()) || normText($(a).find('img').attr('alt') ?? '') || normText($(a).attr('aria-label') ?? $(a).attr('title') ?? '')).slice(0, 300);
    const nofollow = relTokens($, a).includes('nofollow');
    const key = `${targetUrl}\u0000${nofollow}`;
    if (seenLinks.has(key) || links.length >= MAX_LINKS_PER_PAGE) return;
    seenLinks.add(key);
    links.push({ targetUrl, anchorText, isInternal, nofollow, kind: 'a' });
  });

  const images: PageImage[] = [];
  const seenImages = new Set<string>();
  $('img').each((_, img) => {
    const $img = $(img);
    const srcsetFirst = ($img.attr('srcset') ?? $img.attr('data-srcset') ?? '').split(',')[0]?.trim().split(/\s+/)[0];
    const src = absolute($img.attr('src'), base) ?? absolute($img.attr('data-src') ?? $img.attr('data-lazy-src'), base) ?? absolute(srcsetFirst, base);
    if (!src || seenImages.has(src) || images.length >= MAX_IMAGES_PER_PAGE) return;
    seenImages.add(src);
    const alt = $img.attr('alt');
    const style = $img.attr('style') ?? '';
    images.push({
      src,
      alt: alt === undefined ? null : normText(alt),
      hasWidth: Boolean($img.attr('width')?.trim()) || /(^|;)\s*width\s*:/i.test(style),
      hasHeight: Boolean($img.attr('height')?.trim()) || /(^|;)\s*height\s*:/i.test(style),
    });
    links.push({ targetUrl: input.isSameSite(src) ? (normalizeAuditUrl(src) ?? src) : src, anchorText: alt ?? '', isInternal: input.isSameSite(src), nofollow: false, kind: 'img' });
  });

  // Visible text vs. HTML size.
  const $text = cheerio.load(html);
  $text('script, style, noscript, template, svg').remove();
  const visible = normText($text('body').text() || $text.root().text());
  const textHtmlRatio = html.length ? Math.round((visible.length / html.length) * 1000) / 1000 : 0;

  const token = robotsToken(input.userAgent).toLowerCase();
  const metaRobots = $('meta[name]')
    .filter((_, el) => ['robots', token].includes(($(el).attr('name') ?? '').toLowerCase()))
    .toArray()
    .map((el) => $(el).attr('content') ?? '')
    .join(',');
  const NOINDEX = /\b(noindex|none)\b/i;
  const pagination = $('link[rel][href], a[rel][href]')
    .filter((_, el) => relTokens($, el).some((r) => r === 'next' || r === 'prev'))
    .toArray()
    .map((el) => absolute($(el).attr('href'), base))
    .filter((x): x is string => Boolean(x) && input.isSameSite(x!));

  const normalizedBody = page.bodyText.toLowerCase().replace(/\s+/g, ' ').trim();
  const contentHash = normalizedBody ? createHash('sha256').update(normalizedBody).digest('hex') : null;

  const facts: HtmlFacts = {
    titles,
    metaDescriptions,
    canonicals,
    h1s,
    lang: normText($('html').attr('lang') ?? '') || null,
    charset,
    viewport: page.seoMeta.viewport,
    hasDoctype: /^(\uFEFF)?\s*(<!--[\s\S]*?-->\s*)*<!doctype\s+html/i.test(html),
    noindex: page.noindex,
    metaNoindex: NOINDEX.test(metaRobots),
    headerNoindex: NOINDEX.test(input.xRobotsTag ?? ''),
    robotsMeta: page.robotsMeta,
    og: page.seoMeta.og,
    twitter: page.seoMeta.twitter,
    jsonLdValid: page.jsonLd.length,
    jsonLdInvalid: page.invalidJsonLd,
    hreflang,
    favicons: [...new Set(favicons)],
    scriptCount,
    stylesheetCount,
    mixedContent: [...new Set(mixedContent)].slice(0, 100),
    images,
    linkCount,
    wordCount: page.wordCount,
    wordCountAll: countWords(visible),
    textHtmlRatio,
    contentHash,
    minhash: page.wordCount >= 20 ? minhash(normalizedBody) : null,
    pagination: [...new Set(pagination)],
    appShell: page.quality.appShell,
    rendered,
  };
  return { facts, links };
}
