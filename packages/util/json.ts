// The checked parser for untrusted text (ratchet jsonParse): a size cap and one typed error, so callers keep their own catch.
export class JsonError extends Error {}

/** JSON.parse with a length cap (default 64 Mi characters). Throws JsonError for oversize or damaged text. */
export const parseJson = <T = unknown>(text: string, max = 2 ** 26): T => {
  if (text.length > max) throw new JsonError(`JSON over the ${max} character cap`);
  try { return JSON.parse(text) as T; } catch (e) { throw new JsonError((e as Error).message); }
};

/** Canonical JSON: keys sorted, undefined members dropped. Byte-identical to the form publisher signatures are made over (spec/sign.ts), so it must never change. */
export const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(",")}}`
  : JSON.stringify(v);

/** Equal by value, whatever order an object's keys are in (`same` compares the serialized text, so order counts). */
export const deepEqual = (a: unknown, b: unknown): boolean => a === b || (Array.isArray(a) ? Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i]))
  : !!a && typeof a === "object" && !!b && typeof b === "object" && !Array.isArray(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => k in b && deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])));
/** Equal when they stringify alike (key order counts, undefined members do not). */
export const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** `same`, but for the order of the keys, at any depth. The long way only for texts of one length: every save asks this. */
export const sameContent = (a: unknown, b: unknown): boolean => { const x = JSON.stringify(a), y = JSON.stringify(b); return x === y || (x?.length === y?.length && canon(a) === canon(b)); };

/** A deep copy through JSON: drops undefined and functions on purpose (unlike structuredClone). */
export const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** JSON.parse that gives `fallback` for missing or damaged text instead of throwing. */
export const tryParse = <T,>(text: string | null | undefined, fallback: T): T => {
  if (text == null) return fallback;
  try { return JSON.parse(text) as T; } catch { return fallback; }
};
/** The `{…}` that starts at `start` in `text`, balanced (strings and escapes respected); "" when it never closes. */
export function objectAt(text: string, start: number): string {
  let depth = 0, inStr = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; }
    else if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return "";
}
