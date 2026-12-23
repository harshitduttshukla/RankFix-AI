import { abs, category, describe, fail, isHomepage, isHttps, na, normUrl, pass, plural, sameOrigin, vb, warn, words } from './helpers.js';
import type { Outcome, PageData } from '../types.js';

const kb = (b: number) => `${Math.round(b / 1024)} KB`;
const lab = (p: PageData) => p.rendered?.metrics ?? null;

/** Lab metric rule: pass at or under good, warn at or under poor, else fail. Not measured without a render. */
function metric(value: number | null | undefined, good: number, poor: number, label: (v: number) => string): Outcome {
  if (value === null || value === undefined) return na('Not measured (the page could not be rendered).');
  if (value <= good) return pass(label(value));
  return value <= poor ? warn(label(value)) : fail(label(value));
}

const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const encoded = (p: PageData) => (p.headers['content-encoding'] ?? '').toLowerCase();
const scripts = (p: PageData) => p.$('script[src]').map((_, el) => abs(p.$(el).attr('src'), p.url)).get().filter(Boolean) as string[];
const thirdParty = (p: PageData, urls: string[]) => [...new Set(urls.filter((u) => !sameOrigin(u, p.url)).map((u) => new URL(u).origin))];

export const PERF_RULES = category('perf', [
  ['cwv-lcp', 25, 'Largest Contentful Paint', 'Make the largest element (usually the hero image or heading) load sooner: compress and preload it, cut render-blocking CSS/JS.', (p) => metric(lab(p)?.lcpMs, 2500, 4000, (v) => `LCP ${sec(v)}.`)],
  ['cwv-cls', 25, 'Cumulative Layout Shift', 'Reserve space for images, ads and embeds (width/height or aspect-ratio) so content does not jump.', (p) => metric(lab(p)?.cls, 0.1, 0.25, (v) => `CLS ${v.toFixed(3)}.`)],
  ['cwv-inp', 20, 'Interaction to Next Paint', 'Break up long JavaScript tasks.', () => na('INP needs real visitors; lab tests cannot measure it.')],
  ['perf-render-blocking', 20, 'Render-blocking resources', 'Add defer or async to scripts in <head>, and inline critical CSS.', (p) => {
    const blocking = p.$('head script[src]:not([async]):not([defer]):not([type="module"])').map((_, el) => p.$(el).attr('src') ?? '').get();
    const css = p.$('head link[rel="stylesheet"]:not([media="print"])').length;
    if (blocking.length > 2) return fail(`${plural(blocking.length, 'render-blocking script')} in <head>.`, blocking);
    if (blocking.length > 0) return warn(`${plural(blocking.length, 'render-blocking script')} in <head>.`, blocking);
    return css > 5 ? warn(`${css} stylesheets in <head> block rendering.`) : pass('No render-blocking scripts.');
  }],
  ['cwv-fcp', 15, 'First Contentful Paint', 'Reduce server time and render-blocking resources so text appears sooner.', (p) => metric(lab(p)?.fcpMs, 1800, 3000, (v) => `FCP ${sec(v)}.`)],
  ['cwv-ttfb', 15, 'Time to First Byte', 'Cache pages at the edge (CDN) and speed up the server response.', (p) => metric(p.ttfbMs, 800, 1800, (v) => `TTFB ${Math.round(v)} ms.`)],
  ['perf-dom-size', 15, 'DOM size', 'Simplify the page structure: fewer wrapper elements, paginate long lists.', (p) => {
    const nodes = p.r$('*').length;
    let depth = 0;
    p.r$('body *').each((_, el) => {
      const d = p.r$(el).parents().length;
      if (d > depth) depth = d;
    });
    if (nodes > 1500 || depth > 48) return fail(`${nodes} elements, nesting ${depth} deep.`);
    return nodes > 800 || depth > 32 ? warn(`${nodes} elements, nesting ${depth} deep.`) : pass(`${nodes} elements.`);
  }],
  ['perf-font-loading', 15, 'Fonts load without blocking text', 'Use font-display: swap (or &display=swap on Google Fonts) and preload the main font file.', (p) => {
    const gf = p.$('link[href*="fonts.googleapis.com"]').map((_, el) => p.$(el).attr('href') ?? '').get();
    const css = p.$('style').text();
    const faces = (css.match(/@font-face\s*{[^}]*}/g) ?? []);
    const noDisplay = faces.filter((f) => !/font-display/.test(f)).length;
    const preload = p.$('link[rel="preload"][as="font"]').length;
    if (!gf.length && !faces.length) return pass('No custom web fonts.');
    const noSwap = gf.filter((h) => !/display=(swap|optional|fallback)/.test(h));
    if (noSwap.length || noDisplay) return fail(`${noSwap.length + noDisplay} font source(s) without font-display, so text stays invisible while fonts load.`, noSwap);
    return preload ? pass('Fonts use font-display and are preloaded.') : warn('Fonts use font-display but none is preloaded.');
  }],
  ['perf-lazy-above-fold', 15, 'Hero image not lazy-loaded', 'Remove loading="lazy" from the first images on the page.', (p) => {
    const imgs = p.$('img');
    if (!imgs.length) return pass('No images.');
    if (imgs.first().attr('loading') === 'lazy') return fail('The first image is lazy-loaded, which delays LCP.');
    const lazy = imgs.slice(1, 3).filter((_, el) => p.$(el).attr('loading') === 'lazy').length;
    return lazy ? warn(`${plural(lazy, 'image')} near the top ${vb(lazy, 'is', 'are')} lazy-loaded.`) : pass('Above-the-fold images load eagerly.');
  }],
  ['perf-preconnect', 15, 'Preconnect to third parties', 'Add <link rel="preconnect"> for third-party origins used early (fonts, CDNs).', (p) => {
    const origins = thirdParty(p, [...scripts(p), ...p.$('link[rel="stylesheet"]').map((_, el) => abs(p.$(el).attr('href'), p.url) ?? '').get().filter(Boolean)]);
    if (!origins.length) return pass('No third-party origins.');
    const hinted = new Set(p.$('link[rel~="preconnect"], link[rel~="dns-prefetch"]').map((_, el) => abs(p.$(el).attr('href'), p.url)).get().filter(Boolean).map((u) => new URL(u as string).origin));
    const missing = origins.filter((o) => !hinted.has(o));
    return missing.length ? warn(`${plural(missing.length, 'third-party origin')} without preconnect.`, missing) : pass('Third-party origins are preconnected.');
  }],
  ['perf-css-file-size', 10, 'CSS weight', 'Combine stylesheets and keep inline CSS under 50 KB.', (p) => {
    const ext = p.$('link[rel="stylesheet"]').length;
    const inline = Buffer.byteLength(p.$('style').text()) / 1024;
    if (ext > 6 || inline > 100) return fail(`${ext} stylesheets, ${Math.round(inline)} KB inline CSS.`);
    return ext > 3 || inline > 50 ? warn(`${ext} stylesheets, ${Math.round(inline)} KB inline CSS.`) : pass(`${ext} stylesheets, ${Math.round(inline)} KB inline CSS.`);
  }],
  ['perf-lcp-hints', 10, 'LCP image prioritised', 'Add fetchpriority="high" (and a preload) to the main hero image.', (p) => {
    const img = p.$('img').first();
    if (!img.length) return pass('No image LCP candidate.');
    if (img.attr('loading') === 'lazy') return fail('The likely LCP image is lazy-loaded.');
    const src = img.attr('src') ?? '';
    const preloaded = p.$('link[rel="preload"][as="image"]').filter((_, el) => (p.$(el).attr('href') ?? '') === src).length > 0;
    const prio = img.attr('fetchpriority') === 'high';
    return prio || preloaded ? pass('The first image is prioritised.') : warn('The first image has neither fetchpriority="high" nor a preload.');
  }],
  ['perf-page-weight', 8, 'HTML weight', 'Keep the HTML document under 100 KB.', (p) => {
    if (p.bytes > 300 * 1024) return fail(`${kb(p.bytes)} of HTML.`);
    return p.bytes > 100 * 1024 ? warn(`${kb(p.bytes)} of HTML.`) : pass(`${kb(p.bytes)} of HTML.`);
  }],
  ['perf-text-compression', 8, 'Text compression', 'Enable gzip or Brotli compression for HTML, CSS and JavaScript.', (p) => (/br|gzip|deflate|zstd/.test(encoded(p)) ? pass(`Served with ${encoded(p)}.`) : warn('The HTML is served uncompressed.'))],
  ['perf-cache-policy', 7, 'Cache headers', 'Send Cache-Control (and ETag or Last-Modified) on the HTML.', (p) => {
    const cc = p.headers['cache-control'];
    if (!cc && !p.headers['etag'] && !p.headers['last-modified']) return warn('No caching headers on the HTML.');
    return pass(cc ? `Cache-Control: ${cc}` : 'ETag/Last-Modified set.');
  }],
  ['perf-response-time', 7, 'Server response time', 'Speed up the server: cache rendered pages, use a CDN.', (p) => {
    if (p.ttfbMs > 1000) return fail(`The server took ${p.ttfbMs} ms to respond.`);
    return p.ttfbMs > 500 ? warn(`The server took ${p.ttfbMs} ms to respond.`) : pass(`${p.ttfbMs} ms.`);
  }],
  ['perf-asset-cache-policy', 6, 'Static assets cached', 'Serve CSS, JS, fonts and images with long Cache-Control max-age.', (p) => {
    if (!p.rendered) return na('Needs a browser render.');
    const assets = p.rendered.resources.filter((r) => ['script', 'stylesheet', 'image', 'font'].includes(r.type) && r.status === 200 && sameOrigin(r.url, p.url));
    if (!assets.length) return na('No same-site static assets.');
    const weak = assets.filter((r) => !/max-age=(\d{5,}|[1-9]\d{4})|immutable/.test(r.cacheControl ?? ''));
    return weak.length > assets.length / 2 ? warn(`${plural(weak.length, 'asset')} cached for less than a day.`, weak.map((r) => r.url)) : pass('Static assets have long cache lifetimes.');
  }],
  ['perf-asset-compression', 6, 'Assets compressed', 'Compress CSS and JavaScript with gzip or Brotli.', (p) => {
    if (!p.rendered) return na('Needs a browser render.');
    const text = p.rendered.resources.filter((r) => ['script', 'stylesheet'].includes(r.type) && r.status === 200 && r.bytes > 1400);
    if (!text.length) return na('No CSS or JavaScript files.');
    const raw = text.filter((r) => !r.encoding);
    return raw.length ? warn(`${plural(raw.length, 'CSS/JS file')} served uncompressed.`, raw.map((r) => r.url)) : pass('CSS and JavaScript are compressed.');
  }],
  ['perf-image-encoding', 6, 'Images efficiently encoded', 'Re-encode large JPEG/PNG images (or serve WebP/AVIF).', (p) => {
    if (!p.rendered) return na('Needs a browser render.');
    const imgs = p.rendered.resources.filter((r) => r.type === 'image' && r.status === 200);
    if (!imgs.length) return na('No images loaded.');
    const heavy = imgs.filter((r) => /jpe?g|png/.test(r.contentType) && r.bytes > 150 * 1024);
    if (heavy.length > 3) return fail(`${plural(heavy.length, 'JPEG/PNG image')} over 150 KB.`, heavy.map((r) => `${kb(r.bytes)} ${r.url}`));
    return heavy.length ? warn(`${plural(heavy.length, 'JPEG/PNG image')} over 150 KB.`, heavy.map((r) => `${kb(r.bytes)} ${r.url}`)) : pass('Images are reasonably encoded.');
  }],
  ['perf-brotli', 5, 'Brotli compression', 'Enable Brotli (br) on the server or CDN; it is 15–20% smaller than gzip.', (p) => {
    const e = encoded(p);
    if (!e) return warn('No compression.');
    return e.includes('br') || e.includes('zstd') ? pass(`Served with ${e}.`) : warn(`Served with ${e}; Brotli is smaller.`);
  }],
  ['perf-http2', 5, 'Modern HTTP', 'Serve the site over HTTP/2 or HTTP/3 (most CDNs do by default).', (p) => {
    const alt = p.headers['alt-svc'] ?? '';
    if (alt) return pass(/h3/.test(alt) ? 'HTTP/3 advertised.' : 'Alternative protocols advertised.');
    return /cloudflare|vercel|netlify|fastly|cloudfront|akamai/i.test(`${p.headers['server'] ?? ''} ${p.headers['via'] ?? ''} ${p.headers['x-vercel-id'] ? 'vercel' : ''}`) ? pass('Served by a CDN with HTTP/2+.') : warn('No HTTP/2 or HTTP/3 signal from the server.');
  }],
  ['perf-js-file-size', 5, 'Inline JavaScript weight', 'Move large inline scripts into cached files, and trim what you ship.', (p) => {
    const bytes = p.$('script:not([src])').filter((_, el) => !/json/.test(p.$(el).attr('type') ?? '')).text().length;
    if (bytes > 150 * 1024) return fail(`${kb(bytes)} of inline JavaScript.`);
    return bytes > 50 * 1024 ? warn(`${kb(bytes)} of inline JavaScript.`) : pass(`${kb(bytes)} of inline JavaScript.`);
  }],
  ['perf-legacy-javascript', 5, 'No legacy polyfills', 'Drop polyfills modern browsers do not need (core-js, babel-polyfill, polyfill.io).', (p) => {
    const found = scripts(p).filter((s) => /polyfill|core-js|babel-polyfill|regenerator-runtime/i.test(s));
    return found.length ? warn('Legacy polyfills are loaded.', found) : pass('No legacy polyfills.');
  }],
  ['perf-minify-css', 5, 'CSS minified', 'Minify CSS in your build.', (p) => {
    const css = p.$('style').text();
    if (css.length < 2000) return na('Little inline CSS.');
    return (css.match(/\n/g) ?? []).length / css.length > 0.02 ? warn('Inline CSS looks unminified.') : na('Looks minified.');
  }],
  ['perf-minify-js', 5, 'JavaScript minified', 'Minify JavaScript in your build.', (p) => {
    const js = p.$('script:not([src])').filter((_, el) => !/json/.test(p.$(el).attr('type') ?? '')).text();
    if (js.length < 2000) return na('Little inline JavaScript.');
    return (js.match(/\n {2,}/g) ?? []).length / js.length > 0.01 ? warn('Inline JavaScript looks unminified.') : na('Looks minified.');
  }],
  ['perf-unused-js', 5, 'Unused JavaScript', 'Split bundles so each page loads only the code it uses.', () => na('Needs coverage data from a full browser profile.')],
  ['perf-duplicate-js', 4, 'No duplicate scripts', 'Load each script once.', (p) => {
    const s = scripts(p);
    const dup = s.filter((x, i) => s.indexOf(x) !== i);
    return dup.length ? warn('Scripts loaded more than once.', [...new Set(dup)]) : pass('No duplicate scripts.');
  }],
  ['perf-video-for-animations', 4, 'No animated GIFs', 'Replace animated GIFs with muted looping <video> (MP4/WebM).', (p) => {
    const gifs = p.$('img').map((_, el) => p.$(el).attr('src') ?? '').get().filter((s) => /\.gif(\?|$)/i.test(s));
    return gifs.length ? warn(`${plural(gifs.length, 'GIF')} on the page.`, gifs) : pass('No GIFs.');
  }],
  ['perf-source-maps', 2, 'No public source maps', 'Do not publish source maps in production (or restrict them).', (p) => (/sourceMappingURL=/.test(p.$('script:not([src])').text()) ? warn('Inline scripts reference source maps.') : pass('No source map references.'))],
]);

/* ---------------------------------------------------------------- security */

const H = (p: PageData, name: string) => p.headers[name] ?? null;

const SECRET_PATTERNS: [string, RegExp][] = [
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Stripe secret key', /\bsk_live_[0-9a-zA-Z]{20,}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ['Private key', /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/],
  ['OpenAI key', /\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b/],
];

export const SECURITY_RULES = category('security', [
  ['security-https', 10, 'Served over HTTPS', 'Install a TLS certificate and serve every page over https://.', (p) => (isHttps(p) ? pass('The page uses HTTPS.') : fail('The page is served over plain HTTP.'))],
  ['security-password-http', 10, 'Passwords over HTTPS', 'Serve every page with a password field over HTTPS.', (p) => (isHttps(p) || !p.$('input[type="password"]').length ? pass('No password field over HTTP.') : fail('A password field is served over plain HTTP.'))],
  ['security-leaked-secrets', 10, 'No exposed secrets', 'Remove the key from the page and rotate it immediately.', (p) => {
    const found = SECRET_PATTERNS.filter(([, re]) => re.test(p.html)).map(([n]) => n);
    return found.length ? fail(`Possible secrets in the page source: ${found.join(', ')}.`, found) : pass('No secrets found in the source.');
  }],
  ['security-cookie-flags', 10, 'Cookie security flags', 'Set Secure, HttpOnly and SameSite on cookies.', (p) => {
    const c = H(p, 'set-cookie');
    if (!c) return na('The page sets no cookies.');
    const cookies = c.split(/,(?=\s*[^;=\s]+=)/);
    const weak = cookies.filter((k) => !/;\s*secure/i.test(k) || !/;\s*samesite/i.test(k));
    return weak.length ? warn(`${plural(weak.length, 'cookie')} without Secure or SameSite.`, weak.map((k) => k.split('=')[0]!.trim())) : pass('Cookies carry Secure and SameSite.');
  }],
  ['security-https-redirect', 8, 'HTTP redirects to HTTPS', 'Redirect every http:// request to https:// with a 301.', (p) => {
    if (!isHttps(p)) return fail('The site is not on HTTPS.');
    const r = p.httpVersion;
    if (!r) return warn('The http:// version did not answer.');
    if (!r.finalUrl.startsWith('https://')) return fail('The http:// version does not redirect to HTTPS.');
    return [301, 308].includes(r.firstStatus) ? pass('http:// redirects permanently to https://.') : warn(`http:// redirects with HTTP ${r.firstStatus} instead of 301.`);
  }],
  ['security-mixed-content', 8, 'No mixed content', 'Load every image, script and stylesheet over https://.', (p) => {
    if (!isHttps(p)) return pass('Not an HTTPS page.');
    const active = p.$('script[src^="http:"], link[rel="stylesheet"][href^="http:"], iframe[src^="http:"]').map((_, el) => describe(p.$, el)).get();
    const passive = p.$('img[src^="http:"], video[src^="http:"], audio[src^="http:"], source[src^="http:"]').map((_, el) => describe(p.$, el)).get();
    if (active.length) return fail(`${plural(active.length, 'script/stylesheet')} loaded over HTTP.`, active);
    return passive.length ? warn(`${plural(passive.length, 'image or media file')} loaded over HTTP.`, passive) : pass('No mixed content.');
  }],
  ['security-ssl-expiry', 8, 'Certificate valid', 'Renew the TLS certificate (enable automatic renewal).', (p) => {
    if (!isHttps(p)) return fail('No HTTPS.');
    const s = p.ssl;
    if (!s || s.daysLeft === null) return s?.error ? warn(`Certificate check: ${s.error}.`) : na('The certificate could not be read.');
    if (s.daysLeft < 0) return fail('The certificate has expired.');
    if (s.error) return fail(`The certificate is not trusted: ${s.error}.`);
    return s.daysLeft < 14 ? warn(`The certificate expires in ${s.daysLeft} days.`) : pass(`Valid for ${s.daysLeft} more days.`);
  }],
  ['security-hsts', 6, 'HSTS header', 'Send Strict-Transport-Security: max-age=31536000; includeSubDomains.', (p) => {
    if (!isHttps(p)) return warn('Not on HTTPS.');
    const h = H(p, 'strict-transport-security');
    if (!h) return fail('No Strict-Transport-Security header.');
    const age = Number(/max-age=(\d+)/i.exec(h)?.[1] ?? 0);
    return age >= 15_552_000 ? pass(h) : warn(`HSTS max-age is ${age} seconds; use at least 6 months.`);
  }],
  ['security-csp-xss', 6, 'CSP blocks inline scripts', "Remove 'unsafe-inline' and 'unsafe-eval' from script-src (use nonces or hashes).", (p) => {
    const csp = H(p, 'content-security-policy');
    if (!csp) return na('No Content-Security-Policy.');
    const script = /script-src([^;]*)/i.exec(csp)?.[1] ?? /default-src([^;]*)/i.exec(csp)?.[1] ?? '';
    if (/'unsafe-inline'/.test(script) && !/'nonce-|'sha(256|384|512)-|'strict-dynamic'/.test(script)) return warn("script-src allows 'unsafe-inline'.");
    return /'unsafe-eval'/.test(script) ? warn("script-src allows 'unsafe-eval'.") : pass('script-src restricts inline scripts.');
  }],
  ['security-ssl-protocol', 6, 'TLS configuration', 'Serve TLS 1.2+ with a trusted certificate and HSTS.', (p) => {
    if (!isHttps(p)) return fail('No HTTPS.');
    if (p.ssl?.error) return fail(`TLS problem: ${p.ssl.error}.`);
    return H(p, 'strict-transport-security') ? pass('Trusted certificate with HSTS.') : warn('Trusted certificate, but no HSTS.');
  }],
  ['security-protocol-relative', 6, 'No protocol-relative URLs', 'Write resource URLs with https:// instead of //.', (p) => {
    const n = p.$('[src^="//"], link[href^="//"]').map((_, el) => describe(p.$, el)).get();
    return n.length ? warn(`${plural(n.length, 'protocol-relative resource URL')}.`, n) : pass('No protocol-relative resource URLs.');
  }],
  ['security-brand-impersonation', 6, 'Sign-in links honest', 'Point "Sign in with …" links at the real provider.', (p) => {
    const bad = p.$('a[href]').filter((_, el) => /sign in with (google|apple|microsoft|facebook)/i.test(p.$(el).text()) && !/google|apple|microsoft|facebook|live\.com/.test(p.$(el).attr('href') ?? '') && /^https?:/.test(p.$(el).attr('href') ?? '') && !sameOrigin(abs(p.$(el).attr('href'), p.url) ?? '', p.url)).length;
    return bad ? warn('A brand sign-in link points to an unrelated site.') : pass('Fine.');
  }],
  ['security-form-https', 5, 'Forms submit securely', 'Make every form action an https:// URL.', (p) => {
    const forms = p.$('form');
    if (!forms.length) return pass('No forms.');
    const insecure = forms.filter((_, el) => (p.$(el).attr('action') ?? '').startsWith('http:')).length;
    if (insecure) return fail(`${plural(insecure, 'form')} ${vb(insecure, 'submits', 'submit')} over HTTP.`);
    return !isHttps(p) ? warn('Forms on an HTTP page.') : pass('Forms submit over HTTPS.');
  }],
  ['security-x-frame-options', 5, 'Clickjacking protection', "Send X-Frame-Options: SAMEORIGIN or CSP frame-ancestors 'self'.", (p) => {
    const x = H(p, 'x-frame-options');
    const fa = /frame-ancestors/i.test(H(p, 'content-security-policy') ?? '');
    if (!x && !fa) return fail('No X-Frame-Options or frame-ancestors.');
    return fa || /deny|sameorigin/i.test(x ?? '') ? pass('Framing is restricted.') : warn(`X-Frame-Options: ${x}.`);
  }],
  ['security-csp', 4, 'Content-Security-Policy', 'Add a Content-Security-Policy header (start in report-only mode).', (p) => (H(p, 'content-security-policy') || H(p, 'content-security-policy-report-only') ? pass('A CSP is set.') : warn('No Content-Security-Policy header.'))],
  ['security-obfuscated-script', 4, 'No obfuscated scripts', 'Review and remove obfuscated inline code; it is a common sign of injected malware.', (p) => {
    const hits = p.$('script:not([src])').map((_, el) => p.$(el).text()).get().filter((s) => s.length > 2000 && /\b(eval|Function|atob)\s*\(/.test(s) && /[A-Za-z0-9+/=]{400,}/.test(s));
    return hits.length ? warn(`${plural(hits.length, 'obfuscated inline script')}.`) : pass('No obfuscated scripts.');
  }],
  ['security-x-content-type-options', 4, 'MIME sniffing blocked', 'Send X-Content-Type-Options: nosniff.', (p) => (/nosniff/i.test(H(p, 'x-content-type-options') ?? '') ? pass('nosniff is set.') : fail('No X-Content-Type-Options: nosniff header.'))],
  ['security-coop', 3, 'Cross-Origin-Opener-Policy', 'Send Cross-Origin-Opener-Policy: same-origin (or same-origin-allow-popups).', (p) => (H(p, 'cross-origin-opener-policy') ? pass(`COOP: ${H(p, 'cross-origin-opener-policy')}`) : warn('No Cross-Origin-Opener-Policy header.'))],
  ['security-external-links', 3, 'Safe new-tab links', 'Add rel="noopener" to external links that open in a new tab.', (p) => {
    const bad = p.$('a[target="_blank"][href^="http"]').filter((_, el) => !sameOrigin(p.$(el).attr('href') ?? '', p.url) && !/noopener|noreferrer/.test(p.$(el).attr('rel') ?? '')).map((_, el) => p.$(el).attr('href') ?? '').get();
    return bad.length ? warn(`${plural(bad.length, 'new-tab link')} without rel="noopener".`, bad) : pass('New-tab links are safe.');
  }],
  ['security-info-disclosure', 3, 'Server version hidden', 'Hide software versions in Server and X-Powered-By headers.', (p) => {
    const d = [H(p, 'server'), H(p, 'x-powered-by'), H(p, 'x-aspnet-version')].filter((v): v is string => Boolean(v && /\d/.test(v)));
    return d.length ? warn(`Headers reveal software versions: ${d.join(', ')}.`) : pass('No version numbers in headers.');
  }],
  ['security-sri', 3, 'Subresource integrity', 'Add integrity="sha384-…" to scripts and stylesheets loaded from CDNs.', (p) => {
    const ext = p.$('script[src^="http"], link[rel="stylesheet"][href^="http"]').filter((_, el) => !sameOrigin(p.$(el).attr('src') ?? p.$(el).attr('href') ?? '', p.url));
    if (!ext.length) return pass('No third-party scripts or stylesheets.');
    const missing = ext.filter((_, el) => !p.$(el).attr('integrity')).length;
    return missing === ext.length ? warn(`${plural(missing, 'third-party file')} without integrity hashes.`) : pass('Third-party files use integrity hashes.');
  }],
  ['security-paste-blocking', 2, 'Pasting allowed', 'Let people paste into fields (especially passwords).', (p) => (p.$('input[onpaste*="return false"], input[onpaste*="preventDefault"]').length ? fail('A field blocks pasting.') : pass('Pasting is allowed.'))],
  ['security-permissions-policy', 2, 'Permissions-Policy', 'Send a Permissions-Policy header that turns off features you do not use (camera, geolocation…).', (p) => (H(p, 'permissions-policy') || H(p, 'feature-policy') ? pass('Permissions-Policy set.') : warn('No Permissions-Policy header.'))],
  ['security-referrer-policy', 2, 'Referrer-Policy', 'Send Referrer-Policy: strict-origin-when-cross-origin.', (p) => (H(p, 'referrer-policy') || p.$('meta[name="referrer"]').length ? pass('Referrer-Policy set.') : warn('No Referrer-Policy.'))],
  ['security-trusted-types', 2, 'Trusted Types', "Add require-trusted-types-for 'script' to the CSP when your scripts support it.", (p) => {
    const csp = H(p, 'content-security-policy');
    if (!csp) return na('No CSP.');
    return /require-trusted-types-for/.test(csp) ? pass('Trusted Types required.') : warn('The CSP does not require Trusted Types.');
  }],
]);

/* ---------------------------------------------------------------- redirects */

export const REDIRECT_RULES = category('redirect', [
  ['redirect-broken', 15, 'Redirect lands on a page', 'Point the redirect at a live page.', (p) => (!p.redirects.length ? na('The URL did not redirect.') : p.status >= 400 ? fail(`The redirect ends at HTTP ${p.status}.`) : pass(`Redirects to a live page (${p.url}).`))],
  ['redirect-loop', 15, 'No redirect loop', 'Break the redirect loop.', (p) => (!p.redirects.length ? na('The URL did not redirect.') : pass('No loop.'))],
  ['redirect-meta-refresh', 15, 'No meta refresh', 'Replace <meta http-equiv="refresh"> with a server-side 301 redirect.', (p) => {
    const m = p.$('meta[http-equiv="refresh" i]');
    if (!m.length) return pass('No meta refresh.');
    return /url=/i.test(m.attr('content') ?? '') ? fail('A meta refresh redirects visitors.') : warn('A meta refresh reloads the page.');
  }],
  ['redirect-javascript', 12, 'No JavaScript redirect', 'Redirect on the server (301) rather than with window.location.', (p) => (/(?:window\.|document\.|top\.)?location(?:\.href)?\s*=\s*['"`]|location\.replace\s*\(/.test(p.$('script:not([src])').text()) ? warn('An inline script changes the location.') : pass('No JavaScript redirect.'))],
  ['redirect-type', 12, 'Permanent redirects', 'Use 301 or 308 for permanent moves.', (p) => {
    if (!p.redirects.length) return na('The URL did not redirect.');
    const temp = p.redirects.filter((h) => [302, 303, 307].includes(h.status));
    return temp.length ? warn(`${plural(temp.length, 'temporary redirect')} (${temp.map((h) => h.status).join(', ')}).`) : pass('Permanent redirects.');
  }],
  ['redirect-resource-broken', 12, 'Resources not redirected to errors', 'Update resource URLs that redirect to errors.', (p) => {
    if (!p.rendered) return na('Needs a browser render.');
    const bad = p.rendered.resources.filter((r) => r.redirected && r.status >= 400);
    return bad.length ? fail(`${plural(bad.length, 'resource')} ${vb(bad.length, 'redirects', 'redirect')} to an error.`, bad.map((r) => r.url)) : pass('No broken resource redirects.');
  }],
  ['redirect-resource-loop', 12, 'No resource redirect loops', 'Fix looping resource redirects.', (p) => (p.rendered ? pass('No resource redirect loops.') : na('Needs a browser render.'))],
  ['redirect-http-refresh', 10, 'No Refresh header', 'Use a 301 status instead of the Refresh header.', (p) => (p.headers['refresh'] ? fail(`Refresh header: ${p.headers['refresh']}`) : pass('No Refresh header.'))],
  ['redirect-resource', 10, 'Resources requested directly', 'Update scripts, styles and images to their final URLs.', (p) => {
    if (!p.rendered) return na('Needs a browser render.');
    const r = p.rendered.resources.filter((x) => x.redirected);
    return r.length ? warn(`${plural(r.length, 'resource')} ${vb(r.length, 'loads', 'load')} through a redirect.`, r.map((x) => x.url)) : pass('No resource redirects.');
  }],
  ['redirect-case-normalization', 8, 'Lower-case URL', 'Use lower-case URLs and canonicals.', (p) => {
    const c = abs(p.$('link[rel~="canonical" i]').attr('href'), p.url);
    if (!c) return pass('No canonical to compare.');
    return /[A-Z]/.test(new URL(c).pathname) ? warn('The canonical path contains capitals.') : pass('Lower-case canonical.');
  }],
  ['redirect-resource-chain', 8, 'No resource redirect chains', 'Point resources at their final URL.', () => na('Needs per-resource redirect chains.')],
]);

/* ---------------------------------------------------------------- URL */

const URL_STOP = new Set('a an and are as at be but by for from in is it of on or that the this to was with'.split(' '));
const slugWords = (u: URL) => u.pathname.split('/').filter(Boolean).pop()?.replace(/\.[a-z0-9]+$/i, '').split(/[-_]+/).filter(Boolean) ?? [];

export const URL_RULES = category('url', [
  ['url-slug-keywords', 15, 'Descriptive URL slug', 'Use a short slug of real words from the topic (/blue-running-shoes), not IDs or parameters.', (p) => {
    const u = new URL(p.url);
    if (isHomepage(p.url)) return pass('Homepage.');
    if (/[?&](id|p|page_id|pid)=\d+/i.test(u.search) || /\/\d+\/?$/.test(u.pathname)) return fail('The URL is an ID, not words.');
    const ws = slugWords(u).map((w) => w.toLowerCase());
    const t = `${p.$('title').text()} ${p.r$('h1').first().text()}`.toLowerCase();
    if (!ws.length) return warn('The URL has no slug words.');
    return ws.some((w) => w.length > 2 && t.includes(w)) ? pass(`Slug words: ${ws.join(' ')}`) : warn('No slug word appears in the title or H1.');
  }],
  ['url-stop-words', 10, 'No stop words in slug', 'Drop filler words (the, and, of…) from the slug.', (p) => {
    const s = slugWords(new URL(p.url)).filter((w) => URL_STOP.has(w.toLowerCase()));
    return s.length ? warn(`Stop words in the slug: ${s.join(', ')}.`) : pass('No stop words.');
  }],
  ['url-session-ids', 7, 'No session IDs', 'Keep session IDs in cookies, not URLs.', (p) => (/[?&;](sid|sessionid|jsessionid|phpsessid|session_id|aspsessionid)=/i.test(p.url) ? fail('The URL carries a session ID.') : pass('No session ID.'))],
  ['url-spaces', 6, 'No spaces', 'Replace spaces with hyphens.', (p) => (/%20|\s|\+/.test(new URL(p.url).pathname) ? fail('The URL contains spaces.') : pass('No spaces.'))],
  ['url-double-slash', 5, 'No double slashes', 'Remove the double slash from the path.', (p) => (new URL(p.url).pathname.includes('//') ? fail('The path contains //.') : pass('No double slashes.'))],
  ['url-length', 5, 'Short URL', 'Keep URLs under 75 characters.', (p) => {
    const n = p.url.length;
    if (n <= 75) return pass(`${n} characters.`);
    return n <= 200 ? warn(`${n} characters.`) : fail(`${n} characters.`);
  }],
  ['url-parameters', 5, 'Few URL parameters', 'Use clean paths instead of query parameters for indexable pages.', (p) => {
    const n = [...new URL(p.url).searchParams.keys()].length;
    if (!n) return pass('No parameters.');
    return n > 3 ? fail(`${n} query parameters.`) : warn(`${plural(n, 'query parameter')}.`);
  }],
  ['url-tracking-params', 5, 'No tracking parameters', 'Strip utm_ and click-ID parameters from internal links and canonicals.', (p) => {
    const t = [...new URL(p.url).searchParams.keys()].filter((k) => /^(utm_|gclid|fbclid|msclkid|mc_cid|mc_eid|_ga)/i.test(k));
    return t.length ? warn(`Tracking parameters: ${t.join(', ')}.`) : pass('No tracking parameters.');
  }],
  ['url-uppercase', 5, 'Lower-case URL', 'Use lower-case URLs and redirect mixed-case ones.', (p) => (/[A-Z]/.test(new URL(p.url).pathname) ? warn('The path contains capital letters.') : pass('Lower-case.'))],
  ['url-http-https-duplicate', 4, 'HTTPS canonical', 'Canonicalise to https:// so http and https versions do not compete.', (p) => {
    const c = p.$('link[rel~="canonical" i]').attr('href');
    if (!c?.trim()) return pass('No canonical.');
    return isHttps(p) && /^http:/i.test(c) ? warn('The canonical uses http://.') : pass('Canonical protocol matches.');
  }],
  ['url-internal-search', 4, 'Not an internal search page', 'Keep internal search result pages out of the index (noindex or robots.txt).', (p) => {
    const u = new URL(p.url);
    return /\/search\b/i.test(u.pathname) && /[?&](q|s|query|search)=/i.test(u.search) ? warn('This looks like an internal search results page.') : pass('Not a search page.');
  }],
  ['url-non-ascii', 4, 'ASCII URL', 'Prefer ASCII characters in URLs.', (p) => (/%[89A-F][0-9A-F]/i.test(new URL(p.url).pathname) ? warn('The URL contains non-ASCII characters.') : pass('ASCII only.'))],
  ['url-repetitive-path', 4, 'No repeated folders', 'Remove repeated path segments (/blog/blog/).', (p) => {
    const seg = new URL(p.url).pathname.split('/').filter(Boolean);
    const dup = seg.filter((s, i) => seg.indexOf(s) !== i);
    return dup.length ? fail(`Repeated path segment: ${dup[0]}.`) : pass('No repeated segments.');
  }],
  ['url-underscores', 4, 'Hyphens, not underscores', 'Separate words with hyphens; Google does not split on underscores.', (p) => {
    const path = new URL(p.url).pathname;
    if (path === '/') return pass('Homepage.');
    return path.includes('_') ? warn('The path uses underscores.') : pass('Hyphens or single words.');
  }],
]);

