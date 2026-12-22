import { createHash } from 'node:crypto';

const MASK = (1n << 64n) - 1n;

function hash64(s: string): bigint {
  return BigInt(`0x${createHash('md5').update(s).digest('hex').slice(0, 16)}`) & MASK;
}

/**
 * 64-bit SimHash over the set of distinct 3-word shingles. Similar texts → few differing bits.
 * Each shingle counts once: otherwise a block repeated hundreds of times (e.g. URL-encoded HTML pasted into a
 * post, which splits into "20 20 20 …") outweighs the real text and makes unrelated pages look identical.
 */
export function simhash(text: string): string {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const v = new Array<number>(64).fill(0);
  const shingles = new Set(words.length < 3 ? [words.join(' ')] : words.slice(0, -2).map((_, i) => `${words[i]} ${words[i + 1]} ${words[i + 2]}`));
  for (const sh of shingles) {
    const h = hash64(sh);
    for (let b = 0; b < 64; b++) v[b]! += (h >> BigInt(b)) & 1n ? 1 : -1;
  }
  let out = 0n;
  for (let b = 0; b < 64; b++) if (v[b]! > 0) out |= 1n << BigInt(b);
  return out.toString(16).padStart(16, '0');
}

/** Similarity 0..1 between two SimHashes (1 - Hamming distance / 64). */
export function simhashSimilarity(a: string, b: string): number {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let bits = 0;
  while (x) {
    bits += Number(x & 1n);
    x >>= 1n;
  }
  return 1 - bits / 64;
}
