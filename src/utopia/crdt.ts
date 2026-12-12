import { createMergeableStore, type MergeableStore } from "tinybase";

/**
 * The merge engine of sync: a TinyBase MergeableStore (CRDT, one timestamp per cell) holding the library snapshot.
 * A snapshot (any JSON object) is flattened into one table of rows: an object is a row, its plain fields cells (JSON text);
 * nested objects and {id} lists are rows below it, a list item's row is named by its id; a list's order is one cell.
 * Two devices that edited offline just apply each other's cells: same cells, same result, whichever syncs first.
 * App data cells are stamped when the user made the edit (device.write journals it); other cells when sync notices them.
 */
type Json = unknown;
type Obj = Record<string, Json>;
type Rows = Map<string, Record<string, string>>;
const isObj = (v: Json): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const idList = (v: Json): v is { id: string | number }[] => Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && (typeof x.id === "string" || typeof x.id === "number"));
const T = "j", ORD = "\0o", VAULT = '["vault"]'; // the vault's entries are each a cell: the newer `at` wins (vault.ts)
const ATOMIC = new Set(["vault", "locks", "apps", "push"]); // entries that are one piece (a signed app, a sealed blob, a wrapped key): never mixed cell by cell
const sealed = (v: Json) => isObj(v) && typeof v.$sealed === "string"; // a locked app's data

/** A snapshot as rows: row name (JSON path; a list item's step is [id]) → cell → JSON text. */
export function flatten(v: Json, path: unknown[] = [], out: Rows = new Map()): Rows {
  const cells: Record<string, string> = {}, whole = path.length === 1 && ATOMIC.has(path[0] as string);
  if (idList(v)) {
    cells[ORD] = JSON.stringify(v.map((x) => x.id));
    for (const x of v) flatten(x, [...path, [x.id]], out);
  } else if (isObj(v)) {
    for (const [k, x] of Object.entries(v)) {
      if (!whole && k !== ORD && (idList(x) || (isObj(x) && !sealed(x) && Object.keys(x).length))) flatten(x, [...path, k], out);
      else if (x !== undefined) cells[k] = JSON.stringify(x);
    }
  } else cells[""] = JSON.stringify(v ?? null);
  if (Object.keys(cells).length) out.set(JSON.stringify(path), cells);
  return out;
}

type Node = { cells: Record<string, string>; kids: [unknown, Node][] };
/** The snapshot the rows describe. A list's items keep its order cell's order, an item not in it (added elsewhere) goes first. */
export function unflatten(rows: Record<string, Record<string, unknown>>): Json {
  const root: Node = { cells: {}, kids: [] };
  for (const id of Object.keys(rows).sort()) {
    let n = root;
    for (const step of JSON.parse(id) as unknown[]) {
      const k = JSON.stringify(step);
      let kid = n.kids.find(([s]) => JSON.stringify(s) === k)?.[1];
      if (!kid) n.kids.push([step, (kid = { cells: {}, kids: [] })]);
      n = kid;
    }
    n.cells = rows[id] as Record<string, string>;
  }
  const build = (n: Node): Json => {
    if ("" in n.cells && !n.kids.length) return JSON.parse(n.cells[""]);
    const items = n.kids.filter(([s]) => Array.isArray(s));
    if (items.length || ORD in n.cells) {
      const ord: unknown[] = ORD in n.cells ? JSON.parse(n.cells[ORD]) : [], at = (id: unknown) => ord.findIndex((o) => o === id);
      return items
        .map(([s, k]) => ({ id: (s as unknown[])[0], v: { id: (s as unknown[])[0], ...(build(k) as Obj) } }))
        .sort((a, b) => at(a.id) - at(b.id)) // not in the order: -1, first; stable
        .map((x) => x.v);
    }
    const o: Obj = {};
    for (const [k, c] of Object.entries(n.cells)) if (k !== ORD) o[k] = JSON.parse(c);
    for (const [s, k] of n.kids) o[s as string] = build(k);
    return o;
  };
  return build(root);
}

export type Content = unknown;
/** A store holding `content`, or empty. `clock` stamps edits: the old time for seeding, so later edits on any device win over it. */
export function load(content?: Content, clock: () => number = Date.now): MergeableStore {
  const s = createMergeableStore(undefined, clock);
  if (content) s.setMergeableContent(content as never);
  return s;
}
/** The store's rows. A deleted cell can still show as null after content was loaded: left out. */
export const rows = (s: MergeableStore) =>
  Object.fromEntries(Object.entries(s.getTable(T)).map(([r, c]) => [r, Object.fromEntries(Object.entries(c).filter(([, v]) => typeof v === "string"))] as const).filter(([, c]) => Object.keys(c).length)) as Record<string, Record<string, string>>;
export const snapshot = (s: MergeableStore) => unflatten(rows(s));

type Cell = [string, string, string | null]; // null: deleted
/** Cells written as of time `at` (a store's clock never runs back, so they go through one of their own): newer cells and deletions in the store win over older ones. */
function stamp(s: MergeableStore, at: number, cells: Cell[]) {
  const o = load(undefined, () => at);
  o.transaction(() => cells.forEach(([r, c, v]) => (o.setCell(T, r, c, v ?? ""), v === null && o.delCell(T, r, c))));
  s.applyMergeableChanges(o.getMergeableContent() as never);
}
const OLD = 1; // as old as can be: fills gaps, loses to everything
/** A vault entry is stamped with its own `at` (0: re-sealed under a new code, so as old as can be): the newer entry wins as vault.ts means it. */
const vaultAt = (r: string, v: string | null) => (r === VAULT && v ? JSON.parse(v).at || OLD : undefined);
/**
 * What changed from `base` to `mine` (as both devices saw it), written into the store, each cell stamped `when(row)` (when the user made the edit,
 * if known) or now. No base (a first sync, or a device that lost its memory of the last one) means nothing was edited: `mine` only fills gaps, so it can't
 * bring back what others deleted or override what they changed. A vault entry re-sealed under a new code (at 0) isn't a change: it loses to any real one.
 */
export function edit(s: MergeableStore, base: Json, mine: Json, when: (row: unknown[]) => number | undefined = () => undefined) {
  const B = flatten(base), M = flatten(mine), by = new Map<number, Cell[]>(), now = Date.now();
  if (!B.size) return fill(s, mine);
  const add = (r: string, c: string, v: string | null) => {
    const at = vaultAt(r, v) ?? when(JSON.parse(r)) ?? now;
    by.set(at, [...(by.get(at) ?? []), [r, c, v]]);
  };
  for (const [r, cells] of M) {
    for (const [c, v] of Object.entries(cells)) if (B.get(r)?.[c] !== v) add(r, c, v);
    for (const c of Object.keys(B.get(r) ?? {})) if (!(c in cells)) add(r, c, null);
  }
  for (const [r, cells] of B) if (!M.has(r)) for (const c of Object.keys(cells)) add(r, c, null);
  for (const [at, cells] of by) stamp(s, at, cells);
}
/** An older snapshot (an older device wrote it, or a backup): fills in what the store lacks, never overwrites or removes. */
export function fill(s: MergeableStore, was: Json) {
  const by = new Map<number, Cell[]>();
  for (const [r, cells] of flatten(was)) for (const [c, v] of Object.entries(cells)) by.set(vaultAt(r, v) ?? OLD, [...(by.get(vaultAt(r, v) ?? OLD) ?? []), [r, c, v]]);
  for (const [at, cells] of by) stamp(s, at, cells);
}
/** Your snapshot with `theirs` added where yours has nothing (a backup's, a link's data): yours win. */
export function union(mine: Json, theirs: Json) {
  const s = load();
  s.transaction(() => flatten(mine).forEach((cells, r) => Object.entries(cells).forEach(([c, v]) => s.setCell(T, r, c, v))));
  fill(s, theirs);
  return snapshot(s);
}
/** A change of this device's that a merge overwrote: where (app and path), what it had, when. The list the app shows, so nothing is lost silently. */
export type Conflict = { app: string; path: string; other: Json; at: number };
/** App data cells that this device changed since `base` (`mine`) and that `merged` holds differently now: the overwritten values. */
export function lost(base: Json, mine: Json, merged: Json, at = Date.now()): Conflict[] {
  const B = flatten(base), G = flatten(merged), out: Conflict[] = [];
  for (const [r, cells] of flatten(mine)) {
    const p = JSON.parse(r) as unknown[];
    if (p[0] !== "data") continue;
    for (const [c, v] of Object.entries(cells)) {
      const g = G.get(r)?.[c];
      if (c === ORD || B.get(r)?.[c] === v || g === undefined || g === v) continue;
      const app = String(p.length > 1 ? p[1] : c);
      out.push({ app, path: [app, ...p.slice(2).map((x) => (Array.isArray(x) ? x[0] : x)), ...(p.length > 1 ? [c] : [])].join("/"), other: JSON.parse(v), at });
    }
  }
  return out;
}
/** Content of newer or unknown makers is refused with a message rather than merged wrong. */
export class Newer extends Error {
  constructor() { super("Another of your devices uses a newer Utopia. Update this device to sync with it."); }
}
/** Takes in another device's content (what `wire` made); an old snapshot (no `crdt`) is filled in. */
export function take(s: MergeableStore, theirs: Json) {
  if (isObj(theirs) && "v" in theirs && (theirs.v as number) > 1) throw new Newer();
  if (isObj(theirs) && "crdt" in theirs) s.applyMergeableChanges(theirs.crdt as never);
  else fill(s, theirs);
}
export const wire = (s: MergeableStore) => ({ crdt: s.getMergeableContent() });
/** Whether two stores hold the same: nothing new to send. */
export const equal = (a: MergeableStore, b: MergeableStore) => JSON.stringify(a.getMergeableContentHashes()) === JSON.stringify(b.getMergeableContentHashes());
/** The first start on this engine: the store is the old base, stamped as old as can be, so every edit since wins over it on every device. */
export function seed(base: Json) {
  const s = load();
  fill(s, base);
  return s;
}
