import { fold } from "@utopia/util/text";
// ADR 0066: near-spelling ranking in pure JS (hashed character n-grams, signed, int8, 64 dims, ~0 KB).
const DIM = 64;
const h32 = (s: string, i: number, n: number) => { let h = 2166136261; for (let k = i; k < i + n; k++) { h ^= s.charCodeAt(k); h = Math.imul(h, 16777619); } return h >>> 0; };

/** Hashed bag of 3-grams per word (with word edges), random-projection signs; similar spellings and shared stems land close. */
export const hashEmbedder = {
  dim: DIM,
  /** A unit-length vector as int8 (x127). */
  embed(text: string): Int8Array {
    const acc = new Float32Array(DIM);
    for (const w of fold(text).split(/[^\p{L}\p{N}]+/u)) {
      if (!w) continue;
      const p = `^${w}$`;
      for (let i = 0; i + 3 <= p.length; i++) { const h = h32(p, i, 3); acc[h % DIM] += h & 0x10000 ? 1 : -1; }
    }
    const n = Math.hypot(...acc) || 1;
    return Int8Array.from(acc, (x) => Math.round((x / n) * 127));
  },
};

export const cosine = (a: Int8Array, b: Int8Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s / (127 * 127); };
