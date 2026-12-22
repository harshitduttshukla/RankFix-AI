const TRACKING_PARAMS = /^(utm_[a-z]+|gclid|fbclid|msclkid|mc_[a-z]+|_ga)$/i;

/**
 * Audit URL identity: lowercase host, no fragment, no tracking params, sorted query. Unlike normalizePageUrl it
 * keeps the trailing slash and double slashes: to a server `/a` and `/a/` are different URLs (one usually redirects
 * to the other), and the audit has to see both to report sitemap entries and links that point at the redirect.
 */
export function normalizeAuditUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  url.hash = '';
  url.hostname = url.hostname.toLowerCase();
  if ((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80')) url.port = '';
  const params = [...url.searchParams.entries()].filter(([k]) => !TRACKING_PARAMS.test(k)).sort(([a], [b]) => a.localeCompare(b));
  url.search = params.length ? `?${new URLSearchParams(params).toString()}` : '';
  return `${url.protocol}//${url.host}${url.pathname}${url.search}`;
}

/** Groups URLs that are probably one "infinite space" (calendars, filters): numbers → {n}, query values dropped. */
export function urlPattern(url: string): string {
  try {
    const u = new URL(url);
    const keys = [...new Set([...u.searchParams.keys()])].sort().join('&');
    return `${u.host}${u.pathname.replace(/\d+/g, '{n}')}${keys ? `?${keys}` : ''}`;
  } catch {
    return url;
  }
}

export const pathOf = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}`;
  } catch {
    return url;
  }
};
