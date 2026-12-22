import { FetchError, safeFetch, type NetworkPolicy, type SafeFetchResult } from '../crawler/safe-fetch.js';

export interface UrlCheckResult {
  url: string;
  statusCode: number | null; // first response (3xx when redirected)
  finalStatus: number | null;
  finalUrl: string | null;
  redirectChain: { url: string; status: number }[];
  contentType: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

/** HEAD-first status checks with a GET fallback, a concurrency limit, and one result per URL. */
export class UrlChecker {
  private readonly cache = new Map<string, Promise<UrlCheckResult>>();
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(
    private readonly opts: { userAgent: string; timeoutMs: number; concurrency: number; maxRedirects: number; policy?: NetworkPolicy },
  ) {}

  check(url: string): Promise<UrlCheckResult> {
    let p = this.cache.get(url);
    if (!p) {
      p = this.limited(() => this.run(url));
      this.cache.set(url, p);
    }
    return p;
  }

  private async limited<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.opts.concurrency) await new Promise<void>((r) => this.waiting.push(r));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }

  private fetch(url: string, method: 'HEAD' | 'GET') {
    return safeFetch(url, {
      userAgent: this.opts.userAgent,
      method,
      timeoutMs: this.opts.timeoutMs,
      maxBytes: 2 * 1024 * 1024,
      maxRedirects: this.opts.maxRedirects,
      accept: '*/*',
      policy: this.opts.policy,
    });
  }

  private async run(url: string): Promise<UrlCheckResult> {
    let res: SafeFetchResult | null = null;
    try {
      res = await this.fetch(url, 'HEAD');
      // Many servers mishandle HEAD: retry with GET when HEAD is refused or errors.
      if ([400, 403, 404, 405, 406, 429, 500, 501, 502, 503].includes(res.status)) res = await this.fetch(url, 'GET');
      return toResult(url, res);
    } catch (err) {
      if (!res) {
        try {
          return toResult(url, await this.fetch(url, 'GET'));
        } catch (err2) {
          return fromError(url, err2);
        }
      }
      return fromError(url, err);
    }
  }
}

function toResult(url: string, res: SafeFetchResult): UrlCheckResult {
  return {
    url,
    statusCode: res.hops[0]?.status ?? res.status,
    finalStatus: res.status,
    finalUrl: res.finalUrl,
    redirectChain: res.hops,
    contentType: res.contentType || null,
    errorCode: null,
    errorMessage: null,
  };
}

function fromError(url: string, err: unknown): UrlCheckResult {
  const fe = err instanceof FetchError ? err : new FetchError('NETWORK', (err as Error).message);
  const code = fe.code === 'REDIRECT_LIMIT' && fe.details?.loop ? 'REDIRECT_LOOP' : fe.code;
  // A file bigger than our cap still answered: not broken.
  return {
    url,
    statusCode: fe.details?.hops?.[0]?.status ?? null,
    finalStatus: fe.code === 'TOO_LARGE' ? 200 : null,
    finalUrl: fe.details?.location ?? null,
    redirectChain: fe.details?.hops ?? [],
    contentType: null,
    errorCode: code,
    errorMessage: fe.message.slice(0, 300),
  };
}
