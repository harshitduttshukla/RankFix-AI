import { gzipSync } from 'node:zlib';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { FixtureSite } from './fixture-server.js';

/** Deterministic filler text: `n` words, varied by `seed`. */
export const words = (n: number, seed = 'lorem') =>
  Array.from({ length: n }, (_, i) => `${seed}${['alpha', 'river', 'stone', 'cloud', 'maple', 'orbit', 'pixel', 'amber'][i % 8]}${i % 13}`).join(' ');

interface PageOpts {
  title?: string | string[] | null;
  meta?: string | string[] | null;
  h1?: string | string[] | null;
  canonical?: string | string[] | null;
  body?: string;
  head?: string;
  doctype?: boolean;
  lang?: string | null;
  charset?: boolean;
  viewport?: boolean;
  og?: boolean;
  jsonLd?: string | null;
}

/** A complete, healthy page unless options remove things. */
export function html(o: PageOpts = {}) {
  const arr = (v: string | string[] | null | undefined) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);
  const titles = o.title === undefined ? ['A healthy example page title for the audit fixture'] : arr(o.title);
  const metas = o.meta === undefined ? [`${'A healthy meta description that explains the page clearly and invites the click. '.repeat(2)}`.slice(0, 150)] : arr(o.meta);
  const h1s = o.h1 === undefined ? ['Example heading'] : arr(o.h1);
  return [
    o.doctype === false ? '' : '<!DOCTYPE html>',
    `<html${o.lang === null ? '' : ` lang="${o.lang ?? 'en'}"`}><head>`,
    o.charset === false ? '' : '<meta charset="utf-8">',
    o.viewport === false ? '' : '<meta name="viewport" content="width=device-width, initial-scale=1">',
    ...titles.map((t) => `<title>${t}</title>`),
    ...metas.map((m) => `<meta name="description" content="${m}">`),
    ...arr(o.canonical).map((c) => `<link rel="canonical" href="${c}">`),
    o.og === false ? '' : '<meta property="og:title" content="t"><meta property="og:description" content="d"><meta property="og:image" content="/img/ok.png"><meta name="twitter:card" content="summary">',
    o.jsonLd === null ? '' : `<script type="application/ld+json">${o.jsonLd ?? '{"@context":"https://schema.org","@type":"WebPage"}'}</script>`,
    '<link rel="icon" href="/favicon.ico">',
    o.head ?? '',
    '</head><body><main>',
    ...h1s.map((h) => `<h1>${h}</h1>`),
    o.body ?? `<p>${words(260, (titles[0] ?? 'untitled').replace(/\W+/g, '').slice(0, 12))}</p>`,
    '</main></body></html>',
  ].join('\n');
}

type Extra = { status?: number; headers?: Record<string, string>; gzip?: boolean; delayMs?: number; type?: string };

/** Route that gzips when asked (like a real server), unless gzip: false. */
export function route(body: string, extra: Extra = {}) {
  return (req: IncomingMessage, res: ServerResponse) => {
    const send = () => {
      const headers: Record<string, string> = { 'content-type': extra.type ?? 'text/html; charset=utf-8', ...extra.headers };
      const wantsGzip = extra.gzip !== false && /gzip/.test(String(req.headers['accept-encoding'] ?? ''));
      if (wantsGzip) headers['content-encoding'] = 'gzip';
      res.writeHead(extra.status ?? 200, headers).end(req.method === 'HEAD' ? undefined : wantsGzip ? gzipSync(body) : body);
    };
    if (extra.delayMs) setTimeout(send, extra.delayMs);
    else send();
  };
}

const redirect = (to: string, status = 301) => (_req: IncomingMessage, res: ServerResponse) => res.writeHead(status, { location: to }).end();

export const CATEGORIES = ['Travel', 'Food', 'Hotels', 'Events', 'Shopping'];
export const CITIES = ['Pune', 'Mumbai', 'Delhi', 'Goa', 'Jaipur'];

/**
 * shop.test: a small site with known problems. External links go to ext.test (same server, by Host header).
 * Returns the site and helpers; call registerShop(site) after site.start().
 */
export function registerShop(site: FixtureSite) {
  const u = (path: string) => site.url('shop.test', path);
  const ext = (path: string) => site.url('ext.test', path);
  const R = site.routes;
  const postTitle = 'Blog post | Shop';
  const nearText = words(300, 'near');
  const nearTextB = nearText.replace(/nearalpha0 /, 'different ').replace(/nearriver1 /, 'changed ');
  const exactText = words(280, 'exact');

  const homeLinks = [
    '/about', '/blog', '/products/widget', '/Products/Big_Widget', '/old-page', '/temp', '/chain-a', '/loop-a', '/missing', '/server-error',
    '/slow', '/timeout', '/near-dup-a', '/near-dup-b', '/exact-dup-a', '/exact-dup-b', '/canonical-dup', '/two-metas', '/no-doctype',
    '/uncompressed', '/thin', '/long-title', '/short', '/noindex-header', '/canonical-broken', '/multi-canonical', '/bad-jsonld',
    '/hreflang', '/many-links', '/no-title', '/directory', '/private/secret', '/files/guide.pdf',
  ];
  const homeBody = `<p>${words(250, 'home')}</p>
    <nav>${homeLinks.map((p) => `<a href="${p}">Go ${p}</a>`).join(' ')}</nav>
    <a href="/about" rel="nofollow">About (nofollow)</a>
    <a href="${ext('/ok')}">Good external</a> <a href="${ext('/gone')}">Dead external</a> <a href="${ext('/forbidden')}">Bot-blocked external</a>
    <img src="/img/ok.png" alt="Logo" width="10" height="10">
    <img src="/img/missing.png" alt="Missing" width="10" height="10">
    <img src="/img/ok.png?v=2">`;

  const handlers: Record<string, ReturnType<typeof route>> = {
    '/robots.txt': route(`User-agent: *\nDisallow: /private/\nSitemap: ${u('/sitemap.xml')}\n`, { type: 'text/plain' }),
    '/sitemap.xml': route(
      `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/in-sitemap-orphan', '/old-page', '/missing', '/noindex-header', '/canonical-dup', '/blog/post-1']
        .map((p) => `<url><loc>${u(p)}</loc></url>`)
        .join('')}</urlset>`,
      { type: 'application/xml' },
    ),
    '/favicon.ico': route('icon', { type: 'image/x-icon' }),
    '/img/ok.png': route('png', { type: 'image/png' }),
    '/files/guide.pdf': route('%PDF-1.4', { type: 'application/pdf' }),
    '/about': route(html({ title: 'About our shop: who we are and what we sell', canonical: u('/about'), body: `<p>${words(240, 'about')}</p><a href="/deep/1">Deeper</a> <a href="/">Home</a>` })),
    '/blog': route(
      html({
        title: 'The shop blog: guides, news and product stories',
        canonical: u('/blog'),
        head: `<link rel="next" href="${u('/blog?page=2')}">`,
        body: `<p>${words(220, 'blog')}</p>${Array.from({ length: 10 }, (_, i) => `<a href="/blog/post-${i + 1}">Post ${i + 1}</a>`).join(' ')}`,
      }),
    ),
    '/blog?page=2': route(html({ title: 'The shop blog, page two of our guides and stories', canonical: u('/blog?page=2'), body: `<p>${words(220, 'page2')}</p>` })),
    '/products/widget': route(html({ title: 'Widget: a small, sturdy widget for every desk', canonical: u('/products/widget'), body: `<p>${words(230, 'widget')}</p>` })),
    '/Products/Big_Widget': route(html({ title: 'Big widget: the large widget for bigger desks', body: `<p>${words(230, 'bigwidget')}</p>` })),
    '/old-page': redirect('/about'),
    '/temp': redirect('/blog', 302),
    '/chain-a': redirect('/chain-b'),
    '/chain-b': redirect('/contact'),
    '/contact': route(html({ title: 'Contact the shop team by email, phone or chat', canonical: u('/contact') })),
    '/loop-a': redirect('/loop-b'),
    '/loop-b': redirect('/loop-a'),
    '/server-error': route('<h1>Oops</h1>', { status: 500 }),
    '/slow': route(html({ title: 'A slow page that takes a while to answer requests', canonical: u('/slow') }), { delayMs: 3100 }), // over slowLoadMs (3 s)
    '/timeout': route(html(), { delayMs: 5000 }),
    '/near-dup-a': route(html({ title: 'Near duplicate article A about the same topic', canonical: u('/near-dup-a'), body: `<p>${nearText}</p>` })),
    '/near-dup-b': route(html({ title: 'Near duplicate article B about the same topic', canonical: u('/near-dup-b'), body: `<p>${nearTextB}</p>` })),
    '/exact-dup-a': route(html({ title: 'Exact duplicate A: identical body text to page B', canonical: u('/exact-dup-a'), body: `<p>${exactText}</p>` })),
    '/exact-dup-b': route(html({ title: 'Exact duplicate B: identical body text to page A', canonical: u('/exact-dup-b'), body: `<p>${exactText}</p>` })),
    '/canonical-dup': route(html({ title: 'Exact duplicate A: identical body text to page B', canonical: u('/exact-dup-a'), body: `<p>${exactText}</p>` })),
    '/two-metas': route(html({ title: ['First title of a page with two title tags', 'Second title tag'], meta: ['First description that is long enough to pass the minimum length check easily.', 'Second description'] })),
    '/no-doctype': route(html({ title: 'A page without a doctype, charset or viewport tag', doctype: false, charset: false, viewport: false, lang: null }), { headers: { 'content-type': 'text/html' } }),
    '/uncompressed': route(html({ title: 'A page served without any gzip or brotli compression', canonical: u('/uncompressed') }), { gzip: false }),
    '/thin': route(html({ title: 'Thin page with almost no content on it at all', meta: null, h1: null, canonical: null, body: `<p>${words(50, 'thin')}</p>` })),
    '/long-title': route(html({ title: 'This page title is far too long for Google search results and will certainly be cut off', meta: 'x'.repeat(200), canonical: u('/long-title') })),
    '/short': route(html({ title: 'Hi', meta: 'Too short.', canonical: u('/short') })),
    '/noindex-header': route(html({ title: 'A page blocked from the index by an HTTP header', canonical: u('/noindex-header') }), { headers: { 'x-robots-tag': 'noindex' } }),
    '/canonical-broken': route(html({ title: 'Page whose canonical tag points at a missing page', canonical: u('/missing') })),
    '/multi-canonical': route(html({ title: 'Page that declares two different canonical tags', canonical: [u('/multi-canonical'), u('/about')] })),
    '/bad-jsonld': route(html({ title: 'Page with a broken JSON-LD structured data block', canonical: u('/bad-jsonld'), jsonLd: '{"@type": "Article",}' })),
    '/hreflang': route(html({ title: 'Page with broken hreflang language annotations', canonical: u('/hreflang'), head: `<link rel="alternate" hreflang="english" href="${u('/about')}"><link rel="alternate" hreflang="de" href="${u('/contact')}">` })),
    '/many-links': route(html({ title: 'A page with more than three hundred links on it', canonical: u('/many-links'), body: `<p>${words(220, 'links')}</p>${Array.from({ length: 310 }, (_, i) => `<a href="/about?ref=${i}#x">l${i}</a>`).join('')}` })),
    '/private/secret': route(html({ title: 'A private page that robots.txt disallows for bots', canonical: u('/private/secret') })),
    '/no-title': route(html({ title: null, canonical: u('/no-title') })),
    '/in-sitemap-orphan': route(html({ title: 'An orphan page that only the sitemap knows about', canonical: u('/in-sitemap-orphan') })),
    '/directory': route(
      html({
        title: 'Directory of listings by category and by city',
        canonical: u('/directory'),
        body: `<p>${words(220, 'dir')}</p>${CATEGORIES.flatMap((c) => CITIES.map((city) => `<a href="/listing?category=${c}&q=${city}">${c} in ${city}</a>`)).join(' ')}`,
      }),
    ),
    '/listing': ((req: IncomingMessage, res: ServerResponse) => {
      const q = new URL(req.url ?? '/', 'http://x').searchParams;
      return route(html({ title: `Listings: ${q.get('category')} in ${q.get('q')}`, head: '<meta name="robots" content="noindex, follow">', body: `<p>${words(60, 'listing')}</p>` }))(req, res);
    }) as ReturnType<typeof route>,
  };
  for (let i = 1; i <= 10; i++) handlers[`/blog/post-${i}`] = route(html({ title: postTitle, canonical: u(`/blog/post-${i}`), body: `<p>${words(240, `post${i}x`)}</p><a href="/blog">Back to blog</a>` }));
  for (let i = 1; i <= 6; i++) {
    handlers[`/deep/${i}`] = route(html({ title: `Deep page number ${i} in a long chain of pages`, canonical: u(`/deep/${i}`), body: `<p>${words(220, `deep${i}`)}</p>${i < 6 ? `<a href="/deep/${i + 1}">Next</a>` : ''}` }));
  }

  // Host-aware dispatcher: ext.test serves external URLs, www.shop.test answers without redirecting.
  for (const [path, h] of Object.entries(handlers)) {
    R.set(path, (req, res) => {
      const host = String(req.headers.host ?? '').split(':')[0];
      if (host === 'ext.test') return externalRoute(req, res);
      return h(req, res);
    });
  }
  const home = route(html({ title: 'Shop home: widgets, guides and friendly support', canonical: u('/'), body: homeBody }));
  R.set('/', (req, res) => home(req, res));
  for (const p of ['/ok', '/gone', '/forbidden']) R.set(p, externalRoute);

  return { u, ext };
}

function externalRoute(req: IncomingMessage, res: ServerResponse) {
  const path = (req.url ?? '/').split('?')[0];
  if (path === '/ok') return res.writeHead(200, { 'content-type': 'text/html' }).end('ok');
  if (path === '/forbidden') return res.writeHead(403).end();
  return res.writeHead(404).end();
}
