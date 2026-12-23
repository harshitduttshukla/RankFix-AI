import type { CheerioAPI } from 'cheerio';
import { category, describe, fail, na, pass, plural, vb, visibleText, warn, words } from './helpers.js';
import type { PageData } from '../types.js';

const imgs = (p: PageData) => p.r$('img').filter((_, el) => !/^data:/.test(p.r$(el).attr('src') ?? '') || (p.r$(el).attr('src') ?? '').length > 200);
const src = ($: CheerioAPI, el: Parameters<CheerioAPI>[0]) => $(el).attr('src') ?? $(el).attr('data-src') ?? '';
const GENERIC_ALT = /^(image|img|photo|picture|pic|graphic|icon|logo|banner|untitled|placeholder|default|thumbnail|dsc\d*|img_?\d+|\d+)(\.\w+)?$/i;

export const IMAGE_RULES = category('images', [
  ['images-alt-present', 20, 'Images have alt text', 'Add an alt attribute to every <img>: describe it, or alt="" if it is decorative.', (p) => {
    const all = imgs(p);
    if (!all.length) return pass('No images on the page.');
    const missing = all.filter((_, el) => p.r$(el).attr('alt') === undefined).map((_, el) => src(p.r$, el)).get();
    return missing.length ? fail(`${missing.length} of ${plural(all.length, 'image')} have no alt attribute.`, missing) : pass(`All ${plural(all.length, 'image')} have alt attributes.`);
  }],
  ['images-alt-quality', 15, 'Descriptive alt text', 'Replace generic alt text ("image", file names) with a short description.', (p) => {
    const withAlt = imgs(p).filter((_, el) => Boolean(p.r$(el).attr('alt')?.trim()));
    if (!withAlt.length) return pass('No alt text to judge.');
    const generic = withAlt.filter((_, el) => GENERIC_ALT.test(p.r$(el).attr('alt')!.trim())).map((_, el) => `"${p.r$(el).attr('alt')}" ${src(p.r$, el)}`).get();
    return generic.length ? warn(`${plural(generic.length, 'image')} with generic alt text.`, generic) : pass('Alt text is descriptive.');
  }],
  ['images-broken', 15, 'No broken images', 'Fix or remove images that return errors.', (p) => {
    if (!p.imageChecks.length) return pass('No images to check.');
    const broken = p.imageChecks.filter((c) => c.status >= 400 || c.status === 0);
    return broken.length ? fail(`${plural(broken.length, 'image')} failed to load.`, broken.map((b) => `${b.status || 'failed'} ${b.url}`)) : pass(`${plural(p.imageChecks.length, 'image')} checked, all load.`);
  }],
  ['images-dimensions', 15, 'Image dimensions set', 'Add width and height attributes to images so the layout does not shift.', (p) => {
    const all = imgs(p);
    if (!all.length) return pass('No images.');
    const missing = all.filter((_, el) => !(p.r$(el).attr('width') && p.r$(el).attr('height')) && !/aspect-ratio|width\s*:\s*\d+px[^;]*;?\s*height\s*:\s*\d+px/i.test(p.r$(el).attr('style') ?? '')).map((_, el) => src(p.r$, el)).get();
    return missing.length ? warn(`${missing.length} of ${plural(all.length, 'image')} lack width and height.`, missing) : pass('Every image has dimensions.');
  }],
  ['images-lazy-loading', 10, 'Offscreen images lazy-load', 'Add loading="lazy" to images below the fold.', (p) => {
    const all = imgs(p);
    if (all.length <= 3) return pass('Few images; nothing to defer.');
    const below = all.slice(3);
    const eager = below.filter((_, el) => p.r$(el).attr('loading') !== 'lazy' && !p.r$(el).attr('data-src')).map((_, el) => src(p.r$, el)).get();
    return eager.length > below.length / 2 ? warn(`${eager.length} of ${below.length} lower images load eagerly.`, eager) : pass('Lower images lazy-load.');
  }],
  ['images-modern-format', 10, 'Modern image formats', 'Serve WebP or AVIF (with <picture> fallbacks if needed).', (p) => {
    const all = imgs(p);
    if (!all.length) return pass('No images.');
    const legacy = all.filter((_, el) => /\.(jpe?g|png|gif|bmp)(\?|$)/i.test(src(p.r$, el)) && !p.r$(el).closest('picture').find('source[type="image/webp"], source[type="image/avif"]').length).map((_, el) => src(p.r$, el)).get();
    return legacy.length > all.length / 2 ? warn(`${plural(legacy.length, 'image')} in JPEG/PNG/GIF only.`, legacy) : pass('Images use modern formats.');
  }],
  ['images-picture-element', 10, 'Picture elements valid', 'Give every <picture> an <img> fallback.', (p) => {
    const pics = p.r$('picture');
    if (!pics.length) return pass('No <picture> elements.');
    const bad = pics.filter((_, el) => !p.r$(el).find('img').length).length;
    return bad ? fail(`${plural(bad, '<picture>')} without an <img>.`) : pass('Every <picture> has an <img>.');
  }],
  ['images-responsive', 10, 'Responsive images', 'Use srcset/sizes so phones download smaller images.', (p) => {
    const all = imgs(p).filter((_, el) => !/\.svg(\?|$)/i.test(src(p.r$, el)) && Number(p.r$(el).attr('width') ?? 999) > 150);
    if (!all.length) return pass('No large raster images.');
    const fixed = all.filter((_, el) => !p.r$(el).attr('srcset') && !p.r$(el).closest('picture').length).length;
    return fixed > all.length / 2 ? warn(`${fixed} of ${plural(all.length, 'image')} have no srcset.`) : pass('Images are responsive.');
  }],
  ['images-size', 10, 'Image file size', 'Compress images to under 200 KB each.', (p) => {
    if (!p.imageChecks.length) return pass('No images checked.');
    const big = p.imageChecks.filter((c) => c.bytes > 200 * 1024);
    return big.length ? warn(`${plural(big.length, 'image')} over 200 KB.`, big.map((b) => `${Math.round(b.bytes / 1024)} KB ${b.url}`)) : pass('Images are under 200 KB.');
  }],
  ['images-alt-length', 6, 'Alt text length', 'Keep alt text under 125 characters.', (p) => {
    const long = imgs(p).filter((_, el) => (p.r$(el).attr('alt') ?? '').length > 125).map((_, el) => src(p.r$, el)).get();
    return long.length ? warn(`${plural(long.length, 'image')} with alt text over 125 characters.`, long) : pass('Alt text is concise.');
  }],
  ['images-background-seo', 5, 'Content images in HTML', 'Use <img> for meaningful images; CSS backgrounds are not indexed.', (p) => {
    const bg = p.r$('[style*="background-image" i]').filter((_, el) => /url\(/i.test(p.r$(el).attr('style') ?? '')).length;
    return bg > 3 ? warn(`${bg} elements use CSS background images; search engines do not index them.`) : pass('Fine.');
  }],
  ['images-figure-captions', 5, 'Figures have captions', 'Add <figcaption> to <figure> elements.', (p) => {
    const f = p.r$('figure');
    if (!f.length) return pass('No figures.');
    const bare = f.filter((_, el) => !p.r$(el).find('figcaption').length).length;
    return bare ? warn(`${plural(bare, 'figure')} without a caption.`) : pass('Figures have captions.');
  }],
  ['images-filename-quality', 5, 'Descriptive file names', 'Name image files with words (red-sofa.jpg), not camera codes.', (p) => {
    const bad = imgs(p).map((_, el) => src(p.r$, el)).get().filter((s) => /(?:^|\/)(?:img|dsc|image|photo|screenshot|untitled|pxl)?[-_ ]?\d{3,}[^/]*\.(jpe?g|png|webp|gif)(\?|$)/i.test(s));
    return bad.length ? warn(`${plural(bad.length, 'image')} with non-descriptive file names.`, bad) : pass('File names are descriptive.');
  }],
  ['images-inline-svg-size', 5, 'Inline SVGs small', 'Move large inline SVGs to cached files.', (p) => {
    const big = p.$('svg').filter((_, el) => (p.$.html(el) ?? '').length > 20 * 1024).length;
    return big ? warn(`${plural(big, 'inline SVG')} over 20 KB.`) : pass('Inline SVGs are small.');
  }],
]);

/* ---------------------------------------------------------------- accessibility */

const VALID_ROLES = new Set('alert alertdialog application article banner button cell checkbox columnheader combobox complementary contentinfo definition dialog directory document feed figure form grid gridcell group heading img link list listbox listitem log main marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note option presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status switch tab table tablist tabpanel term textbox timer toolbar tooltip tree treegrid treeitem generic paragraph'.split(' '));
const GENERIC_LINK = /^(click here|here|read more|more|learn more|link|this|go|details|continue)$/i;
const accName = ($: CheerioAPI, el: Parameters<CheerioAPI>[0]) => ($(el).attr('aria-label') ?? '').trim() || ($(el).attr('aria-labelledby') ? 'x' : '') || $(el).text().trim() || ($(el).attr('title') ?? '').trim() || ($(el).find('img[alt]').attr('alt') ?? '').trim();

export const A11Y_RULES = category('a11y', [
  ['a11y-aria-labels', 10, 'Interactive elements named', 'Give icon-only buttons and links an aria-label.', (p) => {
    const unnamed = p.r$('a[href], button, [role="button"], [role="link"]').filter((_, el) => !accName(p.r$, el) && !p.r$(el).find('svg title').length).map((_, el) => describe(p.r$, el)).get();
    if (!unnamed.length) return pass('Every link and button has an accessible name.');
    return unnamed.length > 5 ? fail(`${plural(unnamed.length, 'link/button')} with no accessible name.`, unnamed) : warn(`${plural(unnamed.length, 'link/button')} with no accessible name.`, unnamed);
  }],
  ['a11y-form-labels', 10, 'Form fields labelled', 'Connect every input to a <label for>, or give it aria-label.', (p) => {
    const fields = p.r$('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea');
    if (!fields.length) return pass('No form fields.');
    const bare = fields.filter((_, el) => {
      const id = p.r$(el).attr('id');
      return !(id && p.r$(`label[for="${id}"]`).length) && !p.r$(el).closest('label').length && !p.r$(el).attr('aria-label') && !p.r$(el).attr('aria-labelledby') && !p.r$(el).attr('title');
    }).map((_, el) => describe(p.r$, el)).get();
    if (!bare.length) return pass('Every field is labelled.');
    return bare.length > fields.length / 2 ? fail(`${bare.length} of ${plural(fields.length, 'field')} have no label.`, bare) : warn(`${bare.length} of ${plural(fields.length, 'field')} have no label.`, bare);
  }],
  ['a11y-zoom-disabled', 10, 'Zoom allowed', 'Remove user-scalable=no and maximum-scale=1 from the viewport tag.', (p) => {
    const v = p.$('meta[name="viewport" i]').attr('content') ?? '';
    if (!v) return pass('No viewport tag.');
    return /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/i.test(v) ? fail('The viewport tag stops people from zooming.') : pass('Zoom is allowed.');
  }],
  ['a11y-aria-hidden-body', 8, 'Body not hidden', 'Remove aria-hidden="true" from <body>.', (p) => (p.r$('body[aria-hidden="true"]').length ? fail('aria-hidden on <body> hides the whole page from screen readers.') : pass('Fine.'))],
  ['a11y-color-contrast', 8, 'Text contrast', 'Use text colours with at least 4.5:1 contrast.', () => na('Needs per-element colour sampling.')],
  ['a11y-focus-visible', 8, 'Focus outline visible', 'Do not remove :focus outlines without a visible replacement.', (p) => (p.rendered?.outlineNone || /:focus\s*{[^}]*outline\s*:\s*(none|0)/i.test(p.$('style').text()) ? warn('CSS removes the keyboard focus outline.') : pass('Focus outlines are kept.'))],
  ['a11y-heading-order', 8, 'Heading order', 'Start with an H1 and do not skip heading levels.', (p) => {
    const levels = p.r$('h1,h2,h3,h4,h5,h6').map((_, el) => Number((p.r$(el).prop('tagName') as string).slice(1))).get();
    if (!levels.length) return warn('No headings.');
    const skips = levels.filter((l, i) => i > 0 && l > levels[i - 1]! + 1).length;
    if (skips > 2) return fail(`${plural(skips, 'skipped heading level')}.`);
    return skips ? warn(`${plural(skips, 'skipped heading level')}.`) : pass('Headings go in order.');
  }],
  ['a11y-link-text', 8, 'Meaningful link text', 'Replace "click here" and "read more" with text that says where the link goes.', (p) => {
    const generic = p.r$('a[href]').filter((_, el) => GENERIC_LINK.test(p.r$(el).text().trim()) && !p.r$(el).attr('aria-label')).map((_, el) => `"${p.r$(el).text().trim()}" → ${p.r$(el).attr('href')}`).get();
    if (!generic.length) return pass('Link text is meaningful.');
    return generic.length > 5 ? fail(`${plural(generic.length, 'link')} with generic text.`, generic) : warn(`${plural(generic.length, 'link')} with generic text.`, generic);
  }],
  ['a11y-video-captions', 8, 'Videos captioned', 'Add a captions <track> to videos.', (p) => {
    const v = p.r$('video');
    if (!v.length) return pass('No videos.');
    const bare = v.filter((_, el) => !p.r$(el).find('track[kind="captions"], track[kind="subtitles"]').length && p.r$(el).attr('muted') === undefined).length;
    return bare ? warn(`${plural(bare, 'video')} without captions.`) : pass('Videos have captions.');
  }],
  ['a11y-button-name', 6, 'Buttons named', 'Give every button visible text or an aria-label.', (p) => {
    const b = p.r$('button, input[type="submit"], input[type="button"]').filter((_, el) => !accName(p.r$, el) && !(p.r$(el).attr('value') ?? '').trim()).map((_, el) => describe(p.r$, el)).get();
    return b.length ? warn(`${plural(b.length, 'button')} without a name.`, b) : pass('Buttons are named.');
  }],
  ['a11y-landmark-regions', 6, 'Landmark regions', 'Wrap the page in <header>, <nav>, <main> and <footer>.', (p) => {
    const missing = ['header', 'nav', 'main', 'footer'].filter((t) => !p.r$(`${t}, [role="${{ header: 'banner', nav: 'navigation', main: 'main', footer: 'contentinfo' }[t]}"]`).length);
    return missing.length ? warn(`Missing landmarks: ${missing.join(', ')}.`) : pass('All main landmarks present.');
  }],
  ['a11y-skip-link', 6, 'Skip link', 'Add a "Skip to content" link as the first focusable element.', (p) => (p.r$('a[href^="#"]').slice(0, 5).filter((_, el) => /skip|main|content/i.test(`${p.r$(el).text()} ${p.r$(el).attr('href')}`)).length ? pass('A skip link is present.') : warn('No skip-to-content link.'))],
  ['a11y-table-headers', 6, 'Tables have headers', 'Use <th> cells in data tables.', (p) => {
    const t = p.r$('table').filter((_, el) => p.r$(el).find('tr').length > 1 && p.r$(el).attr('role') !== 'presentation');
    if (!t.length) return pass('No data tables.');
    const bare = t.filter((_, el) => !p.r$(el).find('th').length).length;
    return bare ? (bare === t.length ? fail(`${plural(bare, 'table')} without header cells.`) : warn(`${plural(bare, 'table')} without header cells.`)) : pass('Tables have headers.');
  }],
  ['a11y-touch-targets', 6, 'Tap targets big enough', 'Make links and buttons at least 24×24px on phones.', (p) => {
    if (!p.rendered) return na('Needs a browser render.');
    const s = p.rendered.mobile.smallTapTargets;
    return s.length > 5 ? warn(`${plural(s.length, 'tap target')} smaller than 24px.`, s) : pass('Tap targets are large enough.');
  }],
  ['a11y-aria-valid', 5, 'Valid ARIA roles', 'Use only valid ARIA role values.', (p) => {
    const bad = p.r$('[role]').map((_, el) => p.r$(el).attr('role')!.trim().split(/\s+/)[0]!).get().filter((r) => r && !VALID_ROLES.has(r));
    return bad.length ? fail(`Invalid roles: ${[...new Set(bad)].join(', ')}.`) : pass('ARIA roles are valid.');
  }],
  ['a11y-empty-heading', 5, 'No empty headings', 'Remove empty heading tags or give them text.', (p) => {
    const e = p.r$('h1,h2,h3,h4,h5,h6').filter((_, el) => !p.r$(el).text().trim() && !p.r$(el).find('img[alt]').length).length;
    return e ? fail(`${plural(e, 'empty heading')}.`) : pass('No empty headings.');
  }],
  ['a11y-iframe-title', 5, 'Iframes titled', 'Give every <iframe> a title attribute.', (p) => {
    const f = p.r$('iframe');
    if (!f.length) return pass('No iframes.');
    const bare = f.filter((_, el) => !p.r$(el).attr('title')).length;
    return bare ? fail(`${plural(bare, 'iframe')} without a title.`) : pass('Iframes have titles.');
  }],
  ['a11y-main-landmark', 5, 'One main landmark', 'Wrap the primary content in a single <main>.', (p) => {
    const n = p.r$('main, [role="main"]').length;
    if (!n) return fail('No <main> landmark.');
    return n > 1 ? warn(`${n} main landmarks.`) : pass('One <main>.');
  }],
  ['a11y-aria-hidden-focusable', 4, 'Hidden elements not focusable', 'Add tabindex="-1" to focusable elements inside aria-hidden regions.', (p) => {
    const n = p.r$('[aria-hidden="true"] a[href], [aria-hidden="true"] button, [aria-hidden="true"] input').filter((_, el) => p.r$(el).attr('tabindex') !== '-1').length;
    return n ? fail(`${plural(n, 'focusable element')} inside aria-hidden regions.`) : pass('Fine.');
  }],
  ['a11y-aria-required', 4, 'Required ARIA attributes', 'Add the attributes each role needs (e.g. aria-checked on role=checkbox).', (p) => {
    const req: Record<string, string> = { checkbox: 'aria-checked', switch: 'aria-checked', slider: 'aria-valuenow', combobox: 'aria-expanded', heading: 'aria-level', scrollbar: 'aria-valuenow' };
    const bad = p.r$('[role]').filter((_, el) => {
      const r = p.r$(el).attr('role')!;
      return Boolean(req[r]) && p.r$(el).attr(req[r]!) === undefined && !(r === 'checkbox' && p.r$(el).is('input'));
    }).length;
    return bad ? warn(`${plural(bad, 'element')} missing a required ARIA attribute.`) : pass('Fine.');
  }],
  ['a11y-duplicate-id', 4, 'Unique IDs', 'Give every element a unique id.', (p) => {
    const ids = p.r$('[id]').map((_, el) => p.r$(el).attr('id')).get();
    const dup = [...new Set(ids.filter((x, i) => ids.indexOf(x) !== i))];
    if (!dup.length) return pass('IDs are unique.');
    const referenced = dup.filter((d) => p.r$(`label[for="${d}"], [aria-labelledby~="${d}"], [aria-describedby~="${d}"], [aria-controls~="${d}"]`).length);
    return referenced.length ? fail(`Duplicate IDs used by labels or ARIA: ${referenced.join(', ')}.`, referenced) : warn(`${plural(dup.length, 'duplicate ID')}.`, dup);
  }],
  ['a11y-identical-links-purpose', 4, 'Same text, same target', 'Links with the same text should go to the same place.', (p) => {
    const m = new Map<string, Set<string>>();
    p.r$('a[href]').each((_, el) => {
      const t = p.r$(el).text().trim().toLowerCase();
      if (t.length < 2) return;
      (m.get(t) ?? m.set(t, new Set()).get(t)!).add(p.r$(el).attr('href')!);
    });
    const amb = [...m].filter(([, s]) => s.size > 1).map(([t]) => t);
    return amb.length > 2 ? warn(`${plural(amb.length, 'link text')} ${vb(amb.length, 'leads', 'lead')} to different places.`, amb) : pass('Fine.');
  }],
  ['a11y-input-image-alt', 4, 'Image buttons have alt', 'Add alt text to <input type="image">.', (p) => {
    const i = p.r$('input[type="image"]');
    if (!i.length) return pass('None.');
    return i.filter((_, el) => !p.r$(el).attr('alt')).length ? fail('Image buttons without alt text.') : pass('Fine.');
  }],
  ['a11y-list-structure', 4, 'Valid lists', 'Put <li> only inside <ul>, <ol> or <menu>.', (p) => {
    const bad = p.r$('li').filter((_, el) => !p.r$(el).parent().is('ul, ol, menu')).length;
    return bad ? fail(`${plural(bad, '<li>')} outside a list.`) : pass('Lists are well formed.');
  }],
  ['a11y-autocomplete', 3, 'Autocomplete on personal fields', 'Add autocomplete (email, name, tel) to personal-data fields.', (p) => {
    const f = p.r$('input[type="email"], input[type="tel"], input[name*="name" i]').filter((_, el) => !p.r$(el).attr('autocomplete')).length;
    return f ? warn(`${plural(f, 'personal field')} without autocomplete.`) : pass('Fine.');
  }],
  ['a11y-form-multiple-labels', 3, 'One label per field', 'Connect each field to a single <label>.', (p) => {
    const counts = new Map<string, number>();
    p.r$('label[for]').each((_, el) => void counts.set(p.r$(el).attr('for')!, (counts.get(p.r$(el).attr('for')!) ?? 0) + 1));
    const m = [...counts].filter(([, n]) => n > 1).length;
    return m ? warn(`${plural(m, 'field')} with several labels.`) : pass('Fine.');
  }],
  ['a11y-label-name-mismatch', 3, 'Visible label in accessible name', 'Include the visible text in the aria-label.', (p) => {
    const bad = p.r$('a[aria-label], button[aria-label]').filter((_, el) => {
      const v = p.r$(el).text().trim().toLowerCase();
      return v.length > 2 && !p.r$(el).attr('aria-label')!.toLowerCase().includes(v);
    }).length;
    return bad ? warn(`${plural(bad, 'control')} whose aria-label omits the visible text.`) : pass('Fine.');
  }],
  ['a11y-object-alt', 3, 'Objects have text alternatives', 'Add a text alternative to <object> elements.', (p) => {
    const o = p.r$('object');
    if (!o.length) return pass('None.');
    return o.filter((_, el) => !p.r$(el).text().trim() && !p.r$(el).attr('aria-label')).length ? fail('An <object> has no text alternative.') : pass('Fine.');
  }],
  ['a11y-presentation-role-conflict', 3, 'Presentational elements not focusable', 'Do not make role="presentation" elements focusable.', (p) => (p.r$('[role="presentation"][tabindex], [role="none"][tabindex]').length ? warn('A presentational element is focusable.') : pass('Fine.'))],
  ['a11y-redundant-alt', 3, 'Alt text not redundant', 'Drop "image of" / "picture of" from alt text.', (p) => {
    const r = p.r$('img[alt]').filter((_, el) => /\b(image|picture|photo|graphic) of\b/i.test(p.r$(el).attr('alt')!)).length;
    return r ? warn(`${plural(r, 'alt text')} ${vb(r, 'starts', 'start')} with "image of".`) : pass('Fine.');
  }],
  ['a11y-svg-img-alt', 3, 'SVG images named', 'Give role="img" SVGs a <title> or aria-label.', (p) => {
    const s = p.r$('svg[role="img"]');
    if (!s.length) return pass('None.');
    return s.filter((_, el) => !p.r$(el).attr('aria-label') && !p.r$(el).find('title').length && !p.r$(el).attr('aria-labelledby')).length ? fail('SVG images without a name.') : pass('Fine.');
  }],
  ['a11y-table-caption', 3, 'Tables captioned', 'Add a <caption> to data tables.', (p) => {
    const t = p.r$('table').filter((_, el) => p.r$(el).find('th').length > 0);
    return t.filter((_, el) => !p.r$(el).find('caption').length && !p.r$(el).attr('aria-label')).length ? warn('Data tables without captions.') : pass('Fine.');
  }],
  ['a11y-xml-lang-mismatch', 3, 'lang and xml:lang agree', 'Make lang and xml:lang the same.', (p) => {
    const a = p.$('html').attr('lang');
    const b = p.$('html').attr('xml:lang');
    if (!a || !b) return pass('Fine.');
    return a.split('-')[0]!.toLowerCase() === b.split('-')[0]!.toLowerCase() ? pass('They agree.') : warn(`lang="${a}" but xml:lang="${b}".`);
  }],
  ['a11y-accesskey-unique', 2, 'Unique access keys', 'Give each accesskey a different key.', (p) => {
    const k = p.r$('[accesskey]').map((_, el) => p.r$(el).attr('accesskey')).get();
    return k.length !== new Set(k).size ? warn('Duplicate access keys.') : pass('Fine.');
  }],
  ['a11y-valid-lang-element', 2, 'Valid lang on elements', 'Use valid language codes in lang attributes.', (p) => {
    const l = p.r$('body [lang]').map((_, el) => p.r$(el).attr('lang')).get();
    if (!l.length) return pass('None.');
    return l.filter((x) => !/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(x)).length ? warn('Invalid lang values on elements.') : pass('Fine.');
  }],
]);

/* ---------------------------------------------------------------- mobile */

export const MOBILE_RULES = category('mobile', [
  ['mobile-font-size', 15, 'Readable text size', 'Use a base font size of at least 16px and nothing under 12px.', (p) => {
    if (!p.rendered) return na('Needs a browser render.');
    const s = p.rendered.mobile.smallTextShare;
    if (s > 0.4) return fail(`${Math.round(s * 100)}% of the text is smaller than 12px on a phone.`);
    return s > 0.15 ? warn(`${Math.round(s * 100)}% of the text is smaller than 12px on a phone.`) : pass('Text is readable on a phone.');
  }],
  ['mobile-horizontal-scroll', 15, 'No sideways scrolling', 'Stop elements overflowing the screen: max-width:100% on media, wrap long words, flexible layouts.', (p) => {
    if (!p.rendered) return na('Needs a browser render.');
    const m = p.rendered.mobile;
    const over = m.scrollWidth - m.viewportWidth;
    if (over > 40) return fail(`The page is ${over}px wider than a phone screen.`, m.overflowing);
    return over > 4 || m.overflowing.length ? warn('Some elements overflow a phone screen.', m.overflowing) : pass('Fits a phone screen.');
  }],
  ['mobile-interstitials', 10, 'No intrusive popups', 'Avoid overlays that cover the content on phones (Google demotes them).', (p) => {
    if (!p.rendered) return na('Needs a browser render.');
    const i = p.rendered.mobile.interstitial;
    return i ? warn(`A fixed overlay covers most of the screen (${i}).`) : pass('No intrusive overlay.');
  }],
  ['mobile-parity-content', 10, 'Same content on mobile', 'Show the same main content on phones as on desktop.', (p) => {
    if (!p.rendered) return na('Needs a browser render.');
    const desktop = words(visibleText(p.$)).length;
    if (desktop < 100) return pass('Little content to compare.');
    const mobile = p.rendered.mobile.words;
    if (mobile < desktop * 0.5) return fail(`The phone view shows ${mobile} words; the HTML has ${desktop}.`);
    return mobile < desktop * 0.7 ? warn(`The phone view shows ${mobile} of ${desktop} words.`) : pass('Phones see the same content.');
  }],
  ['mobile-viewport-content', 10, 'Viewport settings', 'Use content="width=device-width, initial-scale=1".', (p) => {
    const v = p.$('meta[name="viewport" i]').attr('content');
    if (!v) return na('No viewport tag.');
    return /width\s*=\s*device-width/i.test(v) && /initial-scale\s*=\s*1/i.test(v) ? pass(v) : warn(`Viewport is "${v}".`);
  }],
  ['mobile-viewport-width', 10, 'Viewport not fixed-width', 'Use width=device-width instead of a fixed pixel width.', (p) => {
    const v = p.$('meta[name="viewport" i]').attr('content');
    if (!v) return pass('No viewport tag.');
    return /width\s*=\s*\d+/i.test(v) ? fail(`The viewport has a fixed width (${v}).`) : pass('Viewport adapts to the device.');
  }],
  ['mobile-image-maps', 8, 'No image maps', 'Replace <map>/<area> image maps with normal links.', (p) => (p.r$('map, area').length ? warn('The page uses image maps.') : pass('No image maps.'))],
  ['mobile-multiple-viewports', 8, 'One viewport tag', 'Keep a single viewport meta tag.', (p) => (p.$('meta[name="viewport" i]').length > 1 ? fail('Several viewport tags.') : pass('One viewport tag at most.'))],
]);
