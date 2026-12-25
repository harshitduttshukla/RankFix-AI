# RankFix AI

Improves **existing** website pages using Google Search Console evidence and the pages' crawled content. AI drafts changes, and a person approves each one before anything changes.
Design: [docs/DESIGN.md](docs/DESIGN.md) (original V1 design; the AI section predates the current OpenRouter provider, see [docs/PHASE5_AI.md](docs/PHASE5_AI.md)) · Audit: [docs/audits/full-project-audit.md](docs/audits/full-project-audit.md)

## Layout

- `backend/`: Express, TypeScript, Prisma (PostgreSQL), BullMQ workers (Redis)
- Frontend: Next.js app in a separate repository, [rankfix_Ai_frontend](https://github.com/harshitduttshukla/rankfix_Ai_frontend)
- `docker-compose.yml`: PostgreSQL (localhost:5433) and Redis (localhost:6380)

## Run locally

```bash
docker compose up -d                      # Postgres :5433 (dev + test db), Redis :6380

cd backend
cp .env.example .env                      # set JWT_ACCESS_SECRET, ENCRYPTION_KEY, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
                                          # AI (optional): OPENROUTER_API_KEY and AI_MODEL (an OpenRouter model ID)
npm install
npx prisma migrate dev
npm run dev                               # API on http://localhost:4000
npm run worker                            # background jobs (GSC sync, website crawl, opportunity detection, AI analysis), separate terminal
npx playwright install chromium           # once: browser for the JavaScript-rendering fallback
```

For the web app, run the frontend repository ([rankfix_Ai_frontend](https://github.com/harshitduttshukla/rankfix_Ai_frontend)) with `npm run dev`. It serves http://localhost:3100 and proxies `/api` to :4000.

The app starts without AI configured; analysis and drafting then return "not configured". Only the selected provider's key is needed.

## Tests

```bash
cd backend && npm test                    # Vitest + Supertest against the real test database (gsc_optimizer_test; tables are truncated)
```

## Status

- [x] Phase 1: Foundation (auth, organizations, projects, websites, tenant isolation)
- [x] Phase 2: Google Search Console (OAuth, properties, sync jobs, performance)
- [x] Phase 3: Website crawler (robots, sitemaps, SSRF-safe fetch, structured extraction, Playwright fallback, versions)
- [x] Phase 4: Opportunity engine (deterministic signals, scoring, evidence, background detection): [docs](docs/PHASE4_OPPORTUNITIES.md)
- [x] Phase 5: AI analysis, recommendations and validated drafts (OpenRouter via `AIProvider`, structured output, grounding checks, background jobs): [docs](docs/PHASE5_AI.md)
- [x] Phase 6: Human approval (recommendation review, page-version-bound proposals, stale detection, internal-corpus originality check, audit): [docs](docs/PHASE6_REVIEW.md), [originality](docs/ORIGINALITY.md)
- [x] Phase 7a: Apply-and-verify. The customer applies an approved change on their own site and clicks "I've applied this"; RankFix AI recrawls that one page, compares the field deterministically, and stores a pre-change Search Console baseline. **RankFix AI never writes to the website.**
- [ ] Phase 7b: Automated publishing (Site Update API / CMS integrations): not available
- [x] Phase 8: Measurement. Post-change Search Console metrics vs the stored baseline for verified changes, from stored data only (observational, never causal). Remapping a property keeps old data separate; disconnecting keeps synced data unless deletion is requested.
- [ ] Phase 9: Hardening and E2E
- [x] Site Audit, phase 1: technical SEO scan with 70 checks, health score, Pages Discovered, duplicate grouping, ignore pages, CSV export and lab speed test (see below). AI fixes, scheduled audits and email alerts come later.

## Site Audit

A crawl of one website that reports technical SEO problems (broken pages, redirects, duplicate titles, slow pages and so on), with a 0–100 health score. Open it from **Site Audit** in the sidebar. VIEWERs can read reports; EDITORs can start audits, change crawl settings and ignore pages.

### Run an audit locally

1. Start Postgres/Redis, the API and the frontend (separate repository) as in [Run locally](#run-locally).
2. Start the worker (`cd backend && npm run worker`). Audits run on the `site-audit` BullMQ queue, so nothing happens without it.
3. For the speed test, install Chromium once: `npx playwright install chromium`.
4. In the app, open **Site Audit**, choose a website and click **Run site audit**. To check one URL only, use **Audit one page**. **Crawl settings** stores per-website options: max pages, include/exclude patterns, robots.txt, desktop/mobile user agent, ignoring URL parameters and the speed sample.

To see a full report without a real website, run the fixture audit. It crawls a local test shop with many deliberate problems and prints the summary:

```bash
cd backend && AUDIT_PRINT=1 npx vitest run test/site-audit.test.ts -t "crawls the fixture"
```

The env vars are in `backend/.env.example`; all are optional:

| Variable | Default | Meaning |
|---|---|---|
| `AUDIT_USER_AGENT` | `RankFixBot/1.0` | User agent and robots.txt token for the audit crawler |
| `AUDIT_MAX_PAGES` | 500 | Upper limit for the per-website "max pages" setting |
| `AUDIT_MAX_URL_CHECKS` | 10000 | How many URLs one audit status-checks after the crawl: uncrawled internal pages first, then the site's images and files, then external links (most-linked first). The rest, and any not reached within 20 minutes, are reported as skipped |
| `AUDIT_CONCURRENCY` / `AUDIT_DELAY_MS` | 5 / 100 | Parallel requests and the pause between them |
| `AUDIT_REQUEST_TIMEOUT_MS` / `AUDIT_MAX_DURATION_MS` | 15 s / 45 min | Per request and per audit. An audit that hits the time limit ends as PARTIAL |
| `AUDIT_RENDER_JS` | false | Render each page with Playwright before checking it (slower) |
| `AUDIT_SPEED_MAX_SAMPLE` | 100 | Upper limit for how many pages the speed test measures |
| `PAGESPEED_API_KEY` | unset | When set, PageSpeed Insights also tests the homepage and the 10 slowest pages. Skipped quietly when unset |

The speed numbers are a **lab test**: headless Chromium with simulated network throttling, plus 4× CPU slowdown on mobile. They are not field data from real users.

### Where thresholds live

Every number a check compares against is in [`backend/src/services/site-audit/audit.config.ts`](backend/src/services/site-audit/audit.config.ts). This covers title and meta lengths, thin content, slow pages, click depth, the near-duplicate similarity (0.9), the parameter-pattern minimum (20 pages), SSL expiry warning days and so on. Score bands (`SCORE_BANDS`) and severity weights (`SCORE_WEIGHTS`) are in the same file. Change a value there and the next audit uses it.

### Matching Ubersuggest

Seven checks were compared URL by URL with an Ubersuggest Pro audit of the same live site (its CSV exports), and their rules follow Ubersuggest's (values marked `[Ubersuggest]` in `audit.config.ts`):

| Check | Rule |
|---|---|
| Title too long / too short | over 65 / under 30 characters, on indexable pages that are not page 2, 3 … of a list |
| No meta description | indexable pages without one |
| 4XX | internal pages, plus files linked with `<a href>`, that answer 4XX |
| Pages with broken links | one row per indexable page, listing its links to broken pages of the site |
| Poorly formatted URL | indexable page whose URL fails the characters, dynamic (query string) or keywords (no title word) check |
| Long loading time | HTML took over 3 s to load |

On that site the URL lists matched exactly for title too short (33/33) and 4XX (65/65), and every page Ubersuggest listed for the other checks was found, except pages beyond the crawl limit. Remaining differences were pages Ubersuggest never crawled, links Ubersuggest stops following at a redirect (we follow them to the 404), and load times measured at a different moment.

### Add a check

1. Create `backend/src/services/site-audit/checks/<name>.ts` and export `defineCheck(meta, run)` from `checks/helpers.ts`. `meta` has a unique `type`, category, severity, difficulty, impact, unit, label, passedLabel, explanation `{what, why, fix[]}`, the detail `columns`, and optionally `groupBy` for duplicate grouping. `run(ctx)` returns the affected items.
2. For a per-page check, use `perPage(ctx, (page) => details | null | { skip: reason })`. If the check can't decide for a page, return `{ skip }` instead of throwing. The page is then listed as "could not be checked", and a check that throws is recorded as ERROR without stopping the audit.
3. Add it to the list in `checks/index.ts`. A duplicate `type` throws when the module loads.
4. Add a passing and a failing case to `backend/test/site-audit-unit.test.ts`. The healthy-site fixture there already checks that a clean site passes it.

The UI, CSV export, score, comparison with the previous audit and ignore list all pick up the new check without further changes.

## Free SEO check (public, no account)

The landing page has a URL field that runs a one-page audit for anyone, without signing up. The report opens at `/free-audit/<id>`.

- **What it does:** 297 checks in 16 weighted categories (`backend/src/services/free-audit/`). The page is fetched directly and also loaded in Chromium at a 393×852 phone viewport with no throttling. That run gives LCP, CLS, FCP and TBT plus a screenshot.
- **Scores:** pass is 100, warning 50, fail 0, and checks that can't be measured are left out. A category score is the rule-weighted average; the overall score is the category-weighted average.
- **Caps:** noindex, robots.txt-blocked or error pages cap at 20, an empty page at 30, a thin page at 49 and a missing title at 69.
- **Where to tune it:** category weights are in `score.ts`; each rule's weight and thresholds are in `rules/*.ts`.
- **Lighthouse scores:** with `PAGESPEED_API_KEY` set they come from Google PageSpeed Insights (mobile). Without it they are estimated, and the report says so.
- **API:** `POST /api/public/free-audits {url}` → `{id, reused}`, `GET /api/public/free-audits/:id`, `GET /api/public/free-audits/:id/screenshot.jpg`. Jobs run on the `free-audit` queue in the worker.
- **Limits:** `FREE_AUDIT_PER_IP_HOUR` (10), `FREE_AUDIT_MAX_QUEUE` (100) and a 6-per-minute burst limit. The same URL within `FREE_AUDIT_CACHE_MINUTES` (10) returns the existing report. Private and loopback addresses are refused.
- **Try it from the command line:** the engine can run without the API. See `backend/test/free-audit.test.ts` for the pattern: `collectPage(url, {renderer})` then `buildReport(data)`.

## Deploy (backend on a server with PM2, frontend on Vercel)

The server needs Node.js 22.19 or newer, PM2 and Redis. Postgres is external (`DATABASE_URL`).

```bash
git clone https://github.com/harshitduttshukla/RankFix-AI.git rankfix && cd rankfix/backend
cp ../deploy/env.production.example .env        # fill in every value
npm ci
npx playwright install --with-deps chromium     # browser for crawls, audits and the free SEO check
npx prisma generate && npm run build
npx prisma migrate deploy
pm2 start ecosystem.config.cjs && pm2 save      # rankfix-api and rankfix-worker
```

Then:

1. **nginx:** put `deploy/nginx-api.conf` in front of the API, with your API domain and a Let's Encrypt certificate.
2. **Vercel:** deploy the frontend repository ([rankfix_Ai_frontend](https://github.com/harshitduttshukla/rankfix_Ai_frontend)). Set `API_URL=https://<api domain>` (the `/api` rewrite proxies to it) and `NEXT_PUBLIC_SITE_URL=https://<app domain>`.
3. **Google OAuth:** in Google Cloud Console, add `https://<app domain>/api/gsc/oauth/callback` as an authorised redirect URI.

To update: `git pull && cd backend && npm ci && npx prisma generate && npm run build && npx prisma migrate deploy && pm2 reload ecosystem.config.cjs`.

## Reverse proxy and client IPs

Rate limits (global, login/register, and per-project AI) key on `req.ip`. `req.ip` comes from `X-Forwarded-For` **only** when the request arrives from a peer listed in `TRUST_PROXY`:

| `TRUST_PROXY` | Use when |
|---|---|
| `loopback` (default) | The API is reached only through a proxy on the same host: the Next.js `/api` rewrite in development, or nginx/Caddy on the same machine |
| `1`, `2`, … | That many proxy hops always sit in front of the API (for example, a load balancer plus nginx) |
| `10.0.0.0/8,loopback` | Proxies at known addresses or subnets |
| `false` | No proxy: clients connect directly, and `X-Forwarded-For` is ignored |

`true` is rejected at startup, because it would let any client choose its own IP and bypass the limits.

For production:
- Don't expose the API port (4000) publicly. Only the reverse proxy should reach it, or the proxy settings above can't be relied on.
- The proxy must **append** the connecting client's address to `X-Forwarded-For` (nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`). Express uses the right-most untrusted entry, so values a client forges at the front are ignored.

## Logging

Request logs (pino-http) redact request `Cookie`/`Authorization` headers, the response `Set-Cookie` header (access and refresh tokens), and API keys. See `REDACT_PATHS` in `backend/src/utils/logger.ts`. `test/security-logging.test.ts` guards this.

## Crawler identity

The crawler sends `User-Agent: RankFixBot/1.0` (`CRAWLER_USER_AGENT`) and matches `robots.txt` groups for `RankFixBot`. Sites that wrote rules for the earlier `BlogPilotBot` token need them updated. An existing `backend/.env` copied from the old example may still set `CRAWLER_USER_AGENT=BlogPilotBot/1.0`.

## Google Search Console setup

1. In Google Cloud Console, enable the **Google Search Console API**.
2. Create an OAuth client of type **Web application** with redirect URI `http://localhost:4000/api/gsc/oauth/callback`.
3. On the OAuth consent screen, add the scope `.../auth/webmasters.readonly`. While the app is in "Testing", add your Google account as a test user.
4. Put the client ID and secret in `backend/.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
