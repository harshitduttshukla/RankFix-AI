import { abs, category, fail, jsonLd, mainText, na, normUrl, pass, pixelWidth, plural, readsAsEnglish, syllables, visibleText, warn, words } from './helpers.js';
import type { PageData } from '../types.js';

const title = (p: PageData) => p.$('title').first().text().trim();
const description = (p: PageData) => p.$('meta[name="description" i]').first().attr('content')?.trim() ?? '';
const h1 = (p: PageData) => p.r$('h1').first().text().replace(/\s+/g, ' ').trim();
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const STOP = new Set('a an and are as at be but by for from has have he her his i if in into is it its me my no not of on or our she so than that the their them then there these they this to too us was we were what when which who will with you your'.split(' '));

export const CONTENT_RULES = category('content', [
  ['content-meta-in-body', 8, 'Head tags stay in <head>', 'Move <title>, <meta> and <link rel=canonical> out of <body> into <head>.', (p) => {
    const found = p.$('body title, body meta[name="description" i], body meta[name="robots" i], body link[rel~="canonical" i]').map((_, el) => `<${(p.$(el).prop('tagName') as string).toLowerCase()}>`).get();
    return found.length ? fail(`${plural(found.length, 'head-only tag')} in <body>, where search engines may ignore them.`, found) : pass('Head tags are in <head>.');
  }],
  ['content-mojibake', 8, 'No garbled characters', 'Serve the page as UTF-8 and declare <meta charset="utf-8"> so characters do not garble.', (p) => {
    const t = visibleText(p.r$);
    const hits = t.match(/(?:Ã[\u0080-\u00BF]|â€[™œ\u009d“”˜]|Â[\u00A0-\u00BF]|�)/g) ?? [];
    return hits.length >= 3 ? fail(`${plural(hits.length, 'garbled character sequence')} such as "${hits[0]}".`) : pass('No garbled characters.');
  }],
  ['content-placeholder-text', 8, 'No template placeholders', 'Replace leftover template tokens ({{name}}, [PLACEHOLDER], TODO) with real text.', (p) => {
    const t = visibleText(p.r$);
    const tpl = t.match(/\{\{\s*[\w.]+\s*\}\}|\$\{[\w.]+\}|\[(?:PLACEHOLDER|INSERT[^\]]*|YOUR [A-Z ]+)\]/g) ?? [];
    if (tpl.length) return fail(`Template tokens left on the page: ${tpl.slice(0, 3).join(', ')}.`, tpl);
    const todo = t.match(/\b(?:TODO|FIXME|TBD|coming soon)\b/g) ?? [];
    return todo.length ? warn(`Placeholder words on the page: ${[...new Set(todo)].join(', ')}.`) : pass('No placeholder text.');
  }],
  ['content-text-html-ratio', 7, 'Text to HTML ratio', 'Add useful text, or trim inline scripts, styles and markup.', (p) => {
    if (!p.html.length) return fail('Empty HTML.');
    const ratio = Math.round((visibleText(p.$).length / p.html.length) * 1000) / 10;
    if (ratio >= 25) return pass(`${ratio}% of the HTML is visible text.`);
    return ratio < 10 ? fail(`Only ${ratio}% of the HTML is visible text.`) : warn(`${ratio}% of the HTML is visible text; 25% or more reads as content-rich.`);
  }],
  ['content-title-pixel-width', 7, 'Title fits in results', 'Shorten the title so it is not cut off in Google results (about 580px).', (p) => {
    const t = title(p);
    if (!t) return pass('No title to measure.');
    const w = pixelWidth(t, 20);
    if (w <= 580) return pass(`About ${w}px wide.`);
    return w <= 620 ? warn(`About ${w}px wide; Google may cut it off.`) : fail(`About ${w}px wide; Google will cut it off.`);
  }],
  ['content-description-pixel-width', 6, 'Description fits in results', 'Shorten the meta description to about 920px (roughly 155 characters).', (p) => {
    const d = description(p);
    if (!d) return pass('No description to measure.');
    const w = pixelWidth(d, 14);
    if (w <= 920) return pass(`About ${w}px wide.`);
    return w <= 990 ? warn(`About ${w}px wide; it may be truncated.`) : fail(`About ${w}px wide; it will be truncated.`);
  }],
  ['content-hidden-text', 6, 'No hidden text blocks', 'Show text to visitors or remove it; hidden keyword blocks look like spam.', (p) => {
    const hidden = p.$('body [style*="display:none" i], body [style*="display: none" i], body [style*="visibility:hidden" i], body [style*="font-size:0" i], body [style*="text-indent:-9999" i]')
      .filter((_, el) => words(p.$(el).text()).length >= 50)
      .map((_, el) => p.$(el).text().trim().slice(0, 80))
      .get();
    return hidden.length ? warn(`${plural(hidden.length, 'large hidden text block')} found.`, hidden) : pass('No large hidden text blocks.');
  }],
  ['content-title-same-as-h1', 6, 'Title and H1 differ', 'Let the title and the H1 say the same thing in different words, to cover more queries.', (p) => {
    const t = title(p);
    const h = h1(p);
    if (!t || !h) return pass('Title or H1 missing; nothing to compare.');
    return norm(t) === norm(h) ? warn('The title and the H1 are identical.') : pass('Title and H1 differ.');
  }],
  ['content-unrendered-markup', 6, 'No raw markup in text', 'Fix the template so Markdown or HTML is rendered, not shown as text.', (p) => {
    const t = visibleText(p.r$);
    const hits = t.match(/(?:&lt;\/?[a-z]+|<\/?(?:div|span|p|br)\b|\*\*[^*]{2,40}\*\*|\[[^\]]{2,40}\]\(https?:[^)]+\)|^#{2,6} )/gim) ?? [];
    return hits.length >= 2 ? warn(`Raw markup shows as text: ${hits.slice(0, 3).join(' · ')}.`, hits) : pass('No raw markup in the text.');
  }],
  ['content-date-agreement', 5, 'Dates agree', 'Make the published/modified dates in structured data match the dates shown on the page.', (p) => {
    const ld = jsonLd(p.$);
    const schemaDates = ld.nodes.flatMap((n) => [n.datePublished, n.dateModified]).filter((d): d is string => typeof d === 'string');
    const metaDates = p.$('meta[property="article:published_time"], meta[property="article:modified_time"]').map((_, el) => p.$(el).attr('content') ?? '').get();
    const all = [...schemaDates, ...metaDates].map((d) => new Date(d)).filter((d) => !Number.isNaN(d.getTime()));
    if (all.length < 2) return pass('No conflicting dates.');
    const pub = new Date(String(ld.nodes.find((n) => n.datePublished)?.datePublished ?? ''));
    const mod = new Date(String(ld.nodes.find((n) => n.dateModified)?.dateModified ?? ''));
    return !Number.isNaN(pub.getTime()) && !Number.isNaN(mod.getTime()) && mod < pub ? warn('dateModified is earlier than datePublished.') : pass('Dates agree.');
  }],
  ['content-keyword-stuffing', 5, 'No keyword stuffing', 'Write naturally; no single word should make up more than about 4% of the text.', (p) => {
    const ws = words(mainText(p.r$)).map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));
    if (!readsAsEnglish(ws)) return na('Measured on English text only.');
    const counts = new Map<string, number>();
    for (const w of ws) if (w.length > 3 && !STOP.has(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
    const [top, n] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    const share = (n / ws.length) * 100;
    return share > 4 && n > 10 ? warn(`"${top}" is ${share.toFixed(1)}% of all words.`) : pass('No word is over-used.');
  }],
  ['content-mime-type', 5, 'Charset in Content-Type', 'Send Content-Type: text/html; charset=utf-8.', (p) => {
    const ct = p.headers['content-type'];
    if (!ct) return fail('No Content-Type header.');
    return /charset=/i.test(ct) ? pass(ct) : warn(`Content-Type has no charset (${ct}).`);
  }],
  ['content-article-links', 4, 'Long text links out', 'Link from the body text to related pages and sources.', (p) => {
    const main = p.r$('main, article, [role="main"]').first();
    const root = main.length ? main : p.r$('body');
    const n = words(mainText(p.r$)).length;
    if (n < 300) return pass('Short page; not checked.');
    return root.find('p a[href], li a[href]').length ? pass('The body text contains links.') : warn(`${n} words of text without a single in-text link.`);
  }],
  ['content-broken-html', 4, 'Well-formed HTML', 'Close <html>, <head> and <body> once each and fix nesting errors.', (p) => {
    const issues: string[] = [];
    if ((p.html.match(/<body[\s>]/gi) ?? []).length > 1) issues.push('more than one <body>');
    if (!/<\/html>/i.test(p.html)) issues.push('no closing </html>');
    if (!/<\/body>/i.test(p.html)) issues.push('no closing </body>');
    if (p.$('a a').length) issues.push('links nested inside links');
    if (p.$('p div, p ul, p table').length) issues.push('block elements inside <p>');
    if (issues.length >= 3) return fail(issues.join('; '), issues);
    return issues.length ? warn(issues.join('; '), issues) : pass('No structural HTML errors found.');
  }],
  ['content-title-same-as-description', 4, 'Title and description differ', 'Write a description that adds to the title instead of repeating it.', (p) => {
    const t = title(p);
    const d = description(p);
    if (!t || !d) return pass('Nothing to compare.');
    return norm(t) === norm(d) ? warn('The meta description repeats the title.') : pass('Title and description differ.');
  }],
  ['content-word-count', 4, 'Enough content', 'Expand the page to at least 300 words of useful, specific text.', (p) => {
    const n = words(mainText(p.r$)).length;
    if (n < 100) return fail(`${plural(n, 'word')} of main content.`);
    return n < 300 ? warn(`${plural(n, 'word')} of main content; 300+ ranks more reliably.`) : pass(`${plural(n, 'word')} of main content.`);
  }],
  ['content-author-info', 3, 'Author shown', 'Name the author (byline, rel=author link, or author in structured data).', (p) => {
    const ld = jsonLd(p.$);
    const signals = [p.$('meta[name="author" i]').length, p.r$('[rel~="author"], [itemprop="author"], .author, .byline, [class*="author" i]').length, ld.nodes.some((n) => n.author)].filter(Boolean).length;
    return signals ? pass('Author information found.') : warn('No author information.');
  }],
  ['content-freshness', 3, 'Content dated', 'Show and mark up when the page was published or last updated.', (p) => {
    const ld = jsonLd(p.$);
    const raw = [...ld.nodes.flatMap((n) => [n.dateModified, n.datePublished]), p.$('meta[property="article:modified_time"]').attr('content'), p.r$('time[datetime]').first().attr('datetime')].find((d) => typeof d === 'string' && !Number.isNaN(new Date(d).getTime()));
    if (!raw) return pass('No dates to assess.');
    const age = (Date.now() - new Date(raw as string).getTime()) / (365 * 86_400_000);
    return age > 2 ? warn(`Last dated ${new Date(raw as string).getFullYear()}; consider refreshing.`) : pass('Recently dated.');
  }],
  ['content-reading-level', 3, 'Readable text', 'Use shorter sentences and plainer words (Flesch reading ease 30+).', (p) => {
    const paras = p.r$('p').map((_, el) => p.r$(el).text().replace(/\s+/g, ' ').trim()).get().filter((t) => words(t).length >= 5);
    const ws = paras.flatMap(words);
    if (!readsAsEnglish(ws)) return na('Measured on English prose only.');
    const sentences = paras.reduce((a, t) => a + Math.max(1, (t.match(/[.!?]+(\s|$)/g) ?? []).length), 0);
    const syl = ws.reduce((a, w) => a + syllables(w), 0);
    const score = Math.max(0, Math.min(100, Math.round(206.835 - 1.015 * (ws.length / sentences) - 84.6 * (syl / ws.length))));
    return score < 30 ? warn(`Flesch reading ease ${score}: hard to read.`) : pass(`Flesch reading ease ${score}.`);
  }],
  ['content-stale-copyright', 2, 'Current copyright year', 'Update the copyright year in the footer (or generate it).', (p) => {
    const years = [...visibleText(p.r$).matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/gi)].map((m) => Number(m[1]));
    if (!years.length) return pass('No copyright year shown.');
    const y = Math.max(...years);
    return y < new Date().getFullYear() - 1 ? warn(`The copyright notice says ${y}.`) : pass(`Copyright ${y}.`);
  }],
  ['content-heading-hierarchy', 1, 'Heading levels in order', 'Use headings in order: H1, then H2, then H3, without skipping levels.', (p) => {
    const levels = p.r$('h1,h2,h3,h4,h5,h6').map((_, el) => Number((p.r$(el).prop('tagName') as string).slice(1))).get();
    if (!levels.length) return fail('No headings.');
    const skips = levels.filter((l, i) => i > 0 && l > levels[i - 1]! + 1).length;
    return skips ? warn(`${plural(skips, 'skipped heading level')}.`) : pass('Heading levels are in order.');
  }],
  ['content-heading-length', 1, 'Concise headings', 'Keep headings under 70 characters.', (p) => {
    const long = p.r$('h1,h2,h3').map((_, el) => p.r$(el).text().trim()).get().filter((t) => t.length > 70);
    return long.length ? warn(`${plural(long.length, 'heading')} over 70 characters.`, long) : pass('Headings are concise.');
  }],
  ['content-heading-unique', 1, 'Unique headings', 'Give each heading its own wording.', (p) => {
    const t = p.r$('h1,h2,h3').map((_, el) => norm(p.r$(el).text())).get().filter(Boolean);
    const dup = t.filter((x, i) => t.indexOf(x) !== i);
    return dup.length ? warn(`${plural(new Set(dup).size, 'heading')} repeated.`, [...new Set(dup)]) : pass('Headings are unique.');
  }],
  ['content-duplicate-exact', 8, 'No duplicate pages', 'Merge or canonicalise duplicate pages.', () => na('Needs a full-site crawl.')],
  ['content-duplicate-near', 7, 'No near-duplicates', 'Differentiate pages that say almost the same thing.', () => na('Needs a full-site crawl.')],
  ['content-duplicate-description', 5, 'Unique description', 'Write a different description for each page.', () => na('Needs a full-site crawl.')],
  ['content-duplicate-h1', 5, 'Unique H1', 'Give each page its own H1.', () => na('Needs a full-site crawl.')],
]);

/* --------------------------------------------------------------- HTML & rendering */

const renderedOnly = (p: PageData) => (p.rendered ? null : na('The page could not be rendered in a browser.'));

export const HTML_RULES = category('html', [
  ['htmlval-missing-charset', 15, 'Character set declared', 'Add <meta charset="utf-8"> as the first element in <head>.', (p) => {
    if (p.$('meta[charset]').length) return pass(`charset=${p.$('meta[charset]').attr('charset')}`);
    if (p.$('meta[http-equiv="content-type" i]').length) return warn('Charset set with the old http-equiv form.');
    return /charset=/i.test(p.headers['content-type'] ?? '') ? warn('Charset only in the HTTP header.') : fail('No character set declared.');
  }],
  ['htmlval-missing-doctype', 15, 'DOCTYPE present', 'Start the document with <!DOCTYPE html>.', (p) => (/^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype\s+html/i.test(p.html.replace(/^\uFEFF/, '')) ? pass('<!DOCTYPE html> present.') : fail('No <!DOCTYPE html>: browsers render in quirks mode.'))],
  ['htmlval-multiple-titles', 12, 'One <title>', 'Keep a single <title> element.', (p) => {
    const n = (p.html.match(/<title[\s>]/gi) ?? []).length;
    return n <= 1 ? pass('One <title> at most.') : fail(`${n} <title> elements.`);
  }],
  ['htmlval-title-outside-head', 12, 'Title inside <head>', 'Move the <title> into <head>.', (p) => (p.$('body title').filter((_, el) => !p.$(el).closest('svg').length).length ? fail('A <title> element is in <body>.') : pass('The title is in <head>.'))],
  ['htmlval-invalid-head', 10, 'Valid <head> contents', 'Only put meta, link, title, style, script, base, noscript and template in <head>.', (p) => {
    const headEnd = p.html.search(/<\/head>/i);
    if (headEnd < 0) return pass('No explicit <head> to check.');
    const head = p.html.slice(0, headEnd);
    const bad = [...head.matchAll(/<(div|span|p|img|a|h[1-6]|section|iframe|ul|table|input|button)\b/gi)].map((m) => `<${m[1]!.toLowerCase()}>`);
    return bad.length ? warn(`${plural(bad.length, 'body element')} inside <head> end it early; tags after them are ignored.`, bad) : pass('Only metadata elements in <head>.');
  }],
  ['htmlval-multiple-descriptions', 10, 'One meta description', 'Keep a single meta description tag.', (p) => {
    const n = p.$('meta[name="description" i]').length;
    return n <= 1 ? pass('One meta description at most.') : fail(`${n} meta description tags.`);
  }],
  ['htmlval-multiple-heads', 10, 'One <head>', 'Keep a single <head> element.', (p) => {
    const n = (p.html.match(/<head[\s>]/gi) ?? []).length;
    return n <= 1 ? pass('One <head>.') : fail(`${n} <head> elements.`);
  }],
  ['htmlval-size-limit', 8, 'HTML size', 'Reduce the HTML below 250 KB: move inline data, CSS and SVG out of the document.', (p) => {
    const kb = Math.round(p.bytes / 1024);
    if (p.bytes > 2 * 1024 * 1024) return fail(`${kb} KB: Googlebot stops reading HTML at about 2 MB.`);
    if (p.bytes > 500 * 1024) return fail(`${kb} KB of HTML.`);
    return p.bytes > 250 * 1024 ? warn(`${kb} KB of HTML.`) : pass(`${kb} KB of HTML.`);
  }],
  ['htmlval-base-url', 6, 'Base element valid', 'Use at most one <base> with an absolute href, or remove it.', (p) => {
    const b = p.$('base');
    if (!b.length) return pass('No <base> element.');
    if (b.length > 1) return fail(`${b.length} <base> elements.`);
    const href = b.attr('href');
    return href && /^https?:\/\//.test(href) ? pass('One valid <base>.') : warn(`<base href="${href ?? ''}"> is not absolute.`);
  }],
  ['htmlval-lorem-ipsum', 5, 'No lorem ipsum', 'Replace lorem ipsum filler with real content.', (p) => (/lorem ipsum|dolor sit amet/i.test(visibleText(p.r$)) ? fail('Lorem ipsum filler text on the page.') : pass('No lorem ipsum.'))],
  ['htmlval-noscript-in-head', 5, 'Valid <noscript> in head', 'Inside <head>, <noscript> may only contain link, style and meta.', (p) => {
    const bad = p.$('head noscript').filter((_, el) => /<(?!link|style|meta|\/)[a-z]/i.test(p.$(el).html() ?? ''));
    return bad.length ? warn('A <noscript> in <head> contains body elements (often a tracking pixel), which ends the head early.') : pass('Fine.');
  }],
  ['js-ssr-check', 10, 'Content in the served HTML', 'Render the main content on the server (SSR or static), not only in the browser.', (p) => {
    const raw = words(visibleText(p.$)).length;
    if (!p.rendered) return raw < 50 ? warn(`Only ${plural(raw, 'word')} in the served HTML.`) : pass(`${plural(raw, 'word')} in the served HTML.`);
    const rendered = words(visibleText(p.r$)).length;
    if (rendered >= 100 && raw < rendered * 0.3) return fail(`The served HTML has ${raw} words; the rendered page ${rendered}. Content depends on JavaScript.`);
    return rendered > 0 && raw < rendered * 0.7 ? warn(`${raw} of ${rendered} words are in the served HTML.`) : pass('The content is in the served HTML.');
  }],
  ['js-rendered-title', 10, 'Title stable after render', 'Serve the final title in the HTML instead of changing it with JavaScript.', (p) => renderedOnly(p) ?? (p.$('title').first().text().trim() === p.r$('title').first().text().trim() ? pass('Same title before and after JavaScript.') : warn(`JavaScript changes the title to "${p.r$('title').first().text().trim().slice(0, 80)}".`))],
  ['js-canonical-mismatch', 10, 'Canonical stable after render', 'Do not change the canonical with JavaScript.', (p) => {
    const r = renderedOnly(p);
    if (r) return r;
    const a = normUrl(abs(p.$('link[rel~="canonical" i]').attr('href'), p.url));
    const b = normUrl(abs(p.r$('link[rel~="canonical" i]').attr('href'), p.url));
    return a === b ? pass('Same canonical before and after JavaScript.') : fail(`JavaScript changes the canonical from ${a || 'none'} to ${b || 'none'}.`);
  }],
  ['js-console-errors', 8, 'No JavaScript errors', 'Fix the errors shown in the browser console.', (p) => {
    const r = renderedOnly(p);
    if (r) return r;
    const n = p.rendered!.consoleErrors.length;
    if (!n) return pass('No console errors.');
    return n > 5 ? fail(`${plural(n, 'console error')}.`, p.rendered!.consoleErrors) : warn(`${plural(n, 'console error')}.`, p.rendered!.consoleErrors);
  }],
  ['js-failed-requests', 8, 'All page resources load', 'Fix or remove the resources that fail to load.', (p) => {
    const r = renderedOnly(p);
    if (r) return r;
    const f = p.rendered!.failedRequests;
    if (!f.length) return pass('Every resource loaded.');
    const items = f.map((x) => `${x.status || 'failed'} ${x.url}`);
    return f.length > 3 ? fail(`${plural(f.length, 'resource')} failed to load.`, items) : warn(`${plural(f.length, 'resource')} failed to load.`, items);
  }],
  ['js-rendered-h1', 8, 'H1 in served HTML', 'Put the H1 in the served HTML.', (p) => renderedOnly(p) ?? (!p.$('h1').length && p.r$('h1').length ? warn('The H1 only appears after JavaScript runs.') : pass('The H1 is in the served HTML.'))],
  ['js-rendered-description', 8, 'Description stable after render', 'Serve the final meta description in the HTML.', (p) => renderedOnly(p) ?? ((p.$('meta[name="description" i]').attr('content') ?? '') === (p.r$('meta[name="description" i]').attr('content') ?? '') ? pass('Same description before and after JavaScript.') : warn('JavaScript changes the meta description.'))],
  ['js-rendered-content', 8, 'Rendered content present', 'Make sure the page shows its content in a browser.', (p) => {
    const r = renderedOnly(p);
    if (r) return r;
    return words(visibleText(p.r$)).length < 20 ? fail('The rendered page has almost no text.') : pass('The rendered page has content.');
  }],
  ['js-document-write', 7, 'No document.write', 'Replace document.write() with DOM methods; Chrome blocks it on slow connections.', (p) => (/document\.write\s*\(/.test(p.$('script:not([src])').text()) ? warn('An inline script uses document.write().') : pass('No document.write().'))],
]);
