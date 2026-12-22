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

/** Equal when they stringify alike (key order counts, undefined members do not). */
export const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** A deep copy through JSON: drops undefined and functions on purpose (unlike structuredClone). */
export const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** JSON.parse that gives `fallback` for missing or damaged text instead of throwing. */
export const tryParse = <T,>(text: string | null | undefined, fallback: T): T => {
  if (text == null) return fallback;
  try { return JSON.parse(text) as T; } catch { return fallback; }
};
