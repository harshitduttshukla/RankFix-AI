import type { Check } from '../types.js';
// A. Crawlability
import pages4xx from './status-4xx.js';
import pages5xx from './status-5xx.js';
import unreachable from './unreachable-pages.js';
import redirects from './redirects.js';
import temporaryRedirects from './temporary-redirects.js';
import redirectChains from './redirect-chains.js';
import redirectLoops from './redirect-loops.js';
import linksToRedirects from './links-to-redirects.js';
import brokenInternal from './broken-internal-links.js';
import brokenExternal from './broken-external-links.js';
import brokenImages from './broken-images.js';
import robotsBlockedLinked from './robots-blocked-linked.js';
import noindexPages from './noindex-pages.js';
import blockedPagesLinked from './blocked-pages-linked.js';
import nofollowInternal from './nofollow-internal-links.js';
import orphanPages from './orphan-pages.js';
import singleIncoming from './single-incoming-link.js';
import deepPages from './deep-pages.js';
import unlinkedPagination from './unlinked-pagination.js';
// B. Site & security
import robotsTxt from './robots-txt.js';
import sitemap from './sitemap.js';
import sitemapBadUrls from './sitemap-bad-urls.js';
import httpPages from './http-pages.js';
import httpToHttps from './http-to-https.js';
import wwwDuplicate from './www-duplicate.js';
import mixedContent from './mixed-content.js';
import ssl from './ssl-certificate.js';
// C. Titles
import titleMissing from './title-missing.js';
import titleTooLong from './title-too-long.js';
import titleTooShort from './title-too-short.js';
import titleDuplicate from './title-duplicate.js';
import titleMultiple from './title-multiple.js';
// D. Meta descriptions
import metaMissing from './meta-missing.js';
import metaTooLong from './meta-too-long.js';
import metaTooShort from './meta-too-short.js';
import metaDuplicate from './meta-duplicate.js';
import metaMultiple from './meta-multiple.js';
// E. Headings & content
import h1Missing from './h1-missing.js';
import h1Multiple from './h1-multiple.js';
import h1Duplicate from './h1-duplicate.js';
import h1EqualsTitle from './h1-equals-title.js';
import lowWordCount from './low-word-count.js';
import lowTextRatio from './low-text-ratio.js';
import duplicateContent from './duplicate-content.js';
// F. URLs
import urlFormat from './url-format.js';
import urlTooLong from './url-too-long.js';
import urlTooManyParams from './url-too-many-params.js';
import urlTooManySegments from './url-too-many-segments.js';
import dynamicUrls from './dynamic-urls.js';
import urlNoKeyword from './url-no-keyword.js';
import parameterPatterns from './parameter-patterns.js';
// G. Canonical & indexing
import canonicalMissing from './canonical-missing.js';
import canonicalBadTarget from './canonical-invalid-target.js';
import canonicalMultiple from './canonical-multiple.js';
import canonicalMismatch from './canonical-mismatch.js';
// H. Performance
import slowPages from './slow-pages.js';
import largeHtml from './large-html.js';
import tooManyResources from './too-many-resources.js';
import uncompressed from './uncompressed.js';
// I. Images
import imagesMissingAlt from './images-missing-alt.js';
import imagesMissingDimensions from './images-missing-dimensions.js';
// J. Mobile, social & technical
import viewport from './viewport-missing.js';
import lang from './lang-missing.js';
import charset from './charset-missing.js';
import doctype from './doctype-missing.js';
import openGraph from './og-missing.js';
import twitterCard from './twitter-missing.js';
import structuredData from './structured-data-missing.js';
import jsonLdInvalid from './json-ld-invalid.js';
import hreflang from './hreflang-invalid.js';
import favicon from './favicon-missing.js';
import tooManyLinks from './too-many-links.js';

/** Every check, in report order. To add one: create a module with defineCheck(...) and list it here. */
export const CHECKS: Check[] = [
  pages4xx, pages5xx, unreachable, redirects, temporaryRedirects, redirectChains, redirectLoops, linksToRedirects,
  brokenInternal, brokenExternal, brokenImages, robotsBlockedLinked, noindexPages, blockedPagesLinked, nofollowInternal,
  orphanPages, singleIncoming, deepPages, unlinkedPagination,
  robotsTxt, sitemap, sitemapBadUrls, httpPages, httpToHttps, wwwDuplicate, mixedContent, ssl,
  titleMissing, titleTooLong, titleTooShort, titleDuplicate, titleMultiple,
  metaMissing, metaTooLong, metaTooShort, metaDuplicate, metaMultiple,
  h1Missing, h1Multiple, h1Duplicate, h1EqualsTitle, lowWordCount, lowTextRatio, duplicateContent,
  urlFormat, urlTooLong, urlTooManyParams, urlTooManySegments, dynamicUrls, urlNoKeyword, parameterPatterns,
  canonicalMissing, canonicalBadTarget, canonicalMultiple, canonicalMismatch,
  slowPages, largeHtml, tooManyResources, uncompressed,
  imagesMissingAlt, imagesMissingDimensions,
  viewport, lang, charset, doctype, openGraph, twitterCard, structuredData, jsonLdInvalid, hreflang, favicon, tooManyLinks,
];

export const CHECK_BY_TYPE = new Map(CHECKS.map((c) => [c.type, c]));

const dupes = CHECKS.map((c) => c.type).filter((t, i, a) => a.indexOf(t) !== i);
if (dupes.length) throw new Error(`Duplicate audit check types: ${dupes.join(', ')}`);

/** Public metadata (no run function), for the API and UI. */
export const checkMeta = (c: Check) => {
  const { run: _run, ...meta } = c;
  return meta;
};
