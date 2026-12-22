import { defineCheck } from './helpers.js';
import type { AffectedItem } from '../types.js';

export default defineCheck(
  {
    type: 'images_missing_alt',
    category: 'Images',
    severity: 'WARNING',
    difficulty: 'EASY',
    impact: 'MEDIUM',
    unit: 'image',
    label: 'images without alt text',
    passedLabel: 'Images have alt text',
    explanation: {
      what: 'These <img> tags have no alt attribute at all. (alt="" is fine: it marks a decorative image.)',
      why: 'Alt text is read by screen readers and is how search engines understand images for image search.',
      fix: ['Add a short description of what the image shows: alt="Red trail running shoes on a rock".', 'Use alt="" for purely decorative images.'],
    },
    columns: [{ key: 'image', label: 'Image', format: 'url' }],
  },
  (ctx) => {
    const affected: AffectedItem[] = [];
    for (const p of ctx.pages) for (const img of p.html.images) if (img.alt === null) affected.push({ url: p.url, key: `${p.url}|${img.src}`, details: { image: img.src } });
    return { affected };
  },
);
