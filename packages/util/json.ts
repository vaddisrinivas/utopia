// The checked parser for untrusted text (ratchet jsonParse): a size cap and one typed error, so callers keep their own catch.
export class JsonError extends Error {}

/** JSON.parse with a length cap (default 64 Mi characters). Throws JsonError for oversize or damaged text. */
export const parseJson = <T = unknown>(text: string, max = 2 ** 26): T => {
  if (text.length > max) throw new JsonError(`JSON over the ${max} character cap`);
  try { return JSON.parse(text) as T; } catch (e) { throw new JsonError((e as Error).message); }
};
