// One copy of the plain-object guard that runtime, blocks, spec and a dozen more packages each defined (ADR 0111).

/** True for a plain JSON-style object: not null, not an array. */
export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The value itself when it is a plain object, else `{}`: for tolerant readers of foreign data. Not a type guard. */
export const asObj = <T = Record<string, any>>(v: unknown): T => (isObj(v) ? (v as T) : ({} as T));

/** Three keys the merge form of sync and folders cannot carry (runtime/session/crdt.ts): the value under them, or the object around them, is lost. */
const UNSAFE: Record<string, string> = { "": "(no name)", ["__proto__"]: "_proto_", "\0o": "o" }; // computed: a plain "__proto__": would set the prototype
export const hasUnsafeKey = (v: unknown): boolean => Array.isArray(v) ? v.some(hasUnsafeKey) : isObj(v) && Object.entries(v).some(([k, x]) => Object.hasOwn(UNSAFE, k) || hasUnsafeKey(x));
/** `v` with those keys renamed at every depth; a name already taken gets a number, so both values stay. */
export const safeKeys = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(safeKeys);
  if (!isObj(v)) return v;
  const taken = new Set(Object.keys(v).filter((k) => !Object.hasOwn(UNSAFE, k)));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => {
    if (!Object.hasOwn(UNSAFE, k)) return [k, safeKeys(x)];
    let name = UNSAFE[k]!, n = 2;
    while (taken.has(name)) name = `${UNSAFE[k]} ${n++}`;
    taken.add(name);
    return [name, safeKeys(x)];
  }));
};
/** A foreign file's value as text ("" for none), and as a list (one value is a list of one). */
export const asText = (v: unknown) => (v == null ? "" : String(v));
export const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]);
