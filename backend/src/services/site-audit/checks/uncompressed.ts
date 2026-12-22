import { defineCheck, perPage } from './helpers.js';

export default defineCheck(
  {
    type: 'uncompressed_pages',
    category: 'Performance',
    severity: 'WARNING',
    difficulty: 'MODERATE',
    impact: 'MEDIUM',
    unit: 'page',
    label: 'served without text compression (gzip / brotli)',
    passedLabel: 'Text compression is on',
    explanation: {
      what: 'Your server sends these pages uncompressed (no gzip or brotli Content-Encoding).',
      why: 'Compression typically makes HTML 70–80% smaller, so pages download much faster.',
      fix: ['Turn on gzip or brotli in your web server (nginx gzip on; Apache mod_deflate) or CDN settings.'],
    },
    columns: [
      { key: 'htmlBytes', label: 'HTML size', format: 'bytes' },
      { key: 'encoding', label: 'Content-Encoding' },
    ],
  },
  (ctx) =>
    perPage(ctx, (p) => {
      if ((p.htmlBytes ?? 0) < ctx.t.compressionMinBytes) return null;
      return /\b(gzip|br|deflate|zstd)\b/i.test(p.contentEncoding ?? '') ? null : { htmlBytes: p.htmlBytes, encoding: p.contentEncoding ?? 'none' };
    }),
);
