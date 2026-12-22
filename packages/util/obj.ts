// One copy of the plain-object guard that runtime, blocks, spec and a dozen more packages each defined (ADR 0111).

/** True for a plain JSON-style object: not null, not an array. */
export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The value itself when it is a plain object, else `{}`: for tolerant readers of foreign data. Not a type guard. */
export const asObj = <T = Record<string, any>>(v: unknown): T => (isObj(v) ? (v as T) : ({} as T));
