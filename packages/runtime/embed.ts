import { loadFamily } from "@utopia/runtime/toolload";

/**
 * Meaning, as a tool (ADR 0039): model2vec's static vectors ship as the signed tools family `embed`, fetched and checked on first use
 * like any family and kept for offline use. Nothing here is in the app but this wrapper. When the tool can't be had (offline the
 * first time, a phone without it, switched off), every caller falls back to matching words, as before.
 */
const FAM = "embed", cache = new Map<string, Float32Array>(), no = async (): Promise<never> => { throw new Error("no files"); };
const unit = (v: number[]) => { const f = Float32Array.from(v), n = Math.hypot(...f) || 1; return f.map((x) => x / n); };
const dot = (a: Float32Array, b: Float32Array) => a.reduce((s, x, i) => s + x * b[i], 0);

/** Vectors for texts (unit length), one per text. Throws when the tool isn't available. */
export async function embed(texts: string[]): Promise<Float32Array[]> {
  const miss = [...new Set(texts)].filter((t) => !cache.has(t));
  if (miss.length) {
    const out = await (await loadFamily(FAM)).run("embed", { texts: JSON.stringify(miss) }, { read: no, write: no });
    if (!out.ok) throw new Error(out.text);
    (JSON.parse(out.text) as number[][]).forEach((v, i) => cache.set(miss[i], unit(v)));
  }
  return texts.map((t) => cache.get(t)!);
}

/** `items` nearest the query first, by meaning: {i: index in items, score}. Throws when the tool isn't available (callers fall back to words). */
export async function closest(query: string, items: string[], max = 10) {
  const [q, ...v] = await embed([query, ...items]);
  return v.map((x, i) => ({ i, score: dot(q, x) })).sort((a, b) => b.score - a.score).slice(0, max);
}

/**
 * For callers that can't wait (the one box answers on every key): items whose vectors and the query's are already kept, nearest first,
 * and nothing when they aren't yet. `prime` starts fetching them in the background (only once the tools are on the device), so the next key has them.
 */
export function nearby<T>(query: string, items: T[], text: (t: T) => string, max = 5, floor = 0.45): T[] {
  const q = cache.get(query);
  prime([query, ...items.map(text)]);
  return !q ? [] : items.flatMap((t) => { const v = cache.get(text(t)); const s = v ? dot(q, v) : 0; return s >= floor ? [{ t, s }] : []; }).sort((a, b) => b.s - a.s).slice(0, max).map((x) => x.t);
}
let priming: Promise<unknown> | undefined, failed = false;
const prime = (texts: string[]) => { if (globalThis.localStorage?.getItem("utopia:tools-preloaded") && !failed && !priming && texts.some((t) => !cache.has(t))) priming = embed(texts).catch(() => void (failed = true)).finally(() => void (priming = undefined)); };
