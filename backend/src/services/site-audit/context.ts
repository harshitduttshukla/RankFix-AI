import { AUDIT_THRESHOLDS, type AuditThresholds } from './audit.config.js';
import { normalizeAuditUrl } from './audit-url.js';
import type { AuditContext, BlockedReason, HtmlFacts, LinkFact, PageBucket, SiteFacts, UrlFact } from './types.js';

const BROKEN_ERRORS = new Set(['TIMEOUT', 'DNS', 'NETWORK', 'REDIRECT_LOOP', 'REDIRECT_LIMIT', 'SSRF_BLOCKED', 'TOO_LARGE', 'INVALID_URL']);

/** Builds the read-only view the checks run on: page set, redirect resolution, link graph, click depth. Pure. */
export function buildContext(site: SiteFacts, urlList: Iterable<UrlFact>, links: LinkFact[], t: AuditThresholds = AUDIT_THRESHOLDS): AuditContext {
  const urls = new Map<string, UrlFact>();
  for (const u of urlList) urls.set(u.url, u);

  const pages = [...urls.values()].filter(
    (u): u is UrlFact & { html: HtmlFacts } =>
      u.kind === 'page' && u.html !== null && u.redirectChain.length === 0 && u.statusCode !== null && u.statusCode >= 200 && u.statusCode < 300,
  );

  const redirectTarget = new Map<string, string>();
  for (const u of urls.values()) {
    if (u.kind === 'page' && u.redirectChain.length && u.finalUrl) {
      const target = normalizeAuditUrl(u.finalUrl) ?? u.finalUrl;
      if (target !== u.url) redirectTarget.set(u.url, target);
    }
  }
  const resolve = (url: string) => {
    let cur = url;
    for (let i = 0; i < 10 && redirectTarget.has(cur); i++) cur = redirectTarget.get(cur)!;
    return cur;
  };

  const bySource = new Map<string, LinkFact[]>();
  const byTarget = new Map<string, LinkFact[]>();
  const incoming = new Map<string, Set<string>>();
  for (const l of links) {
    (byTarget.get(l.targetUrl) ?? byTarget.set(l.targetUrl, []).get(l.targetUrl)!).push(l);
    if (l.kind !== 'a' || !l.isInternal) continue;
    (bySource.get(l.sourceUrl) ?? bySource.set(l.sourceUrl, []).get(l.sourceUrl)!).push(l);
    const target = resolve(l.targetUrl);
    if (target === l.sourceUrl) continue;
    (incoming.get(target) ?? incoming.set(target, new Set()).get(target)!).add(l.sourceUrl);
  }

  // BFS from the homepage over followed internal links between crawled pages.
  const pageSet = new Set(pages.map((p) => p.url));
  const depth = new Map<string, number>();
  const home = resolve(site.homepage);
  if (pageSet.has(home)) {
    depth.set(home, 0);
    const queue = [home];
    while (queue.length) {
      const cur = queue.shift()!;
      const d = depth.get(cur)!;
      for (const l of bySource.get(cur) ?? []) {
        if (l.nofollow) continue;
        const next = resolve(l.targetUrl);
        if (!pageSet.has(next) || depth.has(next)) continue;
        depth.set(next, d + 1);
        queue.push(next);
      }
    }
  }

  const isCanonicalised = (p: UrlFact & { html: HtmlFacts }) => {
    const c = p.html.canonicals[0];
    if (!c) return false;
    const n = normalizeAuditUrl(c);
    return n !== null && n !== p.url && n !== normalizeAuditUrl(p.finalUrl ?? p.url);
  };

  const classify = (u: UrlFact): { bucket: PageBucket; reasons: BlockedReason[] } => {
    const reasons: BlockedReason[] = [];
    if (u.robotsBlocked) reasons.push('robots_txt');
    if (u.errorCode === 'ROBOTS_BLOCKED') return { bucket: 'blocked', reasons };
    const status = u.finalStatus ?? u.statusCode;
    if ((u.errorCode && BROKEN_ERRORS.has(u.errorCode)) || (status !== null && status >= 400) || status === null) return { bucket: 'broken', reasons };
    if (u.redirectChain.length) return { bucket: 'redirected', reasons };
    if (!u.isHtml) reasons.push('non_html');
    if (u.html) {
      if (u.html.metaNoindex) reasons.push('meta_robots');
      if (u.html.headerNoindex) reasons.push('x_robots_tag');
      if (isCanonicalised(u as UrlFact & { html: HtmlFacts })) reasons.push('canonicalised');
    }
    return { bucket: reasons.length ? 'blocked' : 'successful', reasons };
  };

  return {
    t,
    site,
    urls,
    links,
    pages,
    redirectTarget,
    incoming,
    depth,
    resolve,
    sourcesOf: (target) => byTarget.get(target) ?? [],
    classify,
    isCanonicalised,
  };
}
