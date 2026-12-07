/** Safe RFC 6901 JSON Pointer helpers with A2UI relative-scope resolution. Data is treated as immutable. */

const MAX_POINTER_LENGTH = 512;
const MAX_SEGMENTS = 32;
const FORBIDDEN = new Set(["__proto__", "prototype", "constructor"]);

export const isUnsafeKey = (key: string) => FORBIDDEN.has(key);

/** Parse an absolute pointer ("/a/b", "/" or "") into segments; null when malformed or unsafe. */
export function parsePointer(pointer: string): string[] | null {
  if (typeof pointer !== "string" || pointer.length > MAX_POINTER_LENGTH) return null;
  if (pointer === "" || pointer === "/") return [];
  if (!pointer.startsWith("/")) return null;
  const segments = pointer.slice(1).split("/").map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (segments.length > MAX_SEGMENTS || segments.some(isUnsafeKey)) return null;
  return segments;
}

/** Resolve an absolute or relative (collection-scoped) path against a base. */
export function resolvePath(path: string, base: readonly string[] = []): string[] | null {
  if (typeof path !== "string") return null;
  if (path.startsWith("/") || path === "") return parsePointer(path);
  const rel = parsePointer(`/${path}`);
  if (!rel) return null;
  const out = [...base, ...rel];
  return out.length > MAX_SEGMENTS ? null : out;
}

export const toPointer = (segments: readonly string[]) =>
  "/" + segments.map((s) => s.replace(/~/g, "~0").replace(/\//g, "~1")).join("/");

const isIndex = (s: string) => /^(0|[1-9]\d*)$/.test(s);

export function getAt(data: unknown, segments: readonly string[]): unknown {
  let current = data;
  for (const segment of segments) {
    if (current === null || typeof current !== "object") return undefined;
    if (Array.isArray(current)) {
      if (!isIndex(segment)) return undefined;
      current = current[Number(segment)];
    } else {
      if (!Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
      current = (current as Record<string, unknown>)[segment];
    }
  }
  return current;
}

/**
 * Copy-on-write upsert. `null`/`undefined` removes the key (array index is spliced).
 * Missing containers are created (arrays when the next segment is numeric).
 */
export function setAt<T>(data: T, segments: readonly string[], value: unknown): T {
  if (segments.length === 0) return (value ?? {}) as T;
  const [head, ...rest] = segments;
  if (isUnsafeKey(head)) throw new Error(`Unsafe data key: ${head}`);
  const remove = rest.length === 0 && (value === null || value === undefined);

  if (Array.isArray(data)) {
    if (!isIndex(head)) throw new Error(`Array index expected, got "${head}"`);
    const index = Number(head);
    const copy = data.slice();
    if (remove) {
      if (index < copy.length) copy.splice(index, 1);
    } else copy[index] = rest.length ? setAt(copy[index] ?? (isIndex(rest[0]) ? [] : {}), rest, value) : value;
    return copy as T;
  }

  const base = data !== null && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const copy: Record<string, unknown> = { ...base };
  if (remove) delete copy[head];
  else {
    const child = Object.prototype.hasOwnProperty.call(base, head) ? base[head] : undefined;
    copy[head] = rest.length ? setAt(child ?? (isIndex(rest[0]) ? [] : {}), rest, value) : value;
  }
  return copy as T;
}
