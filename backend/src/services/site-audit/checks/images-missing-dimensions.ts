import { defineCheck } from './helpers.js';
import type { AffectedItem } from '../types.js';

export default defineCheck(
  {
    type: 'images_missing_dimensions',
    category: 'Images',
    severity: 'RECOMMENDATION',
    difficulty: 'EASY',
    impact: 'LOW',
    unit: 'image',
    label: 'images without width and height (layout shift risk)',
    passedLabel: 'Images declare their size',
    explanation: {
      what: 'These images have no width/height attributes (or CSS size), so the browser does not know how much space to reserve.',
      why: 'The page jumps as images load (Cumulative Layout Shift), a Core Web Vitals metric.',
      fix: ['Add width and height attributes matching the image\'s aspect ratio; CSS can still make it responsive.'],
    },
    columns: [
      { key: 'image', label: 'Image', format: 'url' },
      { key: 'missing', label: 'Missing' },
    ],
  },
  (ctx) => {
    const affected: AffectedItem[] = [];
    for (const p of ctx.pages) {
      for (const img of p.html.images) {
        if (img.hasWidth && img.hasHeight) continue;
        const missing = [!img.hasWidth && 'width', !img.hasHeight && 'height'].filter(Boolean).join(' + ');
        affected.push({ url: p.url, key: `${p.url}|${img.src}`, details: { image: img.src, missing } });
      }
    }
    return { affected };
  },
);
