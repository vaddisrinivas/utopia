// What changed between two states of an app's data, and putting it back (ADR 0119): watch sync sends `diff` and applies it with `patched`; row undo uses `byId`.
// Pure: no storage, no clock. Only values are applied.
import { clone, same } from "./json";
import { isObj } from "./obj";

type Json = unknown;
/** A change: the path (a key, a row's id, a field...) and the new value; no value means deleted. */
export type Patch = [string[], Json?][];

// --- what changed ---
type Row = Record<string, Json>;
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const own = (o: Row, k: string) => (has(o, k) ? o[k] : undefined);
/** Assignment that also works for a key named `__proto__`. */
const set = (o: object, k: string, v: Json) => Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
const rowId = (r: Json) => (isObj(r) && (typeof r.id === "string" || typeof r.id === "number") ? String(r.id) : null);
/** Rows by id, or null when this is not a list of records each with its own id: such a list is one value, kept whole. */
export const byId = (v: Json): Map<string, Json> | null => {
  if (!Array.isArray(v)) return null;
  const m = new Map<string, Json>();
  for (const r of v) { const id = rowId(r); if (id === null || m.has(id)) return null; m.set(id, r); }
  return m;
};

const walk = (a: Json, b: Json, at: string[], out: Patch): Patch => {
  if (same(a, b)) return out;
  const rows = byId(a), next = rows && byId(b);
  if (isObj(a) && isObj(b)) for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk(own(a, k), own(b, k), [...at, k], out);
  else if (rows && next) for (const id of new Set([...rows.keys(), ...next.keys()])) walk(rows.get(id), next.get(id), [...at, id], out);
  else out.push(b === undefined ? [at] : [at, b]);
  return out;
};
/** What `data` changed since `base`, cell by cell (lists of records by id), without row order (what a watch and its phone send). */
export const diff = (base: Json, data: Json): Patch => walk(base, data, [], []);

// --- applying ---
// A list being changed becomes a linked list with an id index, so add and delete cost the same at any length.
type Node = { id: string | null; v: Json; prev: Node; next: Node };
class Rows {
  head = { id: null, v: undefined } as Node;
  map = new Map<string, Node>();
  constructor(list: Json[]) {
    this.head.prev = this.head.next = this.head;
    for (const v of list) this.add(v, rowId(v));
  }
  /** Links a row in at the end. A repeated id keeps the row; the index points at the first. */
  add(v: Json, id: string | null) {
    const at = this.head, n: Node = { id, v, prev: at.prev, next: at };
    at.prev.next = n; at.prev = n;
    if (id !== null && !this.map.has(id)) this.map.set(id, n);
  }
  drop(n: Node) {
    n.prev.next = n.next; n.next.prev = n.prev;
    if (this.map.get(n.id!) === n) this.map.delete(n.id!);
  }
  list() {
    const out: Json[] = [];
    for (let n = this.head.next; n !== this.head; n = n.next) out.push(n.v);
    return out;
  }
}
const copy = (v: Json) => (v === undefined ? undefined : clone(v));
/** `base` with the changes made. `base` is not touched. A change inside something this side lacks is left out. */
export const patched = (base: Json, patch: Patch): Json => {
  const root: Row = { "": copy(base) };
  const open: { rows: Rows; in: object; key: string }[] = [];
  // `ref` is where a value sits: an object's key, or a row of an open list.
  type Ref = { get: () => Json; set: (v: Json) => void; del: () => void; open: () => Rows | null };
  const key = (o: Row, k: string): Ref => ({
    get: () => own(o, k),
    set: (v) => void set(o, k, v),
    del: () => void delete o[k],
    open: () => {
      const v = own(o, k);
      if (v instanceof Rows) return v;
      if (!Array.isArray(v)) return null;
      const rows = new Rows(v);
      set(o, k, rows);
      open.push({ rows, in: o, key: k });
      return rows;
    },
  });
  const row = (rows: Rows, id: string): Ref => ({
    get: () => rows.map.get(id)?.v,
    set: (v) => { const n = rows.map.get(id); if (n) n.v = v; else rows.add(v, id); },
    del: () => { const n = rows.map.get(id); if (n) rows.drop(n); },
    open: () => null,
  });
  /** The place a path names, or null when something on the way is missing. */
  const find = (path: string[]): Ref | null => {
    let ref = key(root, "");
    for (const k of path) {
      const v = ref.get(), rows = v instanceof Rows || Array.isArray(v) ? ref.open() : null;
      if (rows) ref = row(rows, k);
      else if (isObj(v)) ref = key(v, k);
      else return null;
    }
    return ref;
  };
  for (const [path, v] of patch) {
    const ref = find(path);
    if (v === undefined) ref?.del(); else ref?.set(copy(v));
  }
  // inner lists were opened after the lists around them; one that was since replaced or deleted is not put back
  for (let i = open.length - 1; i >= 0; i--) { const { rows, in: o, key: k } = open[i]!; if (own(o as Row, k) === rows) set(o, k, rows.list()); }
  return root[""];
};
