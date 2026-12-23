import { abs, category, fail, isHomepage, na, normUrl, pass, plural, robotsDirectives, visibleText, warn, words } from './helpers.js';
import type { PageData } from '../types.js';

const canonicals = (p: PageData) => p.$('link[rel~="canonical" i]');
const canonicalHref = (p: PageData) => abs(canonicals(p).first().attr('href'), p.url);
const headerCanonical = (p: PageData) => /<([^>]+)>\s*;\s*rel="?canonical"?/i.exec(p.headers['link'] ?? '')?.[1] ?? null;
const title = (p: PageData) => p.$('head title').first().text().trim() || p.$('title').first().text().trim();
const description = (p: PageData) => p.$('meta[name="description" i]').first().attr('content')?.trim() ?? '';

export const CORE_RULES = category('core', [
  ['core-title-present', 25, 'Page has a title', 'Add a unique <title> of 30–60 characters inside <head> that names the page topic.', (p) => (title(p) ? pass(`Title: "${title(p).slice(0, 80)}"`) : fail('The page has no <title>, so search engines write their own headline.'))],
  ['core-viewport-present', 20, 'Viewport meta tag', 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to <head>.', (p) => (p.$('meta[name="viewport" i]').length ? pass('A viewport meta tag is set.') : fail('No viewport meta tag: phones show the desktop layout zoomed out.'))],
  ['core-description-present', 15, 'Meta description', 'Write a meta description of 120–160 characters that summarises the page and invites the click.', (p) => (description(p) ? pass('A meta description is set.') : fail('No meta description: Google picks a snippet from the page text.'))],
  ['core-h1-present', 15, 'Page has an H1', 'Add one <h1> that states what the page is about.', (p) => (p.r$('h1').length ? pass(`H1: "${p.r$('h1').first().text().trim().slice(0, 80)}"`) : fail('The page has no <h1> heading.'))],
  ['core-canonical-present', 10, 'Canonical tag', 'Add <link rel="canonical" href="…"> pointing at the preferred URL of this page (usually itself).', (p) => (canonicals(p).length ? pass(`Canonical: ${canonicalHref(p)}`) : fail('No canonical tag: duplicates of this URL (parameters, tracking links) compete with it.'))],
  ['core-canonical-conflicting', 8, 'HTML and header canonicals agree', 'Make the HTML canonical and the HTTP Link header name the same URL, or remove one.', (p) => {
    const h = headerCanonical(p);
    const c = canonicalHref(p);
    if (!h || !c) return pass('Only one canonical source is used.');
    return normUrl(abs(h, p.url)) === normUrl(c) ? pass('HTML and HTTP header canonicals agree.') : fail(`The HTML canonical (${c}) and the Link header (${h}) disagree.`);
  }],
  ['core-canonical-outside-head', 8, 'Canonical inside <head>', 'Move <link rel="canonical"> into <head>; Google ignores it in <body>.', (p) => {
    const out = p.$('body link[rel~="canonical" i]').length;
    return out ? fail(`${plural(out, 'canonical tag')} in <body>, where Google ignores them.`) : pass('The canonical tag is in <head>.');
  }],
  ['core-canonical-attributes', 7, 'Clean canonical element', 'Keep only rel and href on the canonical link; remove hreflang, media or type attributes.', (p) => {
    const c = canonicals(p);
    if (!c.length) return pass('No canonical tag to check.');
    const extra = Object.keys(c.first().attr() ?? {}).filter((a) => !['rel', 'href'].includes(a.toLowerCase()));
    if (!extra.length) return pass('The canonical carries only rel and href.');
    return extra.some((a) => ['media', 'hreflang'].includes(a.toLowerCase())) ? fail(`The canonical also has ${extra.join(', ')}, which changes its meaning.`) : warn(`The canonical also has ${extra.join(', ')}.`);
  }],
  ['core-canonical-header', 7, 'Canonical header consistent', 'Send the same canonical in the Link header as in the HTML, or only one of them.', (p) => {
    const h = headerCanonical(p);
    const c = canonicalHref(p);
    if (!h && !c) return pass('No canonical in HTML or headers.');
    if (!h || !c) return pass('Canonical declared in one place.');
    return normUrl(abs(h, p.url)) === normUrl(c) ? pass('Header and HTML canonical match.') : warn('The Link header canonical differs from the HTML one.');
  }],
  ['core-canonical-http-mismatch', 7, 'Canonical protocol matches', 'Point the canonical at the https:// version of the URL.', (p) => {
    const c = canonicalHref(p);
    if (!c) return pass('No canonical to check.');
    return p.url.startsWith('https://') && c.startsWith('http://') ? fail(`The page is HTTPS but its canonical is ${c}.`) : pass('Canonical and page use the same protocol.');
  }],
  ['core-canonical-loop', 7, 'Self-referencing canonical', 'Make the canonical point at this URL unless the page really is a duplicate of another.', (p) => {
    const c = canonicalHref(p);
    if (!c) return pass('No canonical to check.');
    return normUrl(c) === normUrl(p.url) ? pass('The canonical points at this page.') : warn(`The canonical points at another URL (${c}), so this page will not be indexed itself.`);
  }],
  ['core-nosnippet', 7, 'Snippets allowed', 'Remove nosnippet / max-snippet:0 unless you mean to hide the result text.', (p) => {
    const bad = robotsDirectives(p).filter((d) => d === 'nosnippet' || d === 'max-snippet:0');
    return bad.length ? warn(`Robots directives ${bad.join(', ')} hide the search snippet.`) : pass('Search snippets are allowed.');
  }],
  ['core-canonical-multiple', 6, 'One canonical tag', 'Keep a single canonical tag; Google ignores all of them when they disagree.', (p) => {
    const hrefs = canonicals(p).map((_, el) => normUrl(abs(p.$(el).attr('href'), p.url))).get();
    if (hrefs.length <= 1) return pass('One canonical tag at most.');
    return new Set(hrefs).size > 1 ? fail(`${hrefs.length} canonical tags with different URLs.`, hrefs) : warn(`${hrefs.length} canonical tags (same URL).`);
  }],
  ['core-canonical-to-homepage', 6, 'Canonical not sent to homepage', 'Point the canonical at this page, not the homepage.', (p) => {
    const c = canonicalHref(p);
    if (!c || isHomepage(p.url)) return pass('Not applicable or fine.');
    return isHomepage(c) && new URL(c).host === new URL(p.url).host ? fail('This inner page names the homepage as its canonical, so it drops out of search.') : pass('The canonical is not the homepage.');
  }],
  ['core-robots-directive-mismatch', 5, 'Robots directives consistent', 'Declare robots directives once, and make the meta tag and X-Robots-Tag agree.', (p) => {
    const meta = p.$('meta[name="robots" i]').map((_, el) => (p.$(el).attr('content') ?? '').toLowerCase()).get();
    const header = (p.headers['x-robots-tag'] ?? '').toLowerCase();
    if (!meta.length && !header) return pass('No robots directives (defaults to index, follow).');
    if (meta.length > 1) return warn(`${meta.length} robots meta tags.`);
    const has = (s: string, d: string) => s.split(/[,\s]+/).includes(d);
    if (meta[0] && header && has(meta[0], 'noindex') !== has(header, 'noindex')) return fail('The robots meta tag and X-Robots-Tag disagree about noindex.');
    return pass('Robots directives are consistent.');
  }],
  ['core-robots-meta', 5, 'Page can be indexed', 'Remove noindex/nofollow from the robots meta tag and X-Robots-Tag if this page should rank.', (p) => {
    const d = robotsDirectives(p).filter((x) => ['noindex', 'nofollow', 'none'].includes(x));
    return d.length ? warn(`Robots directives: ${d.join(', ')}.`) : pass('No noindex or nofollow directive.');
  }],
  ['core-title-unique', 5, 'Title unique across site', 'Give every page its own title.', () => na('Needs a full-site crawl.')],
  ['core-canonical-external', 1, 'Canonical on same site', 'Only point the canonical at another domain when the content is syndicated there.', (p) => {
    const c = canonicalHref(p);
    return pass(c && new URL(c).hostname !== new URL(p.url).hostname ? `The canonical points at another domain (${new URL(c).hostname}).` : 'The canonical stays on this site.');
  }],
  ['core-canonical-valid', 1, 'Canonical is an absolute URL', 'Use a full absolute URL (https://…) in the canonical.', (p) => {
    const c = canonicals(p).first().attr('href');
    if (!canonicals(p).length) return warn('No canonical tag.');
    if (!c?.trim()) return fail('The canonical href is empty.');
    return /^https?:\/\//i.test(c.trim()) ? pass('The canonical is an absolute URL.') : warn(`The canonical is relative (${c}).`);
  }],
  ['core-description-length', 1, 'Description length', 'Keep the meta description between 120 and 160 characters.', (p) => {
    const d = description(p);
    if (!d) return warn('No meta description.');
    return d.length >= 120 && d.length <= 160 ? pass(`${d.length} characters.`) : warn(`${d.length} characters; aim for 120–160.`);
  }],
  ['core-favicon-present', 1, 'Favicon declared', 'Add <link rel="icon" href="/favicon.png"> to <head>.', (p) => (p.$('link[rel~="icon" i]').length ? pass('A favicon is declared.') : fail('No favicon link in <head>.'))],
  ['core-h1-single', 1, 'Single H1', 'Use one <h1> per page; make the others <h2>.', (p) => {
    const n = p.r$('h1').length;
    if (n === 0) return fail('No <h1>.');
    return n === 1 ? pass('One <h1>.') : warn(`${n} <h1> headings.`);
  }],
  ['core-title-length', 1, 'Title length', 'Keep the title between 30 and 60 characters.', (p) => {
    const t = title(p);
    if (!t) return fail('No title.');
    return t.length >= 30 && t.length <= 60 ? pass(`${t.length} characters.`) : warn(`${t.length} characters; aim for 30–60.`);
  }],
  // Server and crawl basics.
  ['technical-server-error', 10, 'No server error', 'Fix the server error (5xx) so the page loads for crawlers.', (p) => (p.status >= 500 ? fail(`The page returns HTTP ${p.status}.`) : pass(`HTTP ${p.status}.`))],
  ['technical-4xx-non-404', 8, 'No client error', 'Make the page return 200, or a real 404/410 if it is gone.', (p) => (p.status >= 400 && p.status < 500 ? fail(`The page returns HTTP ${p.status}.`) : pass(`HTTP ${p.status}.`))],
  ['technical-empty-html', 10, 'Page has content', 'Serve the page content in the HTML, not only after JavaScript runs.', (p) => {
    const n = words(visibleText(p.r$)).length;
    return n === 0 ? fail('The page body has no text.') : pass(`${plural(n, 'word')} of text.`);
  }],
  ['technical-soft-404', 10, 'Not a soft 404', 'Return a 404 status for missing pages instead of 200.', (p) => {
    const t = `${p.$('title').text()} ${p.r$('h1').first().text()}`.toLowerCase();
    const thin = words(visibleText(p.r$)).length < 150;
    return p.status === 200 && thin && /\b(404|not found|page (?:doesn'?t|does not) exist|no longer available)\b/.test(t) ? fail('The page says "not found" but returns HTTP 200.') : pass('Not a soft 404.');
  }],
  ['technical-bad-content-type', 8, 'HTML content type', 'Serve the page with Content-Type: text/html; charset=utf-8.', (p) => (/text\/html|application\/xhtml/i.test(p.contentType) ? pass(p.contentType) : fail(`Content-Type is ${p.contentType || 'missing'}.`))],
  ['technical-timeout', 8, 'Responds in time', 'Speed up the server so the page responds within 10 seconds.', (p) => (p.totalMs > 10_000 ? fail(`The page took ${(p.totalMs / 1000).toFixed(1)} s to download.`) : pass(`${p.totalMs} ms to download.`))],
  ['technical-robots-txt-exists', 1, 'robots.txt exists', 'Publish a robots.txt at the site root, even a minimal one.', (p) => (p.robotsTxt !== null ? pass('robots.txt found.') : warn('No robots.txt at the site root.'))],
  ['technical-robots-txt-valid', 1, 'robots.txt readable', 'Use only User-agent, Allow, Disallow, Sitemap and Crawl-delay lines.', (p) => {
    if (p.robotsTxt === null) return na('No robots.txt.');
    const bad = p.robotsTxt.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#') && !/^\s*(user-agent|allow|disallow|sitemap|crawl-delay|host|clean-param|content-signal|license)\s*:/i.test(l));
    return bad.length ? warn(`${plural(bad.length, 'line')} not understood.`, bad) : pass('Every line is a known directive.');
  }],
  ['technical-sitemap-exists', 1, 'XML sitemap found', 'Publish an XML sitemap and reference it in robots.txt.', (p) => (p.sitemap ? pass(`Sitemap: ${p.sitemap.url}`) : warn('No XML sitemap found at the usual places.'))],
  ['technical-sitemap-valid', 1, 'XML sitemap valid', 'Make the sitemap a valid <urlset> or <sitemapindex> document.', (p) => {
    if (!p.sitemap) return na('No sitemap.');
    return p.sitemap.ok ? pass(`${plural(p.sitemap.urls, 'URL')} listed.`) : fail('The sitemap is not valid XML sitemap markup.');
  }],
  ['technical-404-page', 1, 'Missing pages return 404', 'Make unknown URLs return HTTP 404 with a helpful page.', (p) => {
    const r = p.notFoundProbe;
    if (!r) return na('The 404 test request failed.');
    return r.status === 404 || r.status === 410 ? pass('Unknown URLs return 404.') : warn(`An unknown URL returned HTTP ${r.status || r.firstStatus} instead of 404.`);
  }],
  ['technical-www-redirect', 1, 'One host name', 'Redirect the www / non-www twin to this host with a 301.', (p) => {
    const t = p.hostTwin;
    if (!t) return pass('The other host name does not answer.');
    const target = (() => {
      try {
        return new URL(t.finalUrl).host;
      } catch {
        return '';
      }
    })();
    if (target === new URL(p.url).host) return [301, 308].includes(t.firstStatus) ? pass('The other host name redirects here.') : warn(`The other host name redirects here with HTTP ${t.firstStatus}.`);
    return t.status === 200 ? warn('Both www and non-www versions serve the site.') : pass('The other host name does not serve a copy.');
  }],
]);
