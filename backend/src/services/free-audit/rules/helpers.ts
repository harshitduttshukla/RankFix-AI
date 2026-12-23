import type { CheerioAPI } from 'cheerio';
import type { CategoryId, Outcome, PageData, Rule } from '../types.js';

export const pass = (m: string): Outcome => ({ s: 'pass', m });
export const warn = (m: string, items?: string[]): Outcome => ({ s: 'warn', m, items: items?.slice(0, 20) });
export const fail = (m: string, items?: string[]): Outcome => ({ s: 'fail', m, items: items?.slice(0, 20) });
export const na = (m: string): Outcome => ({ s: 'na', m });

/** Declares the rules of one category. */
export function category(cat: CategoryId, rules: [id: string, weight: number, name: string, fix: string, run: (p: PageData) => Outcome][]): Rule[] {
  return rules.map(([id, weight, name, fix, run]) => ({ id, cat, weight, name, fix, run }));
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** Verb agreeing with a count: vb(1, 'is', 'are') → 'is'. */
export const vb = (n: number, one: string, many: string) => (n === 1 ? one : many);

const NON_CONTENT = 'script, style, noscript, template, svg, iframe, object, embed';

/** Text a visitor can read in the body, whitespace collapsed. */
export function visibleText($: CheerioAPI): string {
  const body = $('body').clone();
  body.find(NON_CONTENT).remove();
  body.find('[hidden], [aria-hidden="true"]').remove();
  return body.text().replace(/\s+/g, ' ').trim();
}

/** The page's main content: <main>/<article>/[role=main], else the body without navigation and chrome. */
export function mainText($: CheerioAPI): string {
  const main = $('main, [role="main"]').first().length ? $('main, [role="main"]').first() : $('article').first();
  const root = (main.length ? main : $('body')).clone();
  root.find(NON_CONTENT).remove();
  if (!main.length) root.find('nav, header, footer, aside, [role="navigation"], [role="banner"], [role="contentinfo"]').remove();
  return root.text().replace(/\s+/g, ' ').trim();
}

export const words = (text: string) => (text ? text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)) : []);

export function abs(href: string | undefined, base: string): string | null {
  if (!href) return null;
  try {
    return new URL(href.trim(), base).toString();
  } catch {
    return null;
  }
}

export const isHttps = (p: PageData) => p.url.startsWith('https://');
export const sameOrigin = (a: string, b: string) => {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
};
export const isHomepage = (url: string) => {
  try {
    const u = new URL(url);
    return (u.pathname === '/' || u.pathname === '') && !u.search;
  } catch {
    return false;
  }
};

/** Normalises a URL for comparison: no hash, no trailing slash, lower-case host. */
export function normUrl(u: string | null | undefined): string {
  if (!u) return '';
  try {
    const x = new URL(u);
    x.hash = '';
    return `${x.protocol}//${x.host.toLowerCase()}${x.pathname.replace(/\/+$/, '')}${x.search}`;
  } catch {
    return u;
  }
}

export const describe = ($: CheerioAPI, el: Parameters<CheerioAPI>[0]) => {
  const e = $(el);
  const tag = (e.prop('tagName') as string | undefined)?.toLowerCase() ?? 'element';
  const id = e.attr('id');
  const cls = e.attr('class')?.trim().split(/\s+/)[0];
  const src = e.attr('src') ?? e.attr('href');
  return `<${tag}${id ? `#${id}` : ''}${cls ? `.${cls}` : ''}>${src ? ` ${src.slice(0, 120)}` : ''}`;
};

/* ------------------------------------------------------------ structured data */

export interface JsonLd {
  scripts: number;
  errors: string[];
  nodes: Record<string, unknown>[];
}

export function jsonLd($: CheerioAPI): JsonLd {
  const nodes: Record<string, unknown>[] = [];
  const errors: string[] = [];
  const scripts = $('script[type="application/ld+json"]');
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (Array.isArray(o['@graph'])) (o['@graph'] as unknown[]).forEach(walk);
    if (o['@type']) nodes.push(o);
  };
  scripts.each((i, el) => {
    const raw = $(el).html()?.trim() ?? '';
    if (!raw) return void errors.push(`Block ${i + 1} is empty`);
    try {
      walk(JSON.parse(raw));
    } catch (e) {
      errors.push(`Block ${i + 1}: ${(e as Error).message.slice(0, 120)}`);
    }
  });
  return { scripts: scripts.length, errors, nodes };
}

export const typesOf = (n: Record<string, unknown>): string[] => {
  const t = n['@type'];
  return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === 'string').map((x) => x.replace(/^https?:\/\/schema\.org\//, ''));
};

export const nodesOfType = (ld: JsonLd, ...types: string[]) => ld.nodes.filter((n) => typesOf(n).some((t) => types.includes(t)));

/* ------------------------------------------------------------ text measures */

/** Approximate rendered width in px of Arial text, as Google's result titles (20px) and snippets (14px) use. */
const WIDTHS: [RegExp, number][] = [
  [/[ijl|!.,:;'`]/, 0.28],
  [/[ftrI\-()[\]{}/\\ ]/, 0.34],
  [/[mwMW]/, 0.86],
  [/[A-Z]/, 0.68],
  [/[0-9]/, 0.56],
];
export function pixelWidth(text: string, size: number): number {
  let w = 0;
  for (const ch of text) w += (WIDTHS.find(([re]) => re.test(ch))?.[1] ?? 0.53) * size;
  return Math.round(w);
}

const ENGLISH = new Set(['the', 'and', 'of', 'to', 'in', 'is', 'for', 'that', 'with', 'on', 'are', 'you', 'this', 'your', 'it', 'as', 'be', 'or', 'by', 'we']);
export const readsAsEnglish = (ws: string[]) => ws.length >= 50 && ws.filter((w) => ENGLISH.has(w.toLowerCase())).length / ws.length > 0.06;

export function syllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const m = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g);
  return Math.max(1, m?.length ?? 1);
}

/* ------------------------------------------------------------ robots */

/** Disallow rules for a user agent group (exact match, else *). */
export function robotsRules(robotsTxt: string, agent: string): { allow: string[]; disallow: string[]; explicit: boolean } {
  const groups: { agents: string[]; allow: string[]; disallow: string[] }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const line of robotsTxt.split(/\r?\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*(.*?)\s*(?:#.*)?$/i.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const val = m[2]!;
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) groups.push((cur = { agents: [], allow: [], disallow: [] }));
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === 'allow') cur.allow.push(val);
    if (key === 'disallow') cur.disallow.push(val);
  }
  const a = agent.toLowerCase();
  const exact = groups.filter((g) => g.agents.includes(a));
  const pick = exact.length ? exact : groups.filter((g) => g.agents.includes('*'));
  return { allow: pick.flatMap((g) => g.allow), disallow: pick.flatMap((g) => g.disallow).filter(Boolean), explicit: exact.length > 0 };
}

function matches(pattern: string, path: string): boolean {
  const re = new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')}`);
  return re.test(path);
}

export function robotsAllows(robotsTxt: string | null, agent: string, url: string): boolean {
  if (!robotsTxt) return true;
  let path = '/';
  try {
    const u = new URL(url);
    path = u.pathname + u.search;
  } catch {
    /* keep / */
  }
  const { allow, disallow } = robotsRules(robotsTxt, agent);
  const longest = (list: string[]) => Math.max(-1, ...list.filter((p) => matches(p, path)).map((p) => p.length));
  return longest(allow) >= longest(disallow);
}

/** The value of a robots directive set: meta robots/googlebot plus X-Robots-Tag. */
export function robotsDirectives(p: PageData): string[] {
  const meta = p.$('meta[name="robots" i], meta[name="googlebot" i]')
    .map((_, el) => p.$(el).attr('content') ?? '')
    .get();
  return [...meta, p.headers['x-robots-tag'] ?? '']
    .join(',')
    .toLowerCase()
    .split(/[,;]/)
    .map((d) => d.trim())
    .filter(Boolean);
}

export const isNoindex = (p: PageData) => robotsDirectives(p).some((d) => d === 'noindex' || d === 'none');
