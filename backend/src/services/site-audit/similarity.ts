/**
 * Near-duplicate detection with MinHash over distinct 3-word shingles.
 *
 * The share of equal MinHash values between two signatures estimates the Jaccard similarity of the two pages'
 * shingle sets (the share of 3-word phrases they have in common). Unlike the 64-bit SimHash used before, this is
 * an actual percentage of shared text: short template pages that differ only in a city name and a few lines
 * (around half their phrases in common) no longer read as 90%+ similar.
 *
 * Each shingle counts once: otherwise a block repeated hundreds of times (e.g. URL-encoded HTML pasted into a
 * post, which splits into "20 20 20 …") outweighs the real text and makes unrelated pages look identical.
 */

/** Number of hash functions. The estimate's standard error is about sqrt(J(1-J)/128): ±3 points around 85%. */
export const MINHASH_SIZE = 128;

function mix32(x: number): number {
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return x >>> 0;
}

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const SEEDS = Uint32Array.from({ length: MINHASH_SIZE }, (_, i) => mix32(0x9e3779b9 ^ Math.imul(i + 1, 0x85ebca6b)));

/** Distinct 3-word shingles of a text (one shingle for texts under three words). */
export function shingles(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.length < 3 ? [words.join(' ')] : words.slice(0, -2).map((_, i) => `${words[i]} ${words[i + 1]} ${words[i + 2]}`));
}

/** MinHash signature of a text, base64-encoded (128 × 32-bit values). Null for a text without words. */
export function minhash(text: string): string | null {
  const set = shingles(text);
  if (set.size === 1 && set.has('')) return null;
  const mins = new Uint32Array(MINHASH_SIZE).fill(0xffffffff);
  for (const sh of set) {
    const h = fnv1a(sh);
    for (let i = 0; i < MINHASH_SIZE; i++) {
      const v = mix32(h ^ SEEDS[i]!);
      if (v < mins[i]!) mins[i] = v;
    }
  }
  return Buffer.from(mins.buffer).toString('base64');
}

/** Decodes a signature from minhash(); null when it is missing or malformed (e.g. facts stored by an older version). */
export function decodeMinhash(sig: string | null | undefined): Uint32Array | null {
  if (!sig) return null;
  const buf = Buffer.from(sig, 'base64');
  if (buf.length !== MINHASH_SIZE * 4) return null;
  const out = new Uint32Array(MINHASH_SIZE);
  for (let i = 0; i < MINHASH_SIZE; i++) out[i] = buf.readUInt32LE(i * 4);
  return out;
}

/** Estimated Jaccard similarity (0..1) of the shingle sets behind two decoded signatures. */
export function minhashSimilarity(a: Uint32Array, b: Uint32Array): number {
  let same = 0;
  for (let i = 0; i < MINHASH_SIZE; i++) if (a[i] === b[i]) same++;
  return same / MINHASH_SIZE;
}
