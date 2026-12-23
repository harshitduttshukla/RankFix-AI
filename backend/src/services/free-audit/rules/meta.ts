import { abs, category, fail, isHttps, jsonLd, na, nodesOfType, normUrl, pass, plural, robotsRules, sameOrigin, type JsonLd, typesOf, vb, visibleText, warn, words } from './helpers.js';
import type { PageData } from '../types.js';

const ld = (() => {
  const cache = new WeakMap<PageData, JsonLd>();
  return (p: PageData) => cache.get(p) ?? cache.set(p, jsonLd(p.r$)).get(p)!;
})();

/** Required (per Google's rich result docs) properties of common types. */
const REQUIRED: Record<string, string[]> = {
  Article: ['headline'],
  NewsArticle: ['headline'],
  BlogPosting: ['headline'],
  Product: ['name'],
  Offer: ['price'],
  LocalBusiness: ['name', 'address'],
  Organization: ['name'],
  BreadcrumbList: ['itemListElement'],
  FAQPage: ['mainEntity'],
  Event: ['name', 'startDate', 'location'],
  Recipe: ['name', 'image'],
  VideoObject: ['name', 'thumbnailUrl', 'uploadDate'],
  Review: ['itemReviewed', 'author'],
  AggregateRating: ['ratingValue'],
  JobPosting: ['title', 'datePosted', 'description', 'hiringOrganization'],
  WebSite: ['name'],
  Person: ['name'],
};
const KNOWN = new Set([...Object.keys(REQUIRED), 'WebPage', 'ImageObject', 'ListItem', 'SearchAction', 'PostalAddress', 'ContactPoint', 'Thing', 'CollectionPage', 'ItemList', 'SoftwareApplication', 'Service', 'Place', 'Brand', 'Course', 'HowTo', 'Question', 'Answer', 'Hotel', 'Restaurant', 'Store', 'MedicalOrganization', 'ProfilePage', 'AboutPage', 'ContactPage', 'Corporation', 'Book', 'Movie', 'MusicGroup', 'SiteNavigationElement', 'WPHeader', 'WPFooter', 'Apartment', 'Accommodation', 'LodgingBusiness', 'Residence', 'GeoCoordinates', 'OpeningHoursSpecification', 'Country', 'City', 'QuantitativeValue', 'MonetaryAmount', 'PriceSpecification', 'Rating', 'EntryPoint', 'ReadAction', 'SpeakableSpecification', 'WebApplication', 'MobileApplication', 'NewsMediaOrganization', 'EducationalOrganization', 'RealEstateAgent', 'ProfessionalService', 'HomeAndConstructionBusiness', 'Dentist', 'Physician', 'Hospital', 'AutoDealer', 'TravelAgency', 'Museum', 'TouristAttraction', 'Offer', 'AggregateOffer', 'Duration', 'Language', 'DefinedTerm', 'Dataset', 'ClaimReview', 'Clip', 'BroadcastEvent', 'Table']);

function missingProps(node: Record<string, unknown>): string[] {
  return typesOf(node).flatMap((t) => (REQUIRED[t] ?? []).filter((k) => node[k] === undefined || node[k] === ''));
}

function typeRule(types: string[], name: string, extra: string[] = []) {
  return (p: PageData) => {
    const nodes = nodesOfType(ld(p), ...types);
    if (!nodes.length) return pass(`No ${name} markup.`);
    const missing = nodes.flatMap((n) => [...missingProps(n), ...extra.filter((k) => n[k] === undefined)]);
    if (missing.length) return nodes.some((n) => missingProps(n).length) ? fail(`${name} markup is missing: ${[...new Set(missing)].join(', ')}.`) : warn(`${name} markup could add: ${[...new Set(missing)].join(', ')}.`);
    return pass(`${name} markup is complete.`);
  };
}

export const SCHEMA_RULES = category('schema', [
  ['schema-present', 25, 'Structured data present', 'Add JSON-LD structured data (Organization, WebSite, and the page type: Article, Product, LocalBusiness…).', (p) => {
    if (ld(p).scripts) return pass(`${plural(ld(p).scripts, 'JSON-LD block')}.`);
    return p.r$('[itemscope], [typeof]').length ? warn('Only microdata/RDFa; JSON-LD is easier to maintain.') : fail('No structured data on the page.');
  }],
  ['schema-valid', 25, 'Structured data parses', 'Fix the JSON syntax in the ld+json block (validate at validator.schema.org).', (p) => {
    const d = ld(p);
    if (!d.scripts) return na('No JSON-LD.');
    return d.errors.length ? fail(`${plural(d.errors.length, 'JSON-LD block')} cannot be parsed.`, d.errors) : pass('All JSON-LD parses.');
  }],
  ['schema-type', 25, 'Recognised schema types', 'Give every JSON-LD node a valid schema.org @type.', (p) => {
    const d = ld(p);
    if (!d.scripts) return na('No JSON-LD.');
    if (!d.nodes.length) return fail('JSON-LD has no @type.');
    const unknown = d.nodes.flatMap(typesOf).filter((t) => !KNOWN.has(t));
    return unknown.length ? warn(`Less common types: ${[...new Set(unknown)].join(', ')} (check the spelling).`) : pass(`Types: ${[...new Set(d.nodes.flatMap(typesOf))].join(', ')}.`);
  }],
  ['schema-required-fields', 25, 'Required properties present', 'Add the properties Google requires for each type.', (p) => {
    const d = ld(p);
    if (!d.scripts) return na('No JSON-LD.');
    const gaps = d.nodes.flatMap((n) => missingProps(n).map((k) => `${typesOf(n)[0]}.${k}`));
    if (!gaps.length) return pass('Required properties are present.');
    return gaps.length > 2 ? fail(`Missing required properties: ${gaps.join(', ')}.`, gaps) : warn(`Missing required properties: ${gaps.join(', ')}.`, gaps);
  }],
  ['schema-article', 12, 'Article markup', 'Give Article markup headline, image, datePublished and author.', typeRule(['Article', 'NewsArticle', 'BlogPosting'], 'Article', ['image', 'datePublished', 'author'])],
  ['schema-product', 12, 'Product markup', 'Give Product markup name, image and offers (or review).', typeRule(['Product'], 'Product', ['image', 'offers'])],
  ['schema-local-business', 10, 'Local business markup', 'Give LocalBusiness markup name, address, telephone and opening hours.', typeRule(['LocalBusiness', 'Restaurant', 'Store', 'Hotel', 'LodgingBusiness', 'ProfessionalService', 'RealEstateAgent', 'Dentist'], 'LocalBusiness', ['telephone'])],
  ['schema-review', 10, 'Review markup', 'Give reviews an itemReviewed and author, ratings a ratingValue.', typeRule(['Review', 'AggregateRating'], 'Review')],
  ['schema-video', 10, 'Video markup', 'Give VideoObject name, thumbnailUrl and uploadDate.', typeRule(['VideoObject'], 'VideoObject')],
  ['schema-breadcrumb', 8, 'Breadcrumb markup', 'Add BreadcrumbList markup matching the visible breadcrumb.', (p) => {
    const b = nodesOfType(ld(p), 'BreadcrumbList');
    if (!b.length) return pass('No breadcrumb markup.');
    return b.every((n) => Array.isArray(n.itemListElement) && (n.itemListElement as unknown[]).length) ? pass('Breadcrumb markup has items.') : warn('BreadcrumbList has no items.');
  }],
  ['schema-entity-id', 8, 'Entities have @id', 'Give main entities (Organization, WebSite) an absolute @id so they can be linked.', (p) => {
    const main = nodesOfType(ld(p), 'Organization', 'WebSite', 'LocalBusiness', 'Person', 'Corporation');
    if (!main.length) return pass('No main entities.');
    const missing = main.filter((n) => typeof n['@id'] !== 'string' || !/^https?:/.test(n['@id'] as string)).length;
    return missing ? warn(`${plural(missing, 'entity')} without an absolute @id.`) : pass('Entities have @id.');
  }],
  ['schema-faq', 8, 'FAQ markup', 'Give FAQPage questions with acceptedAnswer text.', (p) => {
    const f = nodesOfType(ld(p), 'FAQPage');
    if (!f.length) return pass('No FAQ markup.');
    return f.every((n) => Array.isArray(n.mainEntity) && (n.mainEntity as Record<string, unknown>[]).every((q) => q.acceptedAnswer)) ? pass('FAQ markup is complete.') : fail('FAQ questions without acceptedAnswer.');
  }],
  ['schema-organization', 8, 'Organization markup', 'Give Organization a name, url and logo.', typeRule(['Organization', 'Corporation'], 'Organization', ['url', 'logo'])],
  ['schema-rating-scope', 8, 'Ratings attached to an item', 'Nest AggregateRating inside the Product/LocalBusiness it rates.', (p) => {
    const r = nodesOfType(ld(p), 'AggregateRating');
    return r.length && !r.every((n) => n.itemReviewed) ? warn('A top-level AggregateRating is not tied to an item.') : pass('Fine.');
  }],
  ['schema-website-search', 8, 'WebSite markup', 'Add WebSite markup with name and url on the homepage.', (p) => {
    const w = nodesOfType(ld(p), 'WebSite');
    if (!w.length) return warn('No WebSite markup.');
    return pass('WebSite markup present.');
  }],
  ['schema-entity-conflict', 6, 'No conflicting entities', '', () => na('Needs entities from several pages.')],
  ['schema-entity-dangling', 6, 'No dangling references', '', () => na('Needs entities from several pages.')],
]);

/* ---------------------------------------------------------------- social */

const og = (p: PageData, k: string) => p.$(`meta[property="og:${k}"], meta[name="og:${k}"]`).first().attr('content')?.trim() ?? '';
const SHARE = /facebook\.com\/sharer|twitter\.com\/intent|x\.com\/intent|linkedin\.com\/share|wa\.me\/|api\.whatsapp\.com\/send|pinterest\.com\/pin\/create|reddit\.com\/submit|t\.me\/share/i;
const PROFILE = /(?:facebook|instagram|linkedin|twitter|x|youtube|tiktok|pinterest|github|threads)\.(?:com|net)\/(?!sharer|intent|share)[\w.-]+/i;

export const SOCIAL_RULES = category('social', [
  ['social-og-title', 1, 'Open Graph title', 'Add <meta property="og:title">.', (p) => (og(p, 'title') ? pass(og(p, 'title').slice(0, 80)) : fail('No og:title.'))],
  ['social-og-description', 1, 'Open Graph description', 'Add <meta property="og:description">.', (p) => (og(p, 'description') ? pass('og:description set.') : fail('No og:description.'))],
  ['social-og-image', 1, 'Open Graph image', 'Add og:image with an absolute URL to a 1200×630 image.', (p) => {
    const i = og(p, 'image');
    if (!i) return fail('No og:image: shared links show no picture.');
    return /^https?:\/\//.test(i) ? pass('og:image set.') : warn('og:image is not an absolute URL.');
  }],
  ['social-og-url', 1, 'Open Graph URL', 'Add og:url with the page’s canonical URL.', (p) => {
    const u = og(p, 'url');
    if (!u) return fail('No og:url.');
    return /^https?:\/\//.test(u) ? pass('og:url set.') : warn('og:url is not absolute.');
  }],
  ['social-og-url-canonical', 1, 'og:url matches canonical', 'Make og:url the same as the canonical URL.', (p) => {
    const u = og(p, 'url');
    const c = abs(p.$('link[rel~="canonical" i]').attr('href'), p.url);
    if (!u && !c) return warn('Neither og:url nor canonical.');
    if (!u || !c) return pass('Only one is set.');
    return normUrl(u) === normUrl(c) ? pass('og:url matches the canonical.') : warn('og:url and canonical differ.');
  }],
  ['social-twitter-card', 1, 'Twitter card', 'Add <meta name="twitter:card" content="summary_large_image">.', (p) => {
    const t = p.$('meta[name="twitter:card"], meta[property="twitter:card"]').attr('content');
    if (!t) return fail('No twitter:card.');
    return ['summary', 'summary_large_image', 'app', 'player'].includes(t) ? pass(`twitter:card=${t}`) : warn(`Unknown twitter:card value "${t}".`);
  }],
  ['social-share-buttons', 1, 'Share buttons', 'Offer share links for the networks your audience uses.', (p) => {
    const n = new Set(p.r$('a[href]').map((_, el) => SHARE.exec(p.r$(el).attr('href') ?? '')?.[0]?.split('.')[0]).get().filter(Boolean)).size;
    return n >= 2 ? pass(`${n} share targets.`) : warn('No share buttons.');
  }],
  ['social-profiles', 1, 'Social profiles linked', 'Link your social profiles (footer, and sameAs in Organization markup).', (p) => {
    const n = new Set([...p.r$('a[href]').map((_, el) => PROFILE.exec(p.r$(el).attr('href') ?? '')?.[0]).get().filter(Boolean), ...ld(p).nodes.flatMap((x) => (Array.isArray(x.sameAs) ? x.sameAs : x.sameAs ? [x.sameAs] : []))]).size;
    return n >= 3 ? pass(`${n} profiles linked.`) : warn(`${plural(n, 'social profile')} linked.`);
  }],
]);

/* ---------------------------------------------------------------- E-E-A-T */

function linkTo(p: PageData, text: RegExp, path: RegExp): string | null {
  let hit: string | null = null;
  p.r$('a[href]').each((_, el) => {
    const t = p.r$(el).text().trim();
    const h = p.r$(el).attr('href') ?? '';
    if ((text.test(t) || path.test(h)) && (!/^https?:/.test(h) || sameOrigin(abs(h, p.url) ?? '', p.url))) {
      hit = h;
      return false;
    }
    return undefined;
  });
  return hit;
}
const signalRule = (found: (p: PageData) => string | null | boolean, yes: string, no: string) => (p: PageData) => {
  const f = found(p);
  return f ? pass(typeof f === 'string' ? `${yes} (${f})` : yes) : warn(no);
};
const YMYL = /\b(health|medical|doctor|disease|symptom|treatment|loan|mortgage|insurance|invest|tax|legal advice|lawyer|attorney|pharmacy|diet|finance|credit)\b/i;

export const EEAT_RULES = category('eeat', [
  ['eeat-about-page', 8, 'About page linked', 'Link an About page that says who runs the site.', signalRule((p) => linkTo(p, /^(about|about us|who we are|our (story|team|company)|meet the team)$/i, /\/(about|about-us|company|who-we-are|our-story|team)\/?$/i), 'About page linked', 'No link to an About page.')],
  ['eeat-contact-page', 8, 'Contact information', 'Link a Contact page, or show an email address or phone number.', signalRule((p) => linkTo(p, /^(contact|contact us|get in touch|support)$/i, /\/(contact|contact-us|support)\/?$/i) ?? (p.r$('a[href^="mailto:"], a[href^="tel:"]').length > 0), 'Contact information found', 'No contact page, email or phone number.')],
  ['eeat-privacy-policy', 8, 'Privacy policy', 'Link a privacy policy from every page (usually in the footer).', signalRule((p) => linkTo(p, /privacy/i, /privacy/i), 'Privacy policy linked', 'No privacy policy link.')],
  ['eeat-author-byline', 8, 'Author byline', 'Show who wrote the page, with a link to their profile.', signalRule((p) => p.r$('[rel~="author"], [itemprop="author"], .byline, .author, [class*="author-name" i]').length > 0 || p.$('meta[name="author" i]').length > 0 || ld(p).nodes.some((n) => n.author), 'Author shown', 'No author byline.')],
  ['eeat-author-expertise', 8, 'Author credentials', 'Link the author to a bio that shows their experience.', signalRule((p) => p.r$('a[rel~="author"], a[href*="/author/"], a[href*="/team/"]').length > 0 || ld(p).nodes.some((n) => typeof n.author === 'object' && n.author !== null && Boolean((n.author as Record<string, unknown>).url ?? (n.author as Record<string, unknown>).sameAs)), 'Author bio linked', 'No author bio or credentials.')],
  ['eeat-content-dates', 8, 'Published or updated date', 'Show the publication or update date and mark it up (datePublished/dateModified).', signalRule((p) => p.r$('time[datetime]').length > 0 || ld(p).nodes.some((n) => n.datePublished || n.dateModified) || p.$('meta[property="article:published_time"]').length > 0, 'Dates shown', 'No published or updated date.')],
  ['eeat-citations', 6, 'Cites sources', 'Link to the sources and references you rely on.', (p) => {
    const ext = p.r$('main a[href^="http"], article a[href^="http"], p a[href^="http"]').filter((_, el) => !sameOrigin(p.r$(el).attr('href') ?? '', p.url)).length;
    if (words(visibleText(p.r$)).length < 300) return pass('Short page; not checked.');
    return ext ? pass(`${plural(ext, 'outbound reference')}.`) : warn('No links to external sources.');
  }],
  ['eeat-physical-address', 6, 'Physical address', 'Show a postal address (footer or contact page) and mark it up as PostalAddress.', signalRule((p) => p.r$('address').length > 0 || ld(p).nodes.some((n) => n.address) || /\b\d{1,5}\s+\w+(\s\w+)*\s+(street|st\.|road|rd\.|avenue|ave\.|lane|marg|nagar|sector)\b/i.test(visibleText(p.r$)) || /\b\d{6}\b.*\bindia\b|\b[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}\b/.test(visibleText(p.r$)), 'Address shown', 'No physical address.')],
  ['eeat-terms-of-service', 6, 'Terms of service', 'Link terms of service or conditions of use.', signalRule((p) => linkTo(p, /terms|conditions/i, /terms|conditions|tos\b/i), 'Terms linked', 'No terms of service link.')],
  ['eeat-trust-signals', 6, 'Trust signals', 'Show reviews, ratings, certifications or awards.', signalRule((p) => nodesOfType(ld(p), 'Review', 'AggregateRating').length > 0 || /\b(testimonial|reviews?|rated|certified|award|trusted by|accredited|guarantee)\b/i.test(visibleText(p.r$)), 'Trust signals found', 'No reviews, ratings or certifications.')],
  ['eeat-affiliate-disclosure', 5, 'Affiliate links disclosed', 'Add an affiliate disclosure near affiliate links.', (p) => {
    const aff = p.r$('a[href*="amzn.to"], a[href*="tag="], a[href*="affiliate"], a[rel~="sponsored"]').length;
    if (!aff) return pass('No affiliate links.');
    return /affiliate|commission|sponsored|paid link/i.test(visibleText(p.r$)) ? pass('Affiliate links are disclosed.') : warn(`${plural(aff, 'affiliate link')} without a disclosure.`);
  }],
  ['eeat-ymyl-detection', 5, 'Sensitive topics backed up', 'For health, money or legal topics, show the author’s credentials and sources.', (p) => {
    const t = visibleText(p.r$);
    if (!YMYL.test(t)) return pass('Not a health, money or legal page.');
    return p.r$('[rel~="author"], .author, .byline').length || ld(p).nodes.some((n) => n.author) ? pass('Sensitive topic with an author.') : warn('Health, money or legal content without an author.');
  }],
  ['eeat-disclaimers', 4, 'Disclaimer where needed', 'Add a disclaimer to health, finance or legal advice.', (p) => (!YMYL.test(visibleText(p.r$)) ? pass('Not needed.') : /disclaimer|not (medical|financial|legal) advice|consult (a|your)/i.test(visibleText(p.r$)) ? pass('Disclaimer found.') : warn('No disclaimer on sensitive content.'))],
  ['eeat-editorial-policy', 4, 'Editorial policy', 'Link an editorial or fact-checking policy if you publish articles.', (p) => (!nodesOfType(ld(p), 'Article', 'NewsArticle', 'BlogPosting').length ? pass('Not an article.') : linkTo(p, /editorial|fact.?check|corrections/i, /editorial|fact-check|corrections/i) ? pass('Editorial policy linked.') : warn('No editorial policy link.'))],
  ['eeat-geo-meta', 2, 'Local business located', 'Add geo coordinates or address to local business markup.', (p) => {
    const local = nodesOfType(ld(p), 'LocalBusiness', 'Restaurant', 'Store', 'Hotel', 'LodgingBusiness');
    if (!local.length) return pass('Not a local business page.');
    return local.some((n) => n.geo || n.address) ? pass('Location given.') : warn('Local business without address or geo.');
  }],
  ['eeat-nap-consistency', 4, 'Name, address, phone consistent', '', () => na('Needs several pages.')],
]);

/* ---------------------------------------------------------------- AI readiness */

const CITATION_BOTS = ['OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Perplexity-User', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'Google-Extended', 'DuckAssistBot', 'MistralAI-User', 'Amazonbot', 'Applebot', 'YouBot'];
const TRAINING_BOTS = ['GPTBot', 'Google-CloudVertexBot', 'Applebot-Extended', 'meta-externalagent', 'FacebookBot', 'CCBot', 'Bytespider', 'cohere-ai', 'Diffbot'];
const blocksRoot = (robots: string, bot: string) => {
  const r = robotsRules(robots, bot);
  return r.disallow.includes('/') && !r.allow.includes('/');
};

export const AI_RULES = category('ai', [
  ['geo-content-structure', 25, 'Structured for AI answers', 'Give the page a <main>, a heading outline (H1 → H2), prose paragraphs, and lists or tables.', (p) => {
    const $ = p.r$;
    const levels = [...new Set($('h1,h2,h3,h4,h5,h6').map((_, el) => Number(($(el).prop('tagName') as string).slice(1))).get())].sort();
    const paraWords = $('p').map((_, el) => words($(el).text()).length).get().reduce((a, b) => a + b, 0);
    const signals = [$('main, article, [role="main"]').length > 0, levels.length >= 2 && levels[0]! <= 2, paraWords >= 30, $('ul, ol, dl, table').length > 0];
    const n = signals.filter(Boolean).length;
    const missing = ['main content area', 'heading hierarchy', 'paragraph text', 'lists or tables'].filter((_, i) => !signals[i]);
    if (n === 4) return pass('Main area, heading outline, paragraphs and lists are all present.');
    return n >= 2 ? warn(`Missing: ${missing.join(', ')}.`) : fail(`Missing: ${missing.join(', ')}.`);
  }],
  ['geo-semantic-html', 25, 'Semantic HTML', 'Use <header>, <nav>, <main>, <article>, <section> and <footer> instead of generic <div>s.', (p) => {
    const found = ['article', 'section', 'nav', 'aside', 'main', 'header', 'footer', 'figure', 'figcaption', 'time', 'mark', 'details', 'summary'].filter((t) => p.r$(t).length);
    if (found.length >= 5) return pass(`${found.length} kinds of semantic element (${found.join(', ')}).`);
    return found.length >= 3 ? warn(`Only ${found.join(', ')}.`) : fail(`Only ${found.length ? found.join(', ') : 'generic elements'}.`);
  }],
  ['geo-ai-bot-access', 20, 'AI crawlers allowed', 'Allow AI search crawlers (OAI-SearchBot, PerplexityBot, ClaudeBot, Google-Extended) in robots.txt if you want to be cited in AI answers.', (p) => {
    if (p.robotsTxt === null) return pass('No robots.txt, so every AI crawler is allowed.');
    const cite = CITATION_BOTS.filter((b) => blocksRoot(p.robotsTxt!, b));
    const train = TRAINING_BOTS.filter((b) => blocksRoot(p.robotsTxt!, b));
    if (cite.length) return fail(`robots.txt blocks AI search crawlers: ${cite.join(', ')}.`, cite);
    return train.length ? warn(`AI search crawlers are allowed; training crawlers blocked: ${train.join(', ')}.`, train) : pass('AI crawlers are allowed.');
  }],
  ['geo-llms-txt', 15, 'llms.txt', 'Publish /llms.txt summarising your site for AI assistants (llmstxt.org) and reference it.', (p) => {
    const ref = p.$('link[rel="llms"], meta[name="llms"]').length || p.$('a[href$="llms.txt"], link[href$="llms.txt"]').length;
    const file = p.llmsTxt && p.llmsTxt.status === 200 && !/<html/i.test(p.llmsTxt.body.slice(0, 300)) && p.llmsTxt.body.trim().length > 20;
    if (ref || file) return pass(file ? '/llms.txt is published.' : 'The page references llms.txt.');
    return warn('No llms.txt.');
  }],
  ['geo-schema-drift', 15, 'Structured data matches page', 'Keep JSON-LD names, headlines and descriptions in step with the visible text.', (p) => {
    const d = ld(p);
    if (!d.scripts) return pass('No JSON-LD to compare.');
    const text = visibleText(p.r$).toLowerCase();
    const checks = d.nodes.flatMap((n) => ['name', 'headline', 'description'].map((k) => (typeof n[k] === 'string' ? (n[k] as string) : null)).filter((v): v is string => Boolean(v && v.length > 3)));
    if (!checks.length) return pass('Nothing to compare.');
    const drift = checks.filter((v) => {
      const t = v.toLowerCase().replace(/\s+/g, ' ').trim();
      if (text.includes(t) || text.includes(t.slice(0, 40))) return false;
      const ws = t.split(' ').filter((w) => w.length > 3);
      return ws.length > 0 && ws.filter((w) => text.includes(w)).length / ws.length < 0.6;
    });
    if (!drift.length) return pass('Structured data matches the visible text.');
    return drift.length > checks.length / 2 ? fail(`${plural(drift.length, 'structured data value')} ${vb(drift.length, 'does', 'do')} not appear on the page.`, drift) : warn(`${plural(drift.length, 'structured data value')} ${vb(drift.length, 'does', 'do')} not appear on the page.`, drift);
  }],
  ['geo-content-signals', 6, 'AI usage signals', 'State how AI may use your content (Content-Signal line in robots.txt).', (p) => (p.robotsTxt === null ? na('No robots.txt.') : /^\s*content-signal\s*:/im.test(p.robotsTxt) ? pass('Content-Signal declared.') : warn('No Content-Signal in robots.txt.'))],
  ['geo-noai-signals', 1, 'No accidental noai', 'Remove noai/noimageai unless intended.', (p) => pass(/noai|noimageai/i.test(`${p.$('meta[name="robots" i]').attr('content') ?? ''} ${p.headers['x-robots-tag'] ?? ''}`) ? 'noai directive present.' : 'No noai directive.')],
]);

/* ---------------------------------------------------------------- links */

const hrefs = (p: PageData) => p.r$('a[href]').map((_, el) => ({ href: p.r$(el).attr('href') ?? '', text: p.r$(el).text().trim(), rel: p.r$(el).attr('rel') ?? '' })).get();

export const LINK_RULES = category('links', [
  ['links-local-file', 8, 'No local file links', 'Replace file:// and C:\\ links with web URLs.', (p) => {
    const f = hrefs(p).filter((h) => /^file:|^[a-z]:\\/i.test(h.href)).map((h) => h.href);
    return f.length ? fail(`${plural(f.length, 'link')} to local files.`, f) : pass('No local file links.');
  }],
  ['links-localhost', 8, 'No localhost links', 'Replace localhost / 127.0.0.1 / staging links with live URLs.', (p) => {
    const f = [...hrefs(p).map((h) => h.href), ...p.r$('[src]').map((_, el) => p.r$(el).attr('src') ?? '').get()].filter((h) => /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|192\.168\.|10\.)/i.test(h));
    return f.length ? fail(`${plural(f.length, 'reference')} to localhost or private addresses.`, f) : pass('No localhost links.');
  }],
  ['links-broken-fragment', 6, 'Anchor links resolve', 'Make every #anchor link point to an element id on the page.', (p) => {
    const ids = new Set(p.r$('[id]').map((_, el) => p.r$(el).attr('id')).get());
    p.r$('a[name]').each((_, el) => void ids.add(p.r$(el).attr('name')!));
    const bad = hrefs(p).filter((h) => /^#[^/!]/.test(h.href) && !ids.has(decodeURIComponent(h.href.slice(1)))).map((h) => h.href);
    return bad.length ? warn(`${plural(bad.length, 'anchor link')} to missing ids.`, [...new Set(bad)]) : pass('Anchor links resolve.');
  }],
  ['links-excessive', 5, 'Reasonable number of links', 'Trim navigation and footers to under 100 links.', (p) => {
    const n = hrefs(p).length;
    if (n > 300) return fail(`${n} links on the page.`);
    return n > 100 ? warn(`${n} links on the page.`) : pass(`${n} links.`);
  }],
  ['links-onclick', 5, 'Links have real hrefs', 'Use <a href="…"> for navigation instead of onclick handlers.', (p) => {
    const n = p.r$('a[onclick]:not([href]), a[href="#"][onclick], a[href^="javascript:"][onclick], span[onclick*="location"], div[onclick*="location"]').length;
    return n ? fail(`${plural(n, 'link')} that only ${vb(n, 'works', 'work')} with JavaScript.`) : pass('Links have real hrefs.');
  }],
  ['links-nofollow-internal', 4, 'Internal links followed', 'Remove rel="nofollow" from links to your own pages.', (p) => {
    const n = hrefs(p).filter((h) => /nofollow/.test(h.rel) && (h.href.startsWith('/') || sameOrigin(abs(h.href, p.url) ?? '', p.url))).map((h) => h.href);
    return n.length ? warn(`${plural(n.length, 'internal link')} marked nofollow.`, n) : pass('Internal links are followed.');
  }],
  ['links-non-http-protocol', 4, 'No javascript: links', 'Replace javascript: hrefs with real URLs or buttons.', (p) => {
    const n = hrefs(p).filter((h) => /^javascript:/i.test(h.href)).length;
    return n ? warn(`${plural(n, 'javascript: link')}.`) : pass('None.');
  }],
  ['links-whitespace-href', 4, 'Clean hrefs', 'Remove spaces and line breaks inside href values.', (p) => {
    const n = hrefs(p).filter((h) => /^\s|\s$|[\n\t]/.test(h.href)).length;
    return n ? warn(`${plural(n, 'href')} with stray whitespace.`) : pass('Hrefs are clean.');
  }],
  ['links-anchor-text', 1, 'Descriptive anchor text', 'Use anchor text that describes the target page.', (p) => {
    const n = hrefs(p).filter((h) => /^(click here|here|read more|more|link)$/i.test(h.text)).length;
    return n ? warn(`${plural(n, 'link')} with generic anchor text.`) : pass('Anchor text is descriptive.');
  }],
  ['links-broken-internal', 1, 'No broken links', 'Fix or remove links that return errors.', (p) => {
    const checked = p.linkChecks;
    if (!checked.length) return pass('No links to check.');
    const broken = checked.filter((c) => c.status >= 400);
    if (broken.some((b) => b.internal)) return fail(`${plural(broken.filter((b) => b.internal).length, 'internal link')} ${vb(broken.filter((b) => b.internal).length, 'returns', 'return')} errors.`, broken.map((b) => `${b.status} ${b.url}`));
    return broken.length ? warn(`${plural(broken.length, 'external link')} ${vb(broken.length, 'returns', 'return')} errors.`, broken.map((b) => `${b.status} ${b.url}`)) : pass(`${plural(checked.length, 'link')} checked, none broken.`);
  }],
  ['links-dead-end-pages', 1, 'Links to other pages', 'Link to related pages so visitors and crawlers can continue.', (p) => (hrefs(p).some((h) => h.href.startsWith('/') || sameOrigin(abs(h.href, p.url) ?? '', p.url)) ? pass('Links to other pages on the site.') : warn('No internal links: a dead end.'))],
  ['links-external-count', 1, 'External links in moderation', 'Keep external links focused and relevant.', (p) => {
    const n = hrefs(p).filter((h) => /^https?:/.test(h.href) && !sameOrigin(h.href, p.url)).length;
    return n > 100 ? warn(`${n} external links.`) : pass(`${n} external links.`);
  }],
  ['links-https-downgrade', 1, 'No links to HTTP versions', 'Link to https:// URLs.', (p) => {
    if (!isHttps(p)) return pass('Not HTTPS.');
    const n = hrefs(p).filter((h) => h.href.startsWith('http://')).map((h) => h.href);
    return n.length ? warn(`${plural(n.length, 'link')} to http:// URLs.`, n) : pass('No http:// links.');
  }],
  ['links-internal-present', 1, 'Internal links present', 'Add links to other pages of your site.', (p) => (hrefs(p).some((h) => h.href.startsWith('/') || sameOrigin(abs(h.href, p.url) ?? '', p.url)) ? pass('Internal links present.') : warn('No internal links.'))],
  ['links-invalid', 1, 'Valid link URLs', 'Fix malformed link URLs.', (p) => {
    const bad = hrefs(p).filter((h) => h.href && !/^(#|mailto:|tel:|sms:|javascript:|data:)/i.test(h.href) && abs(h.href, p.url) === null).map((h) => h.href);
    return bad.length ? warn(`${plural(bad.length, 'malformed URL')}.`, bad) : pass('Link URLs are valid.');
  }],
  ['links-nofollow-appropriate', 1, 'Paid links marked', 'Mark paid and user-generated links rel="sponsored" or rel="ugc".', () => pass('Nothing to flag.')],
  ['links-redirect-chains', 1, 'Links point at final URLs', 'Update links that redirect to point straight at the final URL.', (p) => {
    const r = p.linkChecks.filter((c) => c.redirected && c.internal);
    return r.length ? warn(`${plural(r.length, 'internal link')} ${vb(r.length, 'goes', 'go')} through a redirect.`, r.map((x) => x.url)) : pass('Internal links point at final URLs.');
  }],
  ['links-tel-mailto', 1, 'Valid phone and email links', 'Write tel: and mailto: links in a valid format.', (p) => {
    const bad = hrefs(p).filter((h) => (/^tel:/i.test(h.href) && !/^tel:\+?[\d\s().-]{5,}$/i.test(h.href)) || (/^mailto:/i.test(h.href) && !/^mailto:[^@\s]+@[^@\s]+\.[^@\s]+/i.test(h.href))).map((h) => h.href);
    return bad.length ? warn(`${plural(bad.length, 'malformed tel:/mailto: link')}.`, bad) : pass('Fine.');
  }],
  ['links-orphan-pages', 6, 'Page linked from the site', '', () => na('Needs a full-site crawl.')],
  ['links-depth', 4, 'Close to the homepage', '', () => na('Needs a full-site crawl.')],
]);

/* ---------------------------------------------------------------- i18n */

const alternates = (p: PageData) => p.$('link[rel="alternate"][hreflang]').map((_, el) => ({ lang: p.$(el).attr('hreflang')!.trim(), href: p.$(el).attr('href') ?? '' })).get();
const LANG = /^([a-z]{2,3})(-[a-z]{4})?(-([a-z]{2}|\d{3}))?$/i;

export const I18N_RULES = category('i18n', [
  ['i18n-lang-attribute', 10, 'Page language declared', 'Add lang to <html>, e.g. <html lang="en">.', (p) => {
    const l = p.$('html').attr('lang')?.trim();
    if (!l) return fail('<html> has no lang attribute.');
    return LANG.test(l) ? pass(`lang="${l}"`) : warn(`lang="${l}" is not a valid language code.`);
  }],
  ['i18n-hreflang', 10, 'Valid hreflang codes', 'Use ISO language (and optional region) codes in hreflang: en, en-GB, x-default.', (p) => {
    const a = alternates(p);
    if (!a.length) return pass('No hreflang annotations (fine for a one-language site).');
    const bad = a.filter((x) => x.lang.toLowerCase() !== 'x-default' && !LANG.test(x.lang)).map((x) => x.lang);
    return bad.length ? fail(`Invalid hreflang codes: ${bad.join(', ')}.`) : pass(`${plural(a.length, 'hreflang alternate')}.`);
  }],
  ['i18n-hreflang-conflicting', 10, 'No conflicting hreflang', 'Give each language one URL.', (p) => {
    const a = alternates(p);
    if (!a.length) return pass('None.');
    const m = new Map<string, Set<string>>();
    a.forEach((x) => (m.get(x.lang.toLowerCase()) ?? m.set(x.lang.toLowerCase(), new Set()).get(x.lang.toLowerCase())!).add(normUrl(abs(x.href, p.url))));
    const c = [...m].filter(([, s]) => s.size > 1).map(([l]) => l);
    return c.length ? fail(`Languages with several URLs: ${c.join(', ')}.`) : pass('No conflicts.');
  }],
  ['i18n-hreflang-return-links', 12, 'Self-referencing hreflang', 'Include this page itself in its hreflang set.', (p) => {
    const a = alternates(p);
    if (!a.length) return pass('None.');
    return a.some((x) => normUrl(abs(x.href, p.url)) === normUrl(p.url)) ? pass('The page lists itself.') : warn('The hreflang set does not include this page.');
  }],
  ['i18n-hreflang-relative-url', 6, 'Absolute hreflang URLs', 'Use absolute URLs in hreflang links.', (p) => {
    const a = alternates(p);
    if (!a.length) return pass('None.');
    return a.some((x) => !/^https?:\/\//.test(x.href)) ? fail('Relative URLs in hreflang.') : pass('Absolute URLs.');
  }],
  ['i18n-hreflang-lang-mismatch', 8, 'hreflang matches page language', 'Make the self-referencing hreflang agree with <html lang>.', (p) => {
    const a = alternates(p);
    const l = p.$('html').attr('lang')?.split('-')[0]?.toLowerCase();
    if (!a.length || !l) return pass('Nothing to compare.');
    const self = a.find((x) => normUrl(abs(x.href, p.url)) === normUrl(p.url));
    return self && self.lang.toLowerCase() !== 'x-default' && self.lang.split('-')[0]!.toLowerCase() !== l ? warn(`hreflang says ${self.lang}, <html lang> says ${l}.`) : pass('They agree.');
  }],
  ['i18n-hreflang-multiple-methods', 6, 'One hreflang method', 'Declare hreflang in one place (HTML, header or sitemap).', (p) => (alternates(p).length && /hreflang=/i.test(p.headers['link'] ?? '') ? warn('hreflang in both HTML and HTTP headers.') : pass('Fine.'))],
  ['i18n-hreflang-x-default', 1, 'x-default alternate', 'Add an x-default hreflang for visitors whose language you do not cover.', (p) => {
    const a = alternates(p);
    return pass(!a.length ? 'None.' : a.some((x) => x.lang.toLowerCase() === 'x-default') ? 'x-default present.' : 'No x-default.');
  }],
  ['i18n-hreflang-to-broken', 10, 'hreflang targets live', '', (p) => (alternates(p).length ? na('Alternates are not fetched in a one-page audit.') : pass('None.'))],
  ['i18n-hreflang-to-non-canonical', 10, 'hreflang targets canonical', '', (p) => (alternates(p).length ? na('Alternates are not fetched in a one-page audit.') : pass('None.'))],
  ['i18n-hreflang-to-redirect', 8, 'hreflang targets not redirected', '', (p) => (alternates(p).length ? na('Alternates are not fetched in a one-page audit.') : pass('None.'))],
]);
