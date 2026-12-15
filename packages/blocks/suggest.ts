// Type-ahead (field-suggest): the values a text field offers as you type. `source` is a bound list of strings, or of rows with `key` (the app's own past values: every payee used so far);
// an array in a row's field (tags) counts each tag. Matches that start with what you typed come before ones that only contain it; ties go to the most used, then the first seen.
const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Distinct values of `source` with how often each occurs. */
const tally = (source: unknown, key?: string): Map<string, { text: string; n: number; at: number }> => {
  const seen = new Map<string, { text: string; n: number; at: number }>();
  for (const item of Array.isArray(source) ? source : []) {
    const v = key && item && typeof item === "object" ? (item as Record<string, unknown>)[key] : item;
    for (const x of Array.isArray(v) ? v : [v]) {
      if (typeof x !== "string" && typeof x !== "number") continue;
      const text = String(x).trim(), k = fold(text);
      if (!text) continue;
      const was = seen.get(k);
      seen.set(k, was ? { ...was, n: was.n + 1 } : { text, n: 1, at: seen.size });
    }
  }
  return seen;
};

/** Up to `max` values to offer for what is typed. Nothing for an empty box, nor for a value already typed in full (the one match is what is there). */
export function suggestions(source: unknown, key: string | undefined, typed: string, max = 6): string[] {
  const q = fold(typed.trim());
  if (!q) return [];
  const hits = [...tally(source, key)].flatMap(([k, v]) => (k.startsWith(q) ? [{ ...v, rank: 0 }] : k.includes(q) ? [{ ...v, rank: 1 }] : []));
  hits.sort((a, b) => a.rank - b.rank || b.n - a.n || a.at - b.at);
  const out = hits.map((h) => h.text);
  return out.length === 1 && fold(out[0]) === fold(typed.trim()) && out[0] === typed.trim() ? [] : out.slice(0, Math.max(1, max));
}
