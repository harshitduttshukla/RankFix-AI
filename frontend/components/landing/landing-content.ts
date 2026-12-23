/**
 * Every piece of landing-page copy lives here, so text can be edited without touching layout code.
 * Keep it plain and concrete: what the user does, what they get. Numbers in mockups are example data.
 */

export const SITE = {
  name: "RankFix AI",
  title: "RankFix AI: fix the pages that are close to ranking",
  description:
    "RankFix finds your pages that are close to ranking in Google Search Console, writes the fix with AI, and nothing goes live until you approve it.",
  docsUrl: "https://github.com/harshitduttshukla/RankFix-AI#readme",
};

export const NAV = [
  { href: "#free-check", label: "Free check" },
  { href: "#audit", label: "Audit" },
  { href: "#opportunities", label: "Opportunities" },
  { href: "#approvals", label: "Approvals" },
  { href: "#pricing", label: "Pricing" },
] as const;

export const HERO = {
  eyebrow: "Search Console · Site audit · Human approval",
  line1: "Close to page one.",
  line2: "Fixed with your say-so.",
  sub: SITE.description,
  cta: { label: "Try RankFix", href: "/register" },
  secondary: { label: "See how it works", href: "#timeline" },
  formLabel: "Check any page free, no sign-up",
  artLabel:
    "Illustration: many search-query lines flowing from the left into a single web page on the right, which is being ranked.",
};

export const WORKS_WITH = {
  label: "Works with",
  items: [
    { icon: "chart", name: "Google Search Console", note: "read-only connection" },
    { icon: "brackets", name: "Next.js", note: "or any React site" },
    { icon: "page", name: "WordPress", note: "or any CMS" },
    { icon: "globe", name: "Your custom site", note: "any public URL" },
  ],
  footnote: "RankFix reads your site like a search engine does. It never needs access to your CMS.",
} as const;

/**
 * The free one-page check (no account). Check counts per category come from the audit engine
 * (backend/src/services/free-audit): update them here if rules are added.
 */
export const FREE_AUDIT = {
  id: "free-check",
  eyebrow: "Free SEO check",
  title: "297 checks on one page. Free, in about 15 seconds.",
  body: "Paste any URL. RankFix loads it in a real phone browser, runs every check, and gives you a score out of 100 with a plain fix for each problem. No account, no email.",
  placeholder: "yourwebsite.com",
  button: "Check free",
  note: "297 checks · 16 categories · no email needed",
  gets: [
    { title: "Score and grade", body: "0 to 100 and A to F, weighted by what affects rankings most." },
    { title: "Every problem explained", body: "What failed, where on the page, and how to fix it." },
    { title: "Speed and Core Web Vitals", body: "Lighthouse-style scores with LCP, CLS, FCP and TTFB." },
    { title: "Phone screenshot and PDF", body: "See the page as Google's mobile crawler does. Save the report as a PDF." },
  ],
  ledgerLabel: "What the check covers",
  ledgerHead: ["Category", "Checks", "Weight"],
  categories: [
    { name: "Core SEO", checks: 35, weight: 15, sample: "title, description, H1, canonical, indexability" },
    { name: "Content", checks: 27, weight: 12, sample: "word count, readability, title length in pixels" },
    { name: "Performance", checks: 29, weight: 12, sample: "LCP, CLS, render-blocking files, page weight" },
    { name: "Links", checks: 20, weight: 8, sample: "broken links, anchor text, nofollow" },
    { name: "Images", checks: 14, weight: 8, sample: "alt text, size, modern formats, lazy loading" },
    { name: "Security", checks: 25, weight: 8, sample: "HTTPS, SSL expiry, HSTS, mixed content" },
    { name: "Accessibility", checks: 35, weight: 6, sample: "labels, landmarks, focus, zoom" },
    { name: "Structured data", checks: 17, weight: 6, sample: "JSON-LD validity and required fields" },
    { name: "Social tags", checks: 8, weight: 5, sample: "Open Graph, Twitter cards" },
    { name: "Trust (E-E-A-T)", checks: 16, weight: 5, sample: "author, about, contact, privacy" },
    { name: "URL structure", checks: 14, weight: 4, sample: "length, words, parameters" },
    { name: "Mobile", checks: 8, weight: 3, sample: "font size, horizontal scroll, tap targets" },
    { name: "HTML & rendering", checks: 20, weight: 2, sample: "doctype, charset, JavaScript-only content" },
    { name: "Redirects", checks: 11, weight: 2, sample: "chains, http to https, www" },
    { name: "AI search readiness", checks: 7, weight: 2, sample: "llms.txt, AI crawler access, page structure" },
    { name: "Languages", checks: 11, weight: 2, sample: "lang attribute, hreflang" },
  ],
  upsell: { lead: "Need every page, not just one?", label: "Audit your whole site", href: "/register" },
};

export const VALUE = {
  title: "You keep your site. We find what to fix.",
  body: [
    "RankFix crawls your pages and reads your Search Console data. It tells you which pages are worth fixing and drafts the change.",
    "You review it, publish it yourself, and RankFix checks the result.",
  ],
};

export const TIMELINE = {
  id: "timeline",
  eyebrow: "A typical week",
  title: "From audit to measured result.",
  body: "Each step waits for the one before it. The only step that changes your site is the one you take yourself.",
  steps: [
    { time: "Mon 09:00", title: "You start an audit", detail: "RankFix crawls example.com: 412 pages, robots.txt and sitemaps.", visual: "crawl" },
    { time: "Mon 09:14", title: "The audit finds 12 broken links", detail: "Each one is listed with the page that links to it and the status code.", visual: "issues" },
    { time: "Mon 09:20", title: "Search Console shows a page at position 11", detail: "/pricing-guide gets 8,420 impressions a month but almost no clicks.", visual: "gsc" },
    { time: "Mon 09:31", title: "AI drafts a better title", detail: "Built from the queries people actually search, not guesses.", visual: "draft" },
    { time: "Tue 10:05", title: "You approve and publish it", detail: "You make the change on your site. RankFix recrawls the page to confirm it is live.", visual: "approve" },
    { time: "+14 days", title: "Clicks are measured", detail: "Search Console numbers after the change, compared with the period before.", visual: "measure" },
  ],
} as const;

export const PRODUCT = {
  id: "opportunities",
  eyebrow: "Opportunities",
  title: "One page, one query, one fix.",
  body: "Every suggestion shows the evidence behind it: the page, the query, its position and click-through rate. Then it shows exactly what would change.",
  window: {
    url: "RankFix · Opportunities",
    page: "/blog/pricing-guide",
    query: "seo pricing guide",
    stats: [
      { label: "Position", value: "11.4" },
      { label: "Impressions", value: "8,420" },
      { label: "CTR", value: "0.9%" },
      { label: "Clicks", value: "76" },
    ],
    before: "Pricing Guide | Acme",
    after: "SEO Pricing Guide: What Agencies Charge per Month | Acme",
    metaBefore: "Read our pricing guide.",
    metaAfter: "Monthly SEO retainers usually cost $500–$5,000. See what drives the price and what you get at each level.",
    reason: "The page ranks for “seo pricing guide” but the title never says SEO or pricing ranges.",
  },
  features: [
    { title: "Audit the whole site", body: "70 technical checks on every page: broken links, duplicate titles, slow pages, redirects and more." },
    { title: "Fix with AI", body: "Drafts are grounded in your Search Console queries and your page's own content. Claims it can't support are flagged." },
    { title: "Verify after publish", body: "RankFix recrawls the page to confirm the change is live, then measures clicks against the earlier baseline." },
  ],
};

export const AUDIT = {
  id: "audit",
  eyebrow: "Site audit",
  title: "Know what is broken, in order of what matters.",
  body: "A crawl of your whole site with 70 checks. Each issue says how hard it is to fix and how much it matters, and explains how to fix it.",
  points: [
    "Health score from 0 to 100, compared with your last audit",
    "Duplicate titles and descriptions grouped by shared value",
    "Speed measured on mobile and desktop",
    "Ignore pages you don't care about, so they don't affect your score",
  ],
  score: { from: 64, to: 78, band: "Quick fixes left" },
  rows: [
    { count: "10 pages", label: "with duplicate title tags", difficulty: "Moderate", impact: "Medium" },
    { count: "4 links", label: "broken internal links", difficulty: "Easy", impact: "High" },
    { count: "3 pages", label: "load slowly on mobile", difficulty: "Hard", impact: "High" },
    { count: "26 pages", label: "noindex but linked from your menu", difficulty: "Easy", impact: "High" },
  ],
  actions: ["Export CSV", "Ignore pages"],
};

export const SAFETY = {
  id: "approvals",
  eyebrow: "Approvals",
  title: "Nothing changes without you.",
  body: "RankFix suggests. You decide. Your website is never edited automatically.",
  points: [
    { title: "Human approval", body: "Every change is a proposal until a person approves it." },
    { title: "Never edited automatically", body: "RankFix has no write access to your site. You publish changes yourself." },
    { title: "Checked by recrawl", body: "After you publish, RankFix fetches the page again and compares it with what was approved." },
    { title: "Full audit log", body: "Who approved what, when, and on which version of the page." },
  ],
  artLabel: "Illustration: an engraved padlock in front of a web page.",
};

export const EXAMPLES = {
  eyebrow: "Examples",
  title: "What a fix looks like.",
  tabs: [
    {
      id: "title",
      label: "Title rewrite",
      inputLabel: "Search Console",
      input: ["page   /blog/pricing-guide", "query  seo pricing guide", "pos    11.4   impr 8,420   ctr 0.9%", "title  Pricing Guide | Acme"],
      outputLabel: "Suggested title · 54 chars",
      output: ["SEO Pricing Guide: What Agencies Charge per Month | Acme"],
      note: "Puts the query people search at the start of the title and keeps it under 60 characters.",
    },
    {
      id: "meta",
      label: "Meta description",
      inputLabel: "Page",
      input: ["page   /services/local-seo", "meta   (missing)", "h1     Local SEO for small businesses"],
      outputLabel: "Suggested description · 148 chars",
      output: ["Get found in Google Maps and local search. We fix your listings, reviews and location pages. See prices and results from 40 local clients."],
      note: "Uses only facts that appear on the page. Numbers come from the page, not from the AI.",
    },
    {
      id: "links",
      label: "Broken link fix",
      inputLabel: "Site audit",
      input: ["from   /blog/getting-started", "link   /docs/install-v1", "status 404 Not Found", "anchor \u201cinstallation guide\u201d"],
      outputLabel: "Fix steps",
      output: ["Change the link to /docs/install (200 OK)", "or add a 301 redirect from /docs/install-v1"],
      note: "The audit lists every page that links to the broken URL, so you can fix them all at once.",
    },
    {
      id: "thin",
      label: "Thin content",
      inputLabel: "Site audit + Search Console",
      input: ["page   /guides/keyword-research", "words  142   (below 200)", "query  how to do keyword research   pos 14.2"],
      outputLabel: "Suggested sections",
      output: ["## How to find keywords people search", "## Picking keywords you can rank for", "## A worked example with free tools"],
      note: "Sections are drafted one at a time, for you to review and edit before anything is published.",
    },
  ],
};

export const PRICING_COPY = {
  id: "pricing",
  eyebrow: "Pricing",
  title: "Pay for the pages you check.",
  body: "Move the slider to your site's size and pick a plan. The estimate updates as you go.",
  pagesLabel: "Pages per website",
  planLabel: "Plan",
  perMonth: "per month",
  cta: { label: "Start free during early access", href: "/register" },
};

/** Leave empty to hide the blog section and its nav link until real posts exist. */
export const BLOG = {
  title: "From the blog",
  allPosts: { label: "All posts", href: "/blog" },
  posts: [] as { title: string; date: string; href: string }[],
};

export const FAQ = {
  title: "Questions",
  items: [
    {
      q: "Is the free SEO check really free?",
      a: "Yes. Paste a URL and you get the full report for that page: score, every failed check with its fix, speed scores and a screenshot. No account or email. An account adds whole-site audits, saved history and Search Console opportunities.",
    },
    {
      q: "Do I need Google Search Console?",
      a: "For opportunities, yes. RankFix reads clicks, impressions and positions with read-only access. The site audit works without it.",
    },
    {
      q: "Will it change my site automatically?",
      a: "No. RankFix never writes to your website. You approve each change, publish it yourself, and RankFix recrawls the page to check it went live.",
    },
    {
      q: "Which sites work?",
      a: "Any public website: WordPress, Next.js, Webflow, Shopify or plain HTML. Pages that need a login can't be checked.",
    },
    {
      q: "Is my data safe?",
      a: "Search Console access is read-only and the token is stored encrypted. Each organisation's data is kept separate, and every approval is recorded in an audit log.",
    },
    {
      q: "Can I try it free?",
      a: "Yes. Creating an account is free during early access. Paid plans are not live yet.",
    },
  ],
};

export const FINAL_CTA = {
  line1: "Your next fix is",
  line2: "already in your data.",
  cta: { label: "Start your first audit", href: "/register" },
};

export const FOOTER = {
  tagline: "Search Console evidence, AI drafts, human approval.",
  groups: [
    { title: "Product", links: [{ label: "Free SEO check", href: "#free-check" }, { label: "Audit", href: "#audit" }, { label: "Opportunities", href: "#opportunities" }, { label: "Approvals", href: "#approvals" }, { label: "Pricing", href: "#pricing" }] },
    { title: "Account", links: [{ label: "Sign in", href: "/login" }, { label: "Create account", href: "/register" }] },
    { title: "Resources", links: [{ label: "Docs", href: SITE.docsUrl, external: true }, { label: "FAQ", href: "#faq" }] },
  ],
};
