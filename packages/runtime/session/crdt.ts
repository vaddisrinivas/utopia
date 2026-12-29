import { createMergeableStore, getCellHash, getHash, getHlcFunctions, getRowHash, getTableHash, getTablesHash, type MergeableStore } from "tinybase";
import { parseJson } from "@utopia/util/json";
import { UserError, w } from "@utopia/util/say";
import { isObj, listWith, rowIn } from "@utopia/util/obj";
import { canon, clone } from "@utopia/util/json";
import { DEVICE_STATE, FORM } from "@utopia/util/keys";
import { idList, repair } from "@utopia/util/rowids";
import { fieldMoves } from "@utopia/spec/src/migrate";
import { fieldsIn } from "@utopia/util/snapshot";
import { hasCounts, fieldOf, isSum, readText, startOf, totalOf } from "./counted";

/**
 * The merge engine of sync: a TinyBase MergeableStore (CRDT, one timestamp per cell) holding the library snapshot.
 * A snapshot (any JSON object) is flattened into one table of rows: an object is a row, its plain fields cells (JSON text);
 * nested objects and {id} lists are rows below it, a list item's row is named by its id; a list's order is one cell.
 * Two devices that edited offline just apply each other's cells: same cells, same result, whichever syncs first.
 * App data cells are stamped when the user made the edit (device.write journals it); other cells when sync notices them.
 *
 * Three more tables ride in the same store, outside the snapshot:
 * - `f` (floors): compaction drops a deleted cell's marker once it is HORIZON old and notes the newest stamp it dropped as a cell id. A device
 *   that takes in content with a floor removes what it held from before its last sync (`since`) and the content lacks: those cells
 *   were deleted over there and their markers are gone, so it must not bring them back. New cells made since its last sync are kept, and so are edits
 *   newer than the floor; an edit of a cell that is gone, older than the floor, goes with it (and `lost` lists it): that needs a device away for HORIZON.
 *   A device always takes the other side's content before it sends its own (a relay write only lands on the revision it read), so what it sends has been through that.
 * - `k` (conflicts): when two devices changed the same cell (or one deleted what the other edited) the newer stamp wins the cell, and BOTH versions are kept as
 *   one row (what lost, what won, when, by which device). The row syncs to every device, is never dropped or truncated while open, and resolving it is a
 *   synced edit of the row's `rs` cell plus the data cell (so it can be undone). Only resolved rows age out (CONFLICT_DAYS; past CONFLICT_MAX of them, CONFLICT_FRESH).
 * - `d` (devices): each device's name under its stable stamp id, so a conflict says which device made which version, and `t`, its newest stamp in what it sent:
 *   content whose `t` for a device is older than an edit of that device was made without having seen that edit, whichever way either of them travelled.
 *   Edits stamped before an earlier one of the same device (its clock was set back) are not covered by `t`: `l<first>` holds the newest stamp of each such run (`lateRuns`).
 * Cells stamped more than SKEW ahead of this clock are held back by `take` until the clock reaches them (the sender keeps them), and `onSkew` says so.
 */
type Json = unknown;
type Obj = Record<string, Json>;
type Rows = Map<string, Record<string, string>>;
const T = "j", K = "k", F = "f", D = "d", H = "h", ORD = "\0o", WORK = '["workspaces"]', VAULT = '["vault"]';
const ATOMIC = new Set<string>(["vault", ...fieldsIn("whole")]); // never mixed cell by cell
/** Names the row form has other uses for (or that no plain object can be given): an object holding one is kept as one cell, its JSON text, as an array is. Every version reads that. */
const oddName = (k: string) => k === "" || k === ORD || k === "__proto__";
const odd = (v: Json): boolean => (isObj(v) ? Object.keys(v).some(oddName) : Array.isArray(v) && v.some((x) => isObj(x) && Object.keys(x).some(oddName)));
const bare = (v: string) => { const { $edits: _, ...x } = Object(parseJson(v)); return JSON.stringify(x); }; // a sealed value without what rides along
const sealed = (v: Json) => isObj(v) && typeof v.$sealed === "string"; // a locked app's data
/** Which sealed version of a locked app this is, by its nonce; one that differs from another only in what is on this device's screen says so (`$same`): nobody's edit (applock.ts). */
export const versionOf = (v: Json) => (sealed(v) ? String((v as Obj).$same ?? String((v as Obj).$sealed).slice(0, 24)) : undefined);

/** A snapshot as rows: row name (JSON path; a list item's step is [id]) → cell → JSON text. */
export function flatten(v: Json, path: unknown[] = [], out: Rows = new Map()): Rows {
  const cells: Record<string, string> = {}, whole = path.length === 1 && ATOMIC.has(path[0] as string);
  if (idList(v)) {
    const list = repair(v);
    cells[ORD] = JSON.stringify(list.map((x) => x.id));
    for (const x of list) flatten(x, [...path, [x.id]], out);
  } else if (isObj(v)) {
    for (const [k, x] of Object.entries(v)) {
      if (!path.length && k === "vault") continue; // an older device's sealed secrets: ignored, never merged or sent on (the secrets decision (ADR 0108))
      if (!whole && k !== ORD && !odd(x) && (idList(x) || (isObj(x) && !sealed(x) && Object.keys(x).length))) flatten(x, [...path, k], out);
      else if (x !== undefined) cells[k] = JSON.stringify(x);
    }
  } else cells[""] = JSON.stringify(v ?? null);
  if (Object.keys(cells).length) out.set(JSON.stringify(path), cells);
  return out;
}

/** Where `now` differs from `was`, an app's data before and after a save: `f(row, cell)`. Rows of a list that read the same are left out before anything is flattened: most of a big app is untouched by a save. */
export function touched(app: string, was: Json, now: Json, f: (row: string, cell: string) => void) {
  if (isObj(was) && isObj(now) && !sealed(was) && !sealed(now)) {
    const a: Obj = { ...was }, b: Obj = { ...now };
    for (const k of Object.keys(a)) {
      const x = a[k], y = b[k];
      if (!idList(x) || !idList(y)) { if (y !== undefined && JSON.stringify(x) === JSON.stringify(y)) { delete a[k]; delete b[k]; } continue; }
      const old = new Map(x.map((r) => [r.id, r])), next = new Map(y.map((r) => [r.id, r]));
      if (old.size !== x.length || next.size !== y.length) continue; // an id twice: `flatten` puts it right
      if (x.length !== y.length || x.some((r, i) => r.id !== y[i].id)) f(JSON.stringify(["data", app, k]), ORD);
      for (const id of new Set([...old.keys(), ...next.keys()])) {
        const A = old.get(id), B = next.get(id), at = ["data", app, k, [id]];
        if (!alike(A, B)) cells(A ? flatten(A, at) : new Map(), B ? flatten(B, at) : new Map(), f);
      }
      delete a[k]; delete b[k];
    }
    was = a; now = b;
  }
  cells(flatten({ [app]: was ?? {} }, ["data"]), flatten({ [app]: now ?? {} }, ["data"]), f);
}
/** Reads the same, whatever the order of the keys: quicker than two JSON texts, and every save asks it of every row. */
const alike = (a: Json, b: Json): boolean => a === b || (typeof a === "object" && typeof b === "object" && !!a && !!b && Array.isArray(a) === Array.isArray(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => k in b && alike((a as Obj)[k], (b as Obj)[k])));
function cells(A: Rows, B: Rows, f: (row: string, cell: string) => void) {
  for (const r of new Set([...A.keys(), ...B.keys()])) for (const c of new Set([...Object.keys(A.get(r) ?? {}), ...Object.keys(B.get(r) ?? {})])) if (A.get(r)?.[c] !== B.get(r)?.[c]) f(r, c);
}

type Node = { cells: Record<string, string>; kids: Map<string, [unknown, Node]> }; // by the step as JSON: looking through every kid for each row made a long list quadratic
/** The snapshot the rows describe. A list's items keep its order cell's order, an item not in it (added elsewhere) goes first. */
export function unflatten(rows: Record<string, Record<string, unknown>>): Json {
  const root: Node = { cells: {}, kids: new Map() };
  for (const id of Object.keys(rows).sort()) {
    let n = root;
    for (const step of JSON.parse(id) as unknown[]) {
      const k = JSON.stringify(step);
      let kid = n.kids.get(k);
      if (!kid) n.kids.set(k, (kid = [step, { cells: {}, kids: new Map() }]));
      n = kid[1];
    }
    n.cells = rows[id] as Record<string, string>;
  }
  const build = (n: Node): Json => {
    if ("" in n.cells && !n.kids.size) return JSON.parse(n.cells[""]);
    const items = [...n.kids.values()].filter(([s]) => Array.isArray(s));
    const list: Json = ORD in n.cells ? JSON.parse(n.cells[ORD]) : undefined; // an object's own field may have that name (2.8.7 wrote it here): then it isn't a list's order
    if (items.length || Array.isArray(list)) {
      const ord: unknown[] = Array.isArray(list) ? list : [], place = new Map(ord.map((o, i): [unknown, number] => [o, i]).reverse()), at = (id: unknown) => place.get(id) ?? -1;
      return items
        .map(([s, k]) => ({ id: (s as unknown[])[0], v: { id: (s as unknown[])[0], ...(build(k) as Obj) } }))
        .sort((a, b) => at(a.id) - at(b.id)) // not in the order: -1, first; stable
        .map((x) => x.v);
    }
    const o: Obj = {};
    for (const [k, c] of Object.entries(n.cells)) o[k] = JSON.parse(c);
    for (const [s, k] of n.kids.values()) o[s as string] = build(k);
    return o;
  };
  const out = build(root), data = root.kids.get('"data"')?.[1];
  // A locked app's sealed cell next to plain rows (an older store): the rows never replace the sealed data. They are set aside at the next edit (`sweep`).
  for (const [id] of data?.kids.values() ?? []) {
    const cell = data!.cells[id as string], v = cell === undefined ? undefined : parseJson(cell);
    if (sealed(v)) (out as { data: Obj }).data[id as string] = v;
  }
  return out;
}

/** `edits` (a partial copy: only what changed) laid over `base`: objects key by key, list items by id (new ones first, none dropped). */
export function overlay(base: Json, edits: Json): Json {
  if (base === undefined) return edits;
  if (idList(base) && Array.isArray(edits)) {
    base = repair(base);
    const by = new Map(repair(edits as { id: string | number }[]).map((x) => [x.id, x]));
    const list = base as { id: string | number }[];
    return [...[...by.values()].filter((x) => !list.some((b) => b.id === x.id)), ...list.map((b) => (by.has(b.id) ? overlay(b, by.get(b.id)) : b))];
  }
  if (isObj(base) && isObj(edits)) return { ...base, ...Object.fromEntries(Object.entries(edits).map(([k, v]) => [k, overlay((base as Obj)[k], v)])) };
  return edits;
}

export type Content = unknown;
const SKEW = 300_000; // ms a stamp from elsewhere may be ahead of this clock before `take` holds it back
export const HORIZON = 180 * 864e5, MONTH = 30 * 864e5, CONFLICT_DAYS = 365, CONFLICT_MAX = 200, CONFLICT_FRESH = 90; // days and rows a RESOLVED conflict is kept (more than those rows for the fresh days: hundreds can be answered at once): an open one is kept until someone resolves it
type Stamped = [string | null, string, number]; // value (null: deleted), stamp, hash
type Tables = Record<string, [Record<string, [Record<string, Stamped>, string, number]>, string, number]>;
const [, , encodeHlc, decodeHlc] = getHlcFunctions();
export const tables = (c: Content): Tables => (c as { 0?: { 0?: Tables } })?.[0]?.[0] ?? {};
/** Two deletions are the same too: one reads null, one from a store undefined. */
const sameStamped = (a: Stamped, b: Stamped) => (a[0] ?? null) === (b[0] ?? null);
const when = (c: Stamped) => decodeHlc(c[1])[0], by = (c: Stamped) => decodeHlc(c[1])[2];
function each(c: Content, f: (t: string, r: string, k: string, cell: Stamped) => void) {
  for (const [t, [rows]] of Object.entries(tables(c))) for (const [r, [cells]] of Object.entries(rows)) for (const [k, cell] of Object.entries(cells)) f(t, r, k, cell);
}
/** `c` without the cells `drop` names (no deleted markers left behind), and without rows and tables that empties. */
export function without(c: Content, drop: (t: string, r: string, k: string, cell: Stamped) => boolean): Content {
  let any = false;
  each(c, (t, r, k, cell) => { any ||= drop(t, r, k, cell); });
  if (!any) return c; // most rounds: no copy of the whole store
  const out = clone(c), all = tables(out);
  for (const [t, tv] of Object.entries(all)) {
    for (const [r, rv] of Object.entries(tv[0])) {
      for (const [k, cell] of Object.entries(rv[0])) if (drop(t, r, k, cell)) delete rv[0][k];
      if (!Object.keys(rv[0]).length) delete tv[0][r];
    }
    if (!Object.keys(tv[0]).length) delete all[t];
  }
  return rehash(out);
}
/** TinyBase takes the hashes in content as given, and compares stores by them: after cells are removed they are worked out again. */
export function rehash(c: Content): Content {
  const all = tables(c), tableHashes: Record<string, number> = {};
  for (const [t, tv] of Object.entries(all)) {
    const rowHashes: Record<string, number> = {};
    for (const [r, rv] of Object.entries(tv[0])) rowHashes[r] = rv[2] = getRowHash(Object.fromEntries(Object.entries(rv[0]).map(([k, cell]) => [k, cell[2]])));
    tableHashes[t] = tv[2] = getTableHash(rowHashes);
  }
  (c as [[Tables, string, number]])[0][2] = getTablesHash(tableHashes);
  return c;
}
export const floorOf = (c: Content) => Math.max(0, ...Object.keys(tables(c)[F]?.[0].f?.[0] ?? {}).map(Number));
/** The tables of cells and of devices, and when a cell that holds something was stamped (0: it is deleted or not there). */
export const ROWS = T, DEVICES = D;
const cellAt = (c: Content, r: string, k: string): Stamped | undefined => { const row = tables(c)[T]?.[0][r]?.[0]; return row && Object.hasOwn(row, k) ? row[k] : undefined; }; // a field may be called "constructor"
export const makerAt = (c: Content, r: string, k: string) => { const x = cellAt(c, r, k); return x && by(x); };
export const stampedAt = (c: Content, r: string, k: string) => { const x = cellAt(c, r, k); return x?.[0] == null ? 0 : when(x); };
const newest = (c: Content) => { let m = 0; each(c, (_t, _r, _k, cell) => (m = Math.max(m, when(cell)))); return m; };
/** TinyBase can't remove cells from a store without leaving deleted markers, so a store is a stand-in whose insides can be swapped for a rebuilt copy. */
type Box = { s: MergeableStore; clock: () => number; since: number; base?: Content; /** with its times, not made from a base (`seed`) */ loaded?: boolean; /** what this device had seen of each other one by then (`sawIn`) */ saw?: Record<string, string>; unsent?: Map<string, Unsent>; /** the data version of each app that came in */ forms?: Map<string, number>; untouched?: boolean; /** what `carry` took in: its cells, and the devices that made them */ given?: { cells: Set<string>; makers: Record<string, string> } };
/**
 * An edit the store holds and no finished round has carried: row, cell, the cell it replaced, its stamp, and for a workspace the record as this device showed it.
 * The device keeps these beside the store before a round sends them (device.ts), so an edit whose round got no answer is sent again as the same edit, not as a newer one.
 */
export type Unsent = [r: string, c: string, prev: Stamped | null, stamp: string, shown?: string | null];
/** What a device remembers of its own edits: the times it stamped them with (`made`), on which cells (`cells`: a phone put back from an image can use a time again, on another one), and each workspace as it was before this device's last edits of it (`ws`). */
export type Kept = { made: Set<number>; cells?: Map<number, Set<string> | "any">; ws: Record<string, string | null> };
const MADE = 1000, CELLS = 2000, mark = (r: string, k: string) => getHash(`${r}\0${k}`).toString(36);
/** `made` as it is stored: a time with the cells it was used on. The oldest, once there are too many cells, and an edit of very many stand for any cell. A bare number is from before cells were noted. */
export const madeText = ({ made, cells }: Kept): (number | string)[] => {
  let room = CELLS;
  return [...made].slice(-MADE).reverse().map((at) => { const on = cells?.get(at); return !on ? at : `${at.toString(36)}${on !== "any" && (room -= on.size) >= 0 ? `:${[...on].join()}` : ""}`; }).reverse();
};
/** That list read again. */
export function madeFrom(list: unknown): Pick<Kept, "made"> & { cells: NonNullable<Kept["cells"]> } {
  const made = new Set<number>(), cells: NonNullable<Kept["cells"]> = new Map();
  for (const x of Array.isArray(list) ? list as unknown[] : []) {
    const [t, on] = typeof x === "string" ? x.split(":") : [], at = typeof x === "number" ? x : parseInt(t ?? "", 36);
    if (!Number.isFinite(at)) continue;
    made.add(at);
    if (t) cells.set(at, on === undefined ? "any" : new Set(on.split(",")));
  }
  return { made, cells };
}
const boxes = new WeakMap<object, Box>(), outside = new WeakSet<object>();
/** This store goes to other people: it bears the name this person has for them (`others`), not the one the device has among its own. */
export const forOthers = (s: MergeableStore) => (outside.add(s), s);
const myName = (s: MergeableStore) => (outside.has(s) ? me!.others() : me!.name);
/** What came still bears another name of this device: said again. */
export const misnamed = (s: MergeableStore) => { const n = me && s.getCell(D, me.client, "n"); return n !== undefined && n !== myName(s); };
/** This device's stable stamp id and name (device.ts): stamps then say which device made an edit, and conflicts name it. */
let me: { id: string; name: string; client: string; kept?: Kept; others: () => string } | undefined;
const clientOf = (id: string) => { const s = createMergeableStore(id, () => 1); s.setCell("x", "x", "x", 1); return decodeHlc((s.getMergeableContent() as never as [[Record<string, [Record<string, [Record<string, Stamped>]>]>]])[0][0].x[0].x[0].x[1])[2]; };
export const identify = (id: string, name: string, kept?: Kept, others = () => name) => void (me = { id, name, kept, others, client: me?.id === id ? me.client : clientOf(id) }); // `client` once: a merge asks for it per cell, and each answer builds a store
/** Secrets never ride a sync (ADR 0108): a `vault` row, as old versions wrote, is dropped on the way in and never sent on. */
const noVault = (c: Content): Content => (tables(c)[T]?.[0][VAULT] ? without(c, (t, r) => t === T && r === VAULT) : c);
const make = (content: Content | undefined, clock: () => number) => {
  const s = createMergeableStore(me?.id, clock, Infinity);
  if (content) s.setMergeableContent(noVault(content) as never);
  return s;
};
const swap = (s: MergeableStore, content: Content) => { const b = boxes.get(s)!; b.s = make(content, b.clock); };
/** A store holding `content`, or empty. `clock` stamps edits: the old time for seeding, so later edits on any device win over it. `since`: the newest stamp in `content`, as of this device's last sync. */
export function load(content?: Content, clock: () => number = Date.now, unsent: Unsent[] = []): MergeableStore {
  const ready = content && finish(content), b: Box = { s: make(ready, clock), clock, since: ready ? newest(ready) : 0, base: ready, loaded: !!ready, untouched: true };
  const row = (c: Content, r: string) => tables(c)[T]?.[0][r]?.[0], live = content ? unsent.filter(([r, c, , at]) => row(content, r)?.[c]?.[1] === at) : []; // one that isn't in the store: the power went before it was written
  if (live.length) { // what was last synced is the store without them
    b.unsent = new Map(live.map((x) => [`${x[0]}\0${x[1]}`, x]));
    b.base = without(content!, (t, r, k) => t === T && b.unsent!.has(`${r}\0${k}`));
    const all = (tables(b.base)[T] ??= [{}, "", 0])[0];
    for (const [r, c, prev] of live) if (prev) (all[r] ??= [{}, "", 0])[0][c] = prev;
    b.since = newest((b.base = finish(b.base)));
  }
  const p = new Proxy({} as MergeableStore, { get: (_, k) => { const v = Reflect.get(b.s, k); return typeof v === "function" ? v.bind(b.s) : v; } });
  boxes.set(p, b);
  return p;
}
/** The store's rows. A deleted cell can still show as null after content was loaded: left out. */
const rows = (s: MergeableStore) =>
  Object.fromEntries(Object.entries(s.getTable(T)).map(([r, c]) => [r, Object.fromEntries(Object.entries(c).filter(([, v]) => typeof v === "string"))] as const).filter(([, c]) => Object.keys(c).length)) as Record<string, Record<string, string>>;
export const snapshot = (s: MergeableStore) => unflatten(rows(s));

type Cell = [string, string, string | null]; // null: deleted
/** A store that says this device's run from `from` goes up to `at`, stamped as the edit then is: whoever lets the edit in has this too. */
const runAt = (from: number, at: number) => { const o = createMergeableStore(me?.id, () => at); o.setCell(D, devId(), `l${from}`, String(at)); return o; };
/** The counters of one stamping lie in a round of `LOT` from where they begin (`seq`, `SEQ` at most): however big the edit, none gets to 2 ** 20 (1048576), which says "taken out by a lock" (424). Two cells may share one; a stamp is only ever compared for one cell, or as a time. */
export const LOT = 2 ** 16, SEQ = 2 ** 20 - LOT, counterAt = (seq: number, n: number) => seq + (n % LOT);
/** The content with its stamps' counters begun at `seq`. */
function countedOn(c: Content, seq: number): Content {
  each(c, (_t, _r, _k, x) => { const [at, n] = decodeHlc(x[1]); x[1] = encodeHlc(at, counterAt(seq, n)).slice(0, -5) + x[1].slice(-5); x[2] = getCellHash(x[0]!, x[1]); });
  return rehash(c);
}
/** Notes that this device stamped `cells` at `at`, the counter begun at `seq` (`Kept`). */
function noteMade(at: number, cells: Cell[], seq: number) {
  if (at <= OLD || !me?.kept) return;
  me.kept.made.add(at);
  const on = me.kept.cells?.get(at) ?? new Set<string>();
  if (on !== "any") for (const x of [...cells.map(([r, k]) => mark(r, k)), ...(seq ? [`#${seq.toString(36)}`] : [])]) on.add(x);
  me.kept.cells?.set(at, on);
}
/** Cells written as of time `at` (a store's clock never runs back, so they go through one of their own): newer cells and deletions in the store win over older ones. */
function stamp(s: MergeableStore, at: number, cells: Cell[], by = me?.id, run?: number, seq = 0): Content {
  const o = run ? runAt(run, at) : createMergeableStore(by, () => at);
  o.transaction(() => cells.forEach(([r, c, v]) => (o.setCell(T, r, c, v ?? ""), v === null && o.delCell(T, r, c))));
  const put = seq || 2 * cells.length + 2 > LOT ? countedOn(o.getMergeableContent() as Content, seq) : (o.getMergeableContent() as Content);
  s.applyMergeableChanges(put as never);
  if (by === me?.id) noteMade(at, cells, seq);
  return put;
}
/** Cells put back over a delete: every device that works it out writes the very same cell (stamp and all), and two that would write different values never tie. */
const restore = (s: MergeableStore, at: number, cells: Cell[]) => {
  const all = createMergeableStore();
  for (const c of cells) stamp(all, at, [c], `whole${getHash(c[2] ?? "")}`);
  s.applyMergeableChanges(all.getMergeableContent() as never); // once: applying to a big store cell by cell is slow
};
/**
 * Content of a test build that counted taps (counted.ts), with its numbers finished: the number typed and what was added to it since, one plain cell, and the sums deleted. Worked out
 * from the cells alone and stamped just after the newest of them, so every device writes the same. A sum that `local` has deleted is in its number already. A `mirror` stays exactly as it was sent.
 */
function finish(c: Content, local?: () => Content, mirror = false): Content {
  const odd = new Set<string>(), row = (x: Content | undefined, r: string): Record<string, Stamped> => tables(x ?? ({} as Content))[T]?.[0][r]?.[0] ?? {};
  if (!mirror) each(c, (t, r, k, cell) => t === T && cell[0] != null && (isSum(k) || hasCounts(cell[0])) && odd.add(r));
  if (!odd.size) return c;
  const s = createMergeableStore(), ours = local?.();
  s.setMergeableContent(c as never);
  for (const r of odd) {
    const its = row(c, r), mine = row(ours, r), live = Object.entries(its).filter(([k, x]) => isSum(k) && x[0] != null);
    for (const f of new Set([...live.map(([k]) => fieldOf(k)), ...Object.keys(its).filter((k) => hasCounts(its[k]![0]))])) {
      const sums = live.filter(([k]) => fieldOf(k) === f), fresh = sums.filter(([k]) => !mine[k]), num = [its[f], mine[f]].filter((x) => !!x).sort((a, b) => (a[1] < b[1] ? 1 : -1))[0];
      const v = num?.[0] == null ? undefined : parseJson<Json>(num[0]), at = Math.max(...[...sums.map(([, x]) => x), ...(num ? [num] : [])].map(when)) + 1;
      const total = totalOf(v, fresh.map(([k, x]) => [startOf(k), Number(x[0])]));
      restore(s, at, [...sums.map(([k]): Cell => [r, k, null]), ...(total === undefined || (num === mine[f] && total === v) ? [] : [[r, f, JSON.stringify(total)] as Cell])]);
    }
  }
  return s.getMergeableContent() as Content;
}
const OLD = 1; // as old as can be: fills gaps, loses to everything
const COMMON = 0; // older still: as of the last sync (`seed`), so no text somebody typed before ever syncing
/** A locked app's cell that isn't an edit: a merge another tab showed (the rows that ride along are the store's own), or only what is on the screen here is another. */
const noEdit = (v: string, seen?: string | null, shown?: string) => (!!seen && v.includes('"$edits":') && bare(seen) === bare(v)) || (!!shown && v.includes('"$same":') && versionOf(parseJson(v)) === versionOf(parseJson(shown)));

/** A time that happened: a finite number after OLD (0, NaN and a missing time are not, and would show as 1969). */
const real = (t: number | undefined) => (t !== undefined && Number.isFinite(t) && t > OLD ? t : undefined);
/**
 * What changed from `base` to `mine` (as both devices saw it), written into the store, each cell stamped `when(row)` (when the user made the edit,
 * if known) or now. No base (a first sync, or a device that lost its memory of the last one) means nothing was edited: `mine` only fills gaps, so it can't
 * bring back what others deleted or override what they changed.
 * The store can be ahead of `base`: a round took something in while the person was typing, or the app closed before a merge was shown. An edit there replaces
 * a value nobody here saw, so that value is kept as an open conflict (a workspace: the two are joined). `read`: `mine` was read out of a file, so nobody here made it over what this device holds.
 */
export function edit(s: MergeableStore, base: Json, mine: Json, when: (row: unknown[], cell: string) => number | undefined = () => undefined, read?: boolean, again?: Record<string, number>): { times: number[]; unsent: Unsent[] } {
  const B = flatten(base), M = flatten(mine), by = new Map<number, Cell[]>(), now = Date.now(), had0 = s.getMergeableContent(), held = tables(had0)[T]?.[0], over: Found[] = [], works: Conflict[] = [];
  if (!B.size) { fill(s, mine); return { times: [], unsent: [] }; }
  const was = boxes.get(s)?.unsent ?? new Map<string, Unsent>(), wrote = new Map<string, [prev: Stamped | null, at: number]>();
  const stamped = (c: Stamped) => decodeHlc(c[1])[0]; // (`when` is the caller's here)
  let last: number | undefined;
  const next = () => (last ??= pastMine(s, had0));
  const late = mineIn(s, had0), gap = gapOf(mine);
  const typedAt = (r: string, c: string, redo?: number) => real(when(JSON.parse(r), c) ?? redo) ?? now;
  const add = (r: string, c: string, v: string | null, shown0 = B.get(r)?.[c], redo?: number) => {
    // an edit is made over the value this device was looking at, so it is stamped after it even if this device's clock runs behind: it can't lose to what it replaced
    const seen0 = held?.[r]?.[0][c];
    if (r === '["data"]' && v && noEdit(v, seen0?.[0], shown0)) return;
    const seen = seen0 && ([seen0[0] ?? null, seen0[1], seen0[2]] as Stamped), at = unused(movedOn(typedAt(r, c, redo), Math.max(seen ? stamped(seen) + 1 : 0, next()), gap), late.times, late.top), list = by.get(at);
    const pend = was.get(`${r}\0${c}`), had = r === WORK && pend ? (pend[4] ?? undefined) : shown0;
    if (r === WORK && pend && (pend[4] ?? null) === v) return; // the store has it, joined with what came in
    const wait = hold(s, r, c);
    // not seen here: what the store took in since `base`, and a later value held back for a fast clock (noted now, while this one is at hand)
    for (const x of [seen && changedFrom(seen, had ?? null) && (r === WORK || read || !madeHere(seen, r, c)) ? seen : undefined, wait?.[1]]) {
      if (!x || x[0] === v || taken(x)) continue; // (what a lock took out is no delete)
      if (r !== WORK) { over.push([r, c, x]); continue; }
      if (x[0] == null || v == null || stamped(x) > at) continue; // a held one that stays later is joined when it is let in
      const [from, a, b] = [x === wait?.[1] ? (wait![2] || undefined)?.[0] : had, x[0], v].map((y) => (y == null ? undefined : parseJson(y))), out = join3(from, a, b), other = join3(from, b, a);
      if (!agree(sorted(out), sorted(other))) works.push(clashWork(c, { ...side(x), v: JSON.stringify(other) }, { v: JSON.stringify(out), at, by: devId() }));
      v = JSON.stringify(out);
    }
    if (isNoted(s, r, c, v, seen, !!redo)) return; // the store has this very edit (the app closed before the merge was shown, or it came by the other road): it keeps its time
    wrote.set(`${r}\0${c}`, [pend ? pend[2] : (seen ?? null), at]);
    if (list) list.push([r, c, v]); else by.set(at, [[r, c, v]]);
  };
  for (const [r, cells] of M) {
    for (const [c, v] of Object.entries(cells)) if (B.get(r)?.[c] !== v) add(r, c, v);
    for (const c of Object.keys(B.get(r) ?? {})) if (!(c in cells)) add(r, c, null);
  }
  const rides = (r: string) => { const [top, id] = steps(r); return top === "data" && typeof id === "string" && sealed((mine as { data?: Obj })?.data?.[id]); };
  const gone = [...B].flatMap(([r, cells]) => (M.has(r) || rides(r) ? [] : Object.keys(cells).map((c): [string, string] => [r, c]))); // a locked app's rows aren't deleted: they are in the sealed data
  for (const [r, c] of [...gone, ...goneUnder(s, had0, B, M)]) add(r, c, null);
  asSaved(s, again, B, M, held, (r, c, v, at) => rides(r) || add(r, c, v, undefined, Math.min(at, now)));
  const b = boxes.get(s), first = b?.untouched;
  if (b) b.untouched = false;
  if (first) for (const [r, c, , , shown] of was.values()) { // typed here, then put back as it was before a round carried it: seen at the first edit after loading, before anything came in
    const here = cellIn(M, r, c), stored = r === WORK ? shown : held?.[r]?.[0][c]?.[0];
    if (rides(r) || emptied(M, r, c)) continue; // it isn't in `mine` as a row: `sweep` sets it aside
    if (cellIn(B, r, c) === here && (stored ?? null) !== here) add(r, c, here);
  }
  const runs = lateRuns([...by.keys()], late.times, late.runs), put = new Map([...by].map(([at, cells]) => [at, tables(stamp(s, at, cells, undefined, runs.get(at), gap.seq()))[T]?.[0] ?? {}]));
  record(s, works, now);
  sweep(s, B, M, now);
  const unsent = [...wrote].flatMap(([k, [prev, at]]): Unsent[] => {
    const i = k.indexOf("\0"), r = k.slice(0, i), c = k.slice(i + 1), x = put.get(at)?.[r]?.[0][c];
    if (r === WORK && me?.kept && !(c in me.kept.ws && held?.[r]?.[0][c] && madeHere(held[r][0][c], r, c))) me.kept.ws[c] = B.get(r)?.[c] ?? null;
    return x ? [r === WORK ? [r, c, prev, x[1], M.get(r)?.[c] ?? null] : [r, c, prev, x[1]]] : [];
  });
  const out = { times: [...by.keys()], unsent: [...[...was].filter(([k]) => !wrote.has(k)).map(([, x]) => x), ...unsent] };
  if (b) b.unsent = new Map(out.unsent.map((x) => [`${x[0]}\0${x[1]}`, x]));
  if (!over.length) return out;
  const noted = new Set(open(s).map(pair)); // the two can be in a conflict already
  const after = tables(s.getMergeableContent())[T]?.[0] ?? {};
  record(s, over.flatMap(([r, c, x]) => {
    const put = after[r]?.[0][c];
    return put && where(r, c) ? [put[1] > x[1] ? clash(r, c, side(x), side(put)) : clash(r, c, side(put), side(x))] : [];
  }).filter((c) => !noted.has(pair(c))), now);
  return out;
}
const pair = (c: Conflict) => `${c.row}\0${c.cell}\0${[text(c.other, c.gone), text(c.keep, c.keepGone)].sort().join("\0")}`;
const OF_APP = new Set(["apps", "data", "grants", "signers", "locks"]);
/** The app a cell is of: its file, data, consent, publisher or lock. */
export const cellOf = (r: string, k: string) => { const [top, id = k.split("#")[0]] = steps(r) as string[]; return OF_APP.has(top!) ? id : undefined; };
/** Takes the apps in `out` out of a round about to leave, with the questions about them: the others keep what they have of them, as nothing says they are gone. This device's own file has it all. */
export function leaveOut(s: MergeableStore, out: Set<string>) {
  const b = boxes.get(s)!, asked = new Set(Object.keys(s.getTable(K)).filter((id) => out.has(String(s.getCell(K, id, "a"))))), its = (t: string, r: string, k: string) => (t === T ? out.has(cellOf(r, k)!) : t === K && asked.has(r));
  swap(s, without(s.getMergeableContent(), its));
  b.base &&= without(b.base, its);
  b.unsent = new Map([...(b.unsent ?? [])].filter(([, [r, c]]) => !out.has(cellOf(r, c)!)));
}
const formsIn = (c: Content, own: boolean, out = new Map<string, number>()) => { each(c, (t, r, k, cell) => { if (!own && t === T && k === "$version" && cell[0]) out.set(cellOf(r, k)!, Number(cell[0])); }); return out; };
/** The data version this app came in with, if any did. */
export const formOf = (s: MergeableStore, id: string) => { const f = boxes.get(s)?.forms; return f ? f.get(id) ?? 0 : Infinity; }; // nothing came in at all: nobody else typed in the old shape
/** An app's data as the others have it: without this device's edits `mine`, which nobody was sent, and with what those took the place of. */
export function theirsOf(s: MergeableStore, id: string, mine: Unsent[]): Json | undefined {
  const c = s.getMergeableContent(), its = mine.filter(([r, k]) => cellOf(r, k) === id), x = load(unnoted(c, its).was), at = new Map(its.map(([r, k, , t]) => [`${r}\0${k}`, t]));
  for (const q of open(s)) if (q.row && q.app === id && at.has(`${q.row}\0${q.cell}`) && cellAt(c, q.row, q.cell!)?.[1] === at.get(`${q.row}\0${q.cell}`)) { if (q.gone) x.delCell(T, q.row, q.cell!, true); else x.setCell(T, q.row, q.cell!, text(q.other)); }
  return (snapshot(x) as { data?: Obj }).data?.[id] as Json | undefined;
}
type Aside = { asked: string[]; data: Json };
/** The two texts of a question ("nothing" is null) but for those that are one of `known` here. */
const strange = (c: Conflict, known: (string | null | undefined)[]) => [c.keepGone ? null : text(c.keep), c.gone ? null : text(c.other)].filter((v) => !known.some((y) => (y ?? null) === v));
/** The entry a row is in: the row up to its first id. */
const entryAt = (r: string) => { const p = steps(r); return JSON.stringify(p.slice(0, p.findIndex(Array.isArray) + 1 || undefined)); };
/** The texts others typed at a place `typed` changed, which only a question holds: each as the data it would have been, to go through the update's steps too. Those of one entry together. */
export function asides(s: MergeableStore, id: string, was: Json, typed: Json): Aside[] {
  const [W, X] = [was, typed].map((d) => flatten({ data: { [id]: d } })), held = tables(s.getMergeableContent())[T]?.[0] ?? {}, out: { of: string; at: Set<string>; asked: string[]; x: MergeableStore }[] = [];
  const all = open(s).filter((c) => c.app === id && c.row && W!.get(c.row)?.[c.cell!] !== X!.get(c.row)?.[c.cell!]);
  for (const [c, r, k] of all.map((c) => [c, c.row!, c.cell!] as const)) for (const v of strange(c, [W!.get(r)?.[k], X!.get(r)?.[k], held[r]?.[0][k]?.[0]])) {
    let one = out.find((y) => y.of === entryAt(r) && !y.at.has(`${r}\0${k}`));
    if (!one) { out.push((one = { of: entryAt(r), at: new Set(), asked: [], x: load() })); fill(one.x, { data: { [id]: typed } }); }
    one.at.add(`${r}\0${k}`); one.asked.push(c.id!);
    if (v === null) one.x.delCell(T, r, k, true); else one.x.setCell(T, r, k, v);
  }
  return out.map(({ asked, x }) => ({ asked, data: (snapshot(x) as { data: Obj }).data[id] as Json }));
}
/**
 * What was typed in the old shape of an app's data (`was` to `typed`), in the new one (`from` to `to`, the same two after the update's steps), as this device's edit. A cell typed at a place the new shape
 * has otherwise gets what is there now, and a question about it is moot: the edit asks at its new place, if somebody else changed that, and so does each of `others` (`asides`). One the new shape has no place for stays asked.
 */
export function reshaped(s: MergeableStore, id: string, was: Json, typed: Json, from: Json, to: Json, others: Aside[]) {
  const [W, X, N] = [was, typed, to].map((d) => flatten({ data: { [id]: d } })), held = tables(s.getMergeableContent())[T]?.[0] ?? {}, old = new Set<string>(), stay = new Set<string>();
  const cells = [...X!].flatMap(([r, x]) => Object.entries(x).flatMap(([k, v]): Cell[] => { const want = N!.get(r)?.[k] ?? null; return W!.get(r)?.[k] !== v && want !== v ? (old.add(`${r}\0${k}`), held[r]?.[0][k]?.[0] === v ? [[r, k, want]] : []) : []; }));
  restore(s, Math.max(Date.now(), ...cells.map(([r, k]) => when(held[r]![0][k]!) + 1)), cells);
  const now = snapshot(s) as { data: Obj }, as = (d: Json) => ({ ...now, data: { ...now.data, [id]: d } }) as unknown as Json, out = edit(s, as(from), as(to), undefined, true);
  for (const x of others) {
    const V = flatten({ data: { [id]: x.data } }), only = (r: string, k: string) => V.get(r)?.[k] !== N!.get(r)?.[k];
    if ([...V.keys(), ...N!.keys()].some((r) => Object.keys({ ...V.get(r), ...N!.get(r) }).some((k) => only(r, k)))) record(s, offered(as(x.data), snapshot(s), only).filter((c) => !open(s).some((y) => pair(y) === pair(c)))); else x.asked.forEach((q) => stay.add(q));
  }
  for (const c of open(s)) if (old.has(`${c.row}\0${c.cell}`) && !stay.has(c.id!)) s.setCell(K, c.id!, "rs", JSON.stringify({ pick: "keep", at: Date.now(), by: devId(), prev: "" }));
  return out;
}
/** `content` as it was before the edits `some`, which nobody was sent; and their times: `back` of those that put back what was there. */
export function unnoted(content: Content, some: Unsent[]) {
  const at = (put: boolean, by: string) => Object.fromEntries(some.flatMap(([r, c, prev, x]) => ((cellAt(content, r, c)?.[0] ?? null) === (prev?.[0] ?? null)) === put ? [[r + by + c, when([null, x, 0])]] : []));
  return { was: boxes.get(load(content, undefined, some))!.base!, back: at(true, "\0"), edits: at(false, " ") };
}
/** Every cell of the apps removed or put back here (`at`: app id, when), in the store or in `mine`, as `edit` takes them `again` (ADR 0179): one back where it was when last synced reads as no change. `undone` (likewise): removed and put back before a round took it along. Only what an older removal elsewhere took counts there, never what somebody typed. */
export function movedCells(s: MergeableStore, mine: Json, at: Record<string, number>, undone: Record<string, number> = {}) {
  const held = s.getMergeableContent() as Content, removal = (id: string) => { const x = Object.hasOwn(undone, id) && cellAt(held, '["apps"]', id); return x && x[0] == null && when(x) <= undone[id]! ? x : undefined; };
  const out: Record<string, number> = {}, last = Math.max(...Object.values(at));
  const add = (r: string, k: string, x?: Stamped) => {
    const id = cellOf(r, k), took = id !== undefined && x?.[0] === null ? removal(id) : undefined, moved = took && by(x!) === by(took) && when(x!) >= when(took) ? undone[id!] : r === "[]" && OF_APP.has(k) ? last : id !== undefined && Object.hasOwn(at, id) ? at[id] : undefined; // row "[]": the word that there are none at all
    if (moved) out[`${r}\0${k}`] = moved;
  };
  if (last > 0) each(held, (t, r, k) => t === T && add(r, k));
  for (const [r, cells] of flatten(mine)) for (const k of Object.keys(cells)) add(r, k, cellAt(held, r, k));
  return out;
}
/** Changed here and put back to what the share last held (ADR 0176): edits all the same, unless the store has one that late. Not where that very text still waits for a slow clock here: it would be asked about beside itself. Nor of what is in sealed data this device never showed: it can't say that isn't there. */
function asSaved(s: MergeableStore, again: Record<string, number> = {}, B: Rows, M: Rows, held: Tables[string][0] | undefined, add: (r: string, c: string, v: string | null, at: number) => unknown) {
  for (const [k, at] of Object.entries(again)) {
    const i = k.indexOf("\0"), r = k.slice(0, i), c = k.slice(i + 1), here = cellIn(M, r, c), x = held?.[r]?.[0][c];
    if (cellIn(B, r, c) === here && !(x && when(x) >= at) && !(here === null && x && (taken(x) || shutBy(x))) && !emptied(M, r, c) && hold(s, r, c)?.[1][0] !== here) add(r, c, here, at);
  }
}
/** An edit that isn't what was shown (`had`). */
const changedFrom = (x: Stamped, had: string | null) => decodeHlc(x[1])[0] > OLD && x[0] !== had;
const cellIn = (rows: Rows, r: string, c: string) => rows.get(r)?.[c] ?? null;
/** A list emptied together with another device: its order cell is what still says it is a list. */
const emptied = (M: Rows, r: string, c: string) => c === ORD && M.get(JSON.stringify(steps(r).slice(0, -1)))?.[steps(r).at(-1) as string] === "[]";
/** A snapshot without times (a folder's files, a backup): fills in what the store lacks, never overwrites or removes. */
function fill(s: MergeableStore, was: Json, old = OLD) {
  stamp(s, old, [...flatten(was)].flatMap(([r, cells]) => Object.entries(cells).map(([c, v]): Cell => [r, c, v])));
}
/** What a backup (or link) holds at cells where yours hold something else: yours stay, and theirs are kept as open conflicts so the person can choose (names "backup" and "here" are not devices). */
export function differ(mine: Json, theirs: Json, at = Date.now()): Conflict[] {
  const M = flatten(mine), out: Conflict[] = [];
  for (const [r, cells] of flatten(theirs)) {
    for (const [c, v] of Object.entries(cells)) {
      const m = M.get(r)?.[c];
      if (m !== undefined && m !== v && where(r, c)) out.push({ ...clash(r, c, { v, at: at - 1, by: "~backup" }, { v: m, at, by: "~here" }), ids: `import:${getHash(v)}:${getHash(m)}` });
    }
  }
  return out;
}
/** Your snapshot with `theirs` added where yours has nothing (a backup's, a link's data): yours win. */
export function union(mine: Json, theirs: Json) {
  const s = load();
  s.transaction(() => flatten(mine).forEach((cells, r) => Object.entries(cells).forEach(([c, v]) => s.setCell(T, r, c, v))));
  fill(s, theirs);
  return snapshot(s);
}
/** Content of newer or unknown makers is refused with a message rather than merged wrong. */
export class Newer extends Error {
  constructor() { super("Another of your devices uses a newer Utopia. Update this device to sync with it."); }
}
/** Called with how far ahead (ms) the newest stamp of content taken in is, when it is beyond SKEW: a device's clock is off, this one's or another's. */
const skewed = new Set<(ms: number) => void>();
export const onSkew = (f: (ms: number) => void) => (skewed.add(f), () => void skewed.delete(f));
/** The format this build writes (`v` 5: only 2.8.10 and later sync with each other, ADR 0198; `v` 4: 2.8.8 and 2.8.9; `v` 3: open conflicts that never age out, with both versions; `v` 2 had floors and an expiring history of overwritten edits). Older builds refuse it with `Newer`, so they never merge it wrong. */
const VERSION = 5, OLDEST = 4; // OLDEST: what 2.8.8 and 2.8.9 left in a mailbox is still taken in
const lates = new Set<(who: string[]) => void>();
/** Called with the names of the devices that still have an older Utopia. */
export const onLate = (f: (who: string[]) => void) => (lates.add(f), () => void lates.delete(f));
/**
 * Whether an older Utopia wrote this content; the devices in it that have one are named to `onLate`. What stands in a mailbox is read once, on the way
 * over (the older one refuses it from then on); what a version before `OLDEST` left there throws `Past`, before anything is taken in or written. `all`: that content with
 * the changes after it. `live`: that device itself is on the line, and is refused: it keeps its edits and brings them once it is updated. `open`: anyone may write there (an owner's inbox), so nothing in it stops a round.
 */
export function late(theirs: Json, live = false, all = (theirs as { crdt?: Content } | undefined)?.crdt, open = false) {
  if (!isObj(theirs) || !Object.keys(theirs).length || theirs.v === VERSION) return false;
  if (!live && !open && !(Number(theirs.v) >= OLDEST)) throw new Past();
  const who = Object.entries(tables(all)[D]?.[0] ?? {}).flatMap(([id, [r]]) => (id !== me?.client && r.v?.[0] !== String(VERSION) && r.n?.[0] ? [String(r.n[0])] : [])); // an older one doesn't note this `v` in its row
  if (who.length) lates.forEach((f) => f(who));
  if (live) throw new Behind(who);
  return true;
}
/** What is kept in this place was made before 2.8.8: it isn't read any more, and stays as it is. */
export class Past extends UserError {
  constructor(said = "What is kept there was made by an older Utopia, before 2.8.8. This one no longer reads it and leaves it as it is. To sync from here, use a new sync code, or choose a new, empty folder.") { super(said); }
}
/** Another device has an older Utopia: nothing is taken from it or given to it. */
export class Behind extends UserError {
  constructor(who: string[] = []) { super("{name} has an older Utopia. Update it there to sync again: nothing made there is lost.", { name: who.join(", ") || "The other device" }); }
}
/**
 * Takes in another device's content (what `wire` made); an old snapshot (no `crdt`) is filled in.
 * `own`: it is this device's own round coming home (`own`), not news.
 * `guest`: it is an app out of a share (roads.ts): the rows that say what the devices there have seen are read, to tell what was made over what, and not kept.
 * `onto`: only what changed was sent, by somebody who had all of `onto` by then: an edit that is in there was seen, and whoever sent an edit made without seeing it has asked about it.
 * `mirror`: the store stands for what a relay, folder or other space holds, so it gets exactly what was sent, with no record put back together and nothing held back for a clock: or it would seem to lack what waits here, and that never came in.
 */
export function take(s: MergeableStore, theirs: Json, now = Date.now(), { mirror = false, own = mirror, quiet, guest, onto, chosen }: { mirror?: boolean; own?: boolean; quiet?: boolean; guest?: boolean; onto?: Content; chosen?: boolean } = {}) {
  if (!isObj(theirs)) throw new Error("Not a sync payload"); // a damaged one is refused whole, never half-merged
  if ("v" in theirs && (theirs.v as number) > VERSION) throw new Newer();
  if (!("crdt" in theirs)) return fill(s, theirs);
  let c = finish(noVault(theirs.crdt as Content), () => s.getMergeableContent(), mirror), ahead = 0;
  const prior = (r: string, k: string) => { const was = tables(c)[H]?.[0][devId()]?.[0][r + "\0" + k]?.[0]; return hold(s, r, k) ?? (was == null ? undefined : (JSON.parse(was) as ReturnType<typeof hold>)); }; // this device's own note, also when the store it is in comes in (a round's result)
  const b = boxes.get(s), tooNew = (r: string, k: string, cell: Stamped) => when(cell) > now + SKEW + (madeHere(cell, r, k) ? GAP : 0); // a clock behind stamps its own edits up to GAP ahead
  c = aside(s, c, now, own, tooNew, chosen);
  const came = lift(s, c, tooNew, mirror, own);
  const twice = sameStamp(s, c, own), all = c; // what was sent, including cells held back below: a clash with one is found now, not when it is let in (this device may have sent its own side on by then)
  if (guest) c = without(c, (t) => t === D);
  const local = s.getMergeableContent();
  if (b) { b.untouched = false; b.forms = formsIn(all, own, b.forms); }
  const has = (x: Content, t: string, r: string, k: string) => !!tables(x)[t]?.[0][r]?.[0][k];
  each(c, (_t, _r, _k, cell) => (ahead = Math.max(ahead, when(cell) - now)));
  if (ahead > SKEW && !own) { // a clock is off: those cells wait (the sender keeps them) until this clock reaches them
    skewed.forEach((g) => g(ahead));
    c = without(c, (t, r, k, cell) => t !== K && tooNew(r, k, cell)); // conflicts come in at once: nobody sends them again
    // note the held cells and the stamp this device has at each ("-" for none): an edit made meanwhile is concurrent with the held cell, though the next sync's base will already include it
    each(all, (t, r, k, cell) => tooNew(r, k, cell) && !(t === T && (hold(s, r, k)?.[1][1] ?? "") > cell[1]) && (t === T ? s.setCell(H, devId(), r + "\0" + k, JSON.stringify([prior(r, k)?.[0] ?? tables(local)[T]?.[0][r]?.[0][k]?.[1] ?? "-", cell, ...(r === WORK ? [prior(r, k)?.[2] ?? ((x) => (x && sawIt(all, x, local) === false ? false : x))(tables(b?.base)[T]?.[0][r]?.[0][k])] : [])])) : t === F && s.setCell(H, devId(), "\0" + k, JSON.stringify(["-", cell])))); // a floor is held back too, and sent on like a held cell: dropping it would forget the deletes it stands for
  }
  // Compaction left a floor behind: a cell this device held at its last sync (`since`, `base`) that their content lacks and that is not newer than the floor was deleted over there (an edit of it too: its delete may have been newer), so it goes; `lost` lists an edit that goes.
  const floor = floorOf(c);
  if (floor) dropped(s, local, c, b, floor, mirror, now);
  // An edit here that the floor reaches (stamped no later than it) and their content lacks may have been deleted over there after its marker was compacted away: it stays, as a conflict with that delete.
  // A floor held back (a fast clock) counts too, and a seeded cell it reaches goes, so it is not sent back.
  const reach = floorOf(all), gone: [string, string, Stamped][] = [], known = (t: string, r: string, k: string, cell: Stamped) => when(cell) <= b!.since || (!!b!.base && has(b!.base, t, r, k)); // known: held at the last sync
  if (b && reach) each(local, (t, r, k, cell) => t === T && cell[0] != null && when(cell) <= reach && !has(all, t, r, k) && (reach > floor || !known(t, r, k, cell)) && gone.push([r, k, cell]));
  if (gone.length) record(s, unseen(gone, records(all), reach), now);
  if (b && reach > floor) swap(s, without(s.getMergeableContent(), (t, r, k, cell) => t === T && when(cell) <= OLD && gone.some(([r2, k2]) => r2 === r && k2 === k) && known(t, r, k, cell)));
  if (!mirror) seenFirst(s, c, b?.base, [own, quiet]);
  const mid = s.getMergeableContent(), found = [...twice, ...asked(s, b, mid, all, own || !!guest || outside.has(s), onto, chosen)];
  const joint = b?.base && !mirror ? together3(mid, c, b.base, (k) => hold(s, WORK, k)?.[2]) : { cells: [], hits: [] };
  if (!mirror && !own) each(c, (t, r, k, inc) => { // not what a held cell was waiting over: `wire` sends the held one on in place of this one, so the two are noted here
    const [was, x] = (t === T && hold(s, r, k)) || [];
    if (!x || was === inc[1] || x[1] === inc[1] || sameStamped(x, inc) || when(inc) <= OLD || oneHand(x, inc, r, k) || (!twoPhones(x, inc, r, k) && sawIt(theirs.crdt, x, local))) return;
    const [lose, win] = x[1] > inc[1] ? [inc, x] : [x, inc];
    if (r === WORK ? lose[0] != null && win[0] != null && !within(parseJson(lose[0]), parseJson(win[0])) : where(r, k)) found.push(r === WORK ? clashWork(k, side(lose), side(win)) : clash(r, k, side(lose), side(win)));
  });
  const { back, hits } = mirror ? { back: [], hits: found } : keepWhole(before(mid, came), c, b?.base, found); // before applying: the values a delete beats are gone after
  each(c, (t, r, k, cell) => { const x = t === T ? r : t === F ? "" : undefined; x !== undefined && cell[1] >= (hold(s, x, k)?.[1][1] ?? "~") && s.delCell(H, devId(), x + "\0" + k); }); // let in now: no longer held
  if (!mirror) sayMine(s, c, mid, !!quiet); // now: what comes in, or a join, can take the place of this device's newest edit
  s.applyMergeableChanges(c as never);
  unwait(s, c, b, floor);
  for (const [at, cells] of back) restore(s, at, cells);
  for (const [at, cell] of joint.cells) restore(s, at, [cell]);
  record(s, [...hits, ...joint.hits], now);
  backIn(s, now, mirror, own);
  if (!mirror) (keyStays(s, [mid, all]), record(s, [...renamed(s), ...shapes(s)], now));
  tidy(s, now);
}
/** The store has this very edit: with a time of its own, or as the other road has it. */
const isNoted = (s: MergeableStore, r: string, k: string, v: string | null, x?: Stamped, redo?: boolean) => !redo && !!x && x[0] === v && !taken(x) && (when(x) > OLD || !!boxes.get(s)?.given?.cells.has(`${r}\0${k}`));
/**
 * Takes in what this device's other road holds of an app (roads.ts), each cell with its own stamp, also one as old as can be: `edit` then stamps none of it again.
 * What the base has the same value of was seen there at that time, so it counts as seen here.
 */
export function carry(s: MergeableStore, c: Content, again: Record<string, number> = {}) {
  const b = boxes.get(s)!, had = b.base && clone(b.base), cells = without(c, (t, r, k, x) => t !== T || (!!had && onlyAnew(c, r, k, x, cellAt(had, r, k)?.[0], again)));
  take(s, { crdt: cells }, undefined, { quiet: true }); // (no word yet of this device's own: written before the share's is in, it would be a change to send)
  b.given = { cells: new Set(), makers: Object.fromEntries(Object.entries(tables(c)[D]?.[0] ?? {}).flatMap(([id, [row]]) => (row.n?.[0] && row.t?.[0] ? [[id, String(row.t[0])]] : []))) };
  each(cells, (_t, r, k, cell) => { b.given!.cells.add(`${r}\0${k}`); const x = had ? cellAt(had, r, k) : undefined; if (x && sameStamped(x, cell)) tables(had)[T]![0][r]![0][k] = cell; });
  if (had) b.base = rehash(had);
}
/** A cell that turning the lock off only wrote again (`edit`): it says what the share last held (`was`), and nobody typed it under the lock (`again`). It is as old as the share's, so another person's text for it stands and is no question. */
const onlyAnew = (c: Content, r: string, k: string, x: Stamped, was: string | null | undefined, again: Record<string, number>) => x[0] != null && x[0] === was && byOff(c, r, x) && !again[`${r}\0${k}`];
/** The person's own store takes the share's text (`theirs`) over such a cell: there its stamp alone is newer. `base`: what the share last held. */
export function giveWay(s: MergeableStore, theirs: Content, base: Json, again: Record<string, number>, now = Date.now()) {
  const c = s.getMergeableContent() as Content, B = flatten(base), put: Cell[] = [];
  each(theirs, (t, r, k, x) => { const own = t === T ? cellAt(c, r, k) : undefined; if (own && x[0] !== own[0] && x[1] < own[1] && onlyAnew(c, r, k, own, cellIn(B, r, k), again)) put.push([r, k, x[0]]); });
  if (put.length) write(s, put, now);
}
/** What was typed under the lock of `app`, by the times in its sealed data (`t`): later than the lock took those rows out. */
export const typedUnder = (c: Content, app: string, t: Clear["t"], now = Date.now()): Record<string, number> => Object.fromEntries(cellsOf(c, app).flatMap(([r, k, x]) => (taken(x) && t[r]?.[k] && decodeHlc(t[r]![k]!)[0] > when(x) ? [[`${r}\0${k}`, now]] : [])));
/** Says of the devices that made what was carried in, under this device's name, that their edits up to the newest one here are known: who holds this has seen them. Only of this person's own devices, and never of a time still to come: a cell from the share can bear anybody's name. */
function tellMakers(s: MergeableStore) {
  const said = boxes.get(s)?.given?.makers ?? {}, makers = Object.keys(said).filter((x) => x !== me?.client), top: Record<string, string> = {};
  if (!me || !makers.length) return;
  each(s.getMergeableContent(), (t, _r, _k, cell) => { const id = t === T && when(cell) > OLD ? makers.find((x) => cell[1].endsWith(x)) : undefined; if (id && when(cell) <= Date.now() + SKEW && cell[1] > (top[id] ?? "")) top[id] = cell[1]; });
  for (const [id, t] of Object.entries(top)) if (t > String(s.getCell(D, id, "t") ?? "")) s.setPartialRow(D, id, { n: String(s.getCell(D, id, "n") ?? "") || myName(s), t });
}
/**
 * Two values under one stamp are two edits: a phone put back from an image has forgotten the times it used since and, with its clock behind, uses one again; two phones put back from one image do too.
 * Whoever meets both writes the very same cell, chosen by the values alone: at that time still, so whatever is really later wins, but after every device's own. The other value is asked about.
 */
const PAIR = "zz"; // how the writer of such a cell begins: after (nearly) every device's
function sameStamp(s: MergeableStore, theirs: Content, own: boolean): Conflict[] {
  if (own) return [];
  const here = s.getMergeableContent(), put: [string, string, Stamped][] = [], out: Conflict[] = [];
  const name = (x: Stamped) => `${when(x)}:${getHash(x[0] ?? "")}`; // by the pair alone: one question, whoever meets it, however often
  each(theirs, (t, r, k, inc) => {
    if (t !== T || when(inc) <= OLD) return;
    const held = hold(s, r, k), mine = cellAt(here, r, k);
    for (const x of [mine, held?.[1]].filter((y) => twoTexts(y, inc)) as Stamped[]) {
      const [lose, win] = (x[0] ?? "") > (inc[0] ?? "") ? [inc, x] : [x, inc], cell = joined(win, x[1] > inc[1] ? x[1] : inc[1]);
      if (x === mine) put.push([r, k, cell]);
      else s.setCell(H, devId(), `${r}\0${k}`, JSON.stringify([held![0], cell, ...held!.slice(2)]));
      if (where(r, k)) out.push({ ...(r === WORK ? clashWork(k, side(lose), side(win)) : clash(r, k, side(lose), side(win))), ids: `${name(lose)}|${name(win)}` });
    }
  });
  if (put.length) s.applyMergeableChanges(content(put) as never);
  return out;
}
/** Two texts of one time from one writer; or one of them with what two others became. */
const twoTexts = (a: Stamped | undefined, b: Stamped) => !!a && when(a) === when(b) && !sameStamped(a, b) && !taken(a) && !taken(b) /* the lock's mark is no text */ && (by(a) === by(b) || paired(a, b));
const joined = (x: Stamped, stamp: string): Stamped => { const at = `${stamp.slice(0, -5)}${PAIR}${getHash(x[0]!).toString(36).padStart(3, "0").slice(-3)}`; return [x[0], at, getCellHash(x[0]!, at)]; };
const content = (cells: [string, string, Stamped][]) => { const put = rehash([[{}, "", 0], [{}, "", 0]]); for (const [r, k, x] of cells) ((tables(put)[T] ??= [{}, "", 0])[0][r] ??= [{}, "", 0])[0][k] = x; return rehash(put); };
/** What waits here for this clock (`H`) came from others: deleted over there before a compaction `floor`, it isn't sent on as if it were new. Once `c` is in: a phone put back from an image gets its own note back with it. */
function unwait(s: MergeableStore, c: Content, b: Box | undefined, floor: number) {
  if (!b) return;
  const has = (x: Content, t: string, r: string, k: string) => !!tables(x)[t]?.[0][r]?.[0][k];
  for (const [key, json] of Object.entries(s.getRow(H, devId()))) { const cut = key.indexOf("\0"); if (cut > 0 && typeof json === "string" && when(parseJson<[string, Stamped]>(json)[1]) <= floor && !has(c, T, key.slice(0, cut), key.slice(cut + 1))) s.delCell(H, devId(), key); }
}
/** What this device still holds of what others deleted before a compaction `floor`: it goes, or, edited here since, stays whole and is asked about. */
function dropped(s: MergeableStore, local: Content, c: Content, b: Box | undefined, floor: number, mirror: boolean, now: number) {
  if (!b) return;
  const has = (x: Content, t: string, r: string, k: string) => !!tables(x)[t]?.[0][r]?.[0][k];
  const went = (r: string) => !!b.base && has(b.base, T, r, "id") && !has(c, T, r, "id"); // a list item known at the last sync and gone over there: what was added to it here goes the same way, never left without it
  const stale = (t: string, r: string, k: string, cell: Stamped) => t === T && when(cell) <= floor && !has(c, t, r, k) && (when(cell) <= b.since || (!!b.base && (has(b.base, t, r, k) || went(r))));
  const at: [string, string, Stamped][] = [];
  each(local, (t, r, k, cell) => stale(t, r, k, cell) && at.push([r, k, cell]));
  if (at.length) {
    swap(s, without(s.getMergeableContent(), stale)); // not `local`: the cells held back above are in the store now
    const here = records(local), there = records(c), shut = sealedApps(local, c);
    // edited here since the floor and gone whole over there: the record stays whole, its older cells stamped past the floor so no one drops them again
    const root = rootBy((p) => !there.has(p) && !!here.get(p)?.some(([, , x]) => x[0] != null && when(x) > floor));
    const kept = mirror ? [] : at.filter(([r, , cell]) => cell[0] != null && !shut.has(appOf(r)) && root(r) !== undefined);
    restore(s, floor + 1, kept.map(([r, k, cell]) => [r, k, cell[0]]));
    const roots = new Set(kept.map(([r]) => root(r)!)); // and the person says whether it stays: whoever deleted it doesn't see it come back in silence
    record(s, [...roots].flatMap((p) => unseen(records(s.getMergeableContent()).get(p) ?? [], there, floor).flatMap((x) => !x.app ? [] : group({ ...x, other: x.keep, gone: true, at: x.keepAt!, by: x.keepBy, keep: x.other, keepGone: false, keepAt: x.at, keepBy: x.by, ids: x.ids!.split("|").reverse().join("|") }, p))), now);
    // a cell deleted over there after its marker was compacted away: this device can't tell an old copy from an edit nobody there saw, so its value is kept as a conflict first
    const whole = new Set(kept);
    record(s, unseen(at.filter((x) => !whole.has(x)), there, floor), now);
  }
}
/**
 * A store made from a base has no times for it (`seed`), so an edit here couldn't be stamped after the value it replaced: with a clock behind the other's, a row deleted
 * here would come back. What comes in with the value this device was looking at is that value: the edit made over it is stamped after it.
 * What another device sent earlier in this round is no edit made here (`came`, by its very stamp and value): whoever put the old value back did so over it. `ours`: what comes from this person's own store (a share's round takes it along) is theirs all the same.
 */
/** Written as a lock was turned off: every row gets a new time then, within this moment, and nobody typed it. */
const byOff = (c: Content, r: string, x: Stamped) => { const off = lockOf(c, appOf(r)), after = off?.[0] === null && by(off) === by(x) ? when(x) - when(off) : -1; return after >= 0 && after < GAP; };
/**
 * Whether a whole entry or app got its times at once in `c`, as when a lock is turned off: nobody typed `x`. What no edit of a field touches tells: the `id` of the entry it is in;
 * outside of one, or where the entry was deleted here (`mine`: put back, it is new as a whole too), every other `id` the app had (`base`) and its `$version`.
 */
function allAnew(c: Content, base: Content) {
  const marks = new Map<string, [string, number][]>();
  return (r: string, x: Stamped, mine: Stamped) => {
    const app = appOf(r), own = JSON.stringify(["data", app]);
    let e = r;
    while (e !== own && steps(e).length > 2 && !cellAt(c, e, "id")) e = JSON.stringify(steps(e).slice(0, -1));
    const y = cellAt(c, e, "id"), inside = `${e.slice(0, -1)},`;
    if (e !== own && mine[0] != null) return !!y && when(y) === when(x);
    if (!marks.has(app)) marks.set(app, Object.entries(tables(base)[T]?.[0] ?? {}).flatMap(([row, [cells]]) => {
      const k = row === own ? "$version" : "id", had = row === own || row.startsWith(`${own.slice(0, -1)},`) ? cells[k] : undefined;
      return had && had[0] != null ? [[row, when(cellAt(c, row, k) ?? had)] as [string, number]] : [];
    }));
    const others = marks.get(app)!.filter(([row]) => e === own || (row !== e && !row.startsWith(inside)));
    return others.length > 0 && others.every(([, at]) => at >= when(x));
  };
}
/** An edit typed before `inc` was written, by the times of the person's own store: put back there meanwhile, or clocks differ (`putBack`). */
const toAsk = (b: Box | undefined, r: string, k: string, inc: Stamped, anew: () => boolean): [string, string, Stamped][] => ((b?.loaded || b?.given?.cells.has(`${r}\0${k}`)) && !sawThen(b, inc) && !anew() && where(r, k) ? [[r, k, inc]] : []);
const came = new WeakMap<MergeableStore, Set<string>>();
function seenFirst(s: MergeableStore, theirs: Content, base: Content | undefined, ours: (boolean | undefined)[]) {
  if (!base) return;
  const sent = came.get(s) ?? new Set<string>(), cellKey = (r: string, k: string, x: Stamped) => JSON.stringify([r, k, x[1], x[0]]);
  came.set(s, sent);
  const local = s.getMergeableContent(), late = new Map<number, Cell[]>(), b = ours.some(Boolean) ? undefined : boxes.get(s), back: [string, string, Stamped][] = [], at = (x: Content, r: string, k: string) => { const all = tables(x)[T]?.[0][r]?.[0]; return all && Object.hasOwn(all, k) ? all[k] : undefined; }; // a field may be called "constructor"
  const anew = allAnew(theirs, base);
  each(theirs, (t, r, k, inc) => {
    const was = t === T ? at(base, r, k) : undefined, mine = was && at(local, r, k);
    if (!was || when(was) > OLD) return;
    if (!sameStamped(was, inc)) return void (ours.some(Boolean) || sent.add(cellKey(r, k, inc)));
    if (!mine || sent.has(cellKey(r, k, mine)) || sameStamped(mine, inc) || when(mine) <= OLD || mine[1] > inc[1] || sawIt(theirs, mine, local)) return; // seen, and put back as it was: that is a change made over it
    back.push(...toAsk(b, r, k, inc, () => byOff(theirs, r, inc) || anew(r, inc, mine)));
    const next = when(inc) + 1, list = late.get(next), cell: Cell = [r, k, mine[0] ?? null];
    if (list) list.push(cell); else late.set(next, [cell]);
  });
  for (const [to, cells] of late) restore(s, to, cells);
  if (back.length) { const now = s.getMergeableContent(); record(s, back.map(([r, k, x]) => clash(r, k, side(x), side(cellAt(now, r, k)!)))); }
}
/**
 * One device made a value a text (or a plain list), another an object or a list of records at the same place: a cell and rows below it, of which only the rows
 * show. The later one stands, the other goes and is an open conflict. Every device works out the same cells (`restore`). An empty value says nothing, and next to a sealed one the rows ride along (`unflatten`).
 */
const STEP = /"(?:[^"\\]|\\.)*"|\{(?:"(?:[^"\\]|\\.)*"|[^"}])*\}|[^,[\]]+/g; // one step of a row's path
function shapes(s: MergeableStore): Conflict[] {
  const held = tables(s.getMergeableContent())[T]?.[0] ?? {}, below = new Map<string, [string, unknown[], string][]>(), out: Conflict[] = [];
  for (const [r, [cells]] of Object.entries(held)) {
    if (!Object.values(cells).some((x) => x[0] != null)) continue;
    for (const m of r.matchAll(STEP)) { // the row's own text, not a parse of each: this runs over every row of a round
      if (m.index < 2 || m[0][0] !== '"') continue;
      const row = `${r.slice(0, m.index - 1)}]`, up = held[row];
      if (!up) continue;
      const k = m[0].includes("\\") ? parseJson<string>(m[0]) : m[0].slice(1, -1), v = up[0][k]?.[0];
      if (v == null || v === "[]" || v === "{}" || sealed(parseJson(v))) continue;
      const at = JSON.stringify([row, k]), p = steps(r), list = below.get(at);
      if (list) list.push([r, p, row]); else below.set(at, [[r, p, row]]);
    }
  }
  for (const [at, list] of below) {
    const [row, k] = parseJson<[string, string]>(at), one = held[row]![0][k]!, live = list.flatMap(([r]) => Object.entries(held[r]![0]).filter(([, x]) => x[0] != null).map(([c, x]): Found => [r, c, x]));
    const last = live.reduce((a, b) => (b[2][1] > a[2][1] ? b : a))[2], wins = one[1] > last[1], n = steps(row).length + 1;
    const all: Side = { ...side(last), v: JSON.stringify(unflatten(Object.fromEntries(list.map(([r, p]) => [JSON.stringify(p.slice(n)), Object.fromEntries(live.filter((x) => x[0] === r).map(([, c, x]) => [c, x[0]]))])))) };
    if (when(wins ? last : one) > OLD && where(row, k)) { const c = wins ? clash(row, k, all, side(one)) : clash(row, k, side(one), all); out.push({ ...c, ids: `${c.ids}|rows` }); } // the cell itself can clash with the same two stamps
    restore(s, Math.max(when(one), when(last)) + 1, wins ? live.map(([r, c]): Cell => [r, c, null]) : [[row, k, null]]);
  }
  return out;
}
const sorted = (v: Json): Json => (Array.isArray(v) ? v.map(sorted).sort((a, b) => (canon(a) < canon(b) ? -1 : 1)) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sorted(x)])) : v);
/** Two copies of a workspace, as a conflict named by the workspace. */
const clashWork = (id: string, lose: Side, win: Side): Conflict => { const w = parseJson<Json>(win.v!); return { ...clash(WORK, id, lose, win), app: "utopia", path: `utopia/workspaces/${isObj(w) && typeof w.name === "string" ? w.name : id}` }; };
const agree = (a: Json, b: Json) => canon(a ?? null) === canon(b ?? null) && (a === undefined) === (b === undefined);
/** Everything `a` says, `b` says too. */
const within = (a: Json, b: Json): boolean => (isObj(a) && isObj(b) ? Object.keys(a).every((k) => within(a[k], b[k])) : Array.isArray(a) && Array.isArray(b) ? a.every((x) => b.some((y) => agree(x, y))) : agree(a, b));
/** Two changed copies of `was`, joined: a field (or a list entry) only one side changed is taken from that side; where both changed the same one, `late`'s stands. */
function join3(was: Json, early: Json, late: Json): Json {
  if (agree(early, late) || agree(was, early)) return late;
  if (agree(was, late)) return early;
  if (isObj(early) && isObj(late)) {
    const w = isObj(was) ? was : {};
    return Object.fromEntries([...new Set([...Object.keys(late), ...Object.keys(early)])].flatMap((k) => { const v = join3(w[k], early[k], late[k]); return v === undefined ? [] : [[k, v]]; }));
  }
  if (Array.isArray(early) && Array.isArray(late)) {
    const has = (l: unknown[], x: unknown) => l.some((y) => agree(x, y)), w = Array.isArray(was) ? was : [];
    return [...late.filter((x) => has(early, x) || !has(w, x)), ...early.filter((x) => !has(late, x) && !has(w, x))];
  }
  return late;
}
/**
 * A workspace is one cell, so two devices that changed different things in it (its name, an app, a person) had only the later copy stand. Where both changed it
 * since they last synced, the joined copy is written as an ordinary later edit: nothing new is stored or sent (ADR 0146).
 * Where both changed the same field, the later one stands and the joined copy with the earlier one's is an open conflict.
 */
function together3(local: Content, theirs: Content, base: Content, waited: (id: string) => Stamped | false | null | undefined): { cells: [number, Cell][]; hits: Conflict[] } {
  const row = (c: Content) => tables(c)[T]?.[0][WORK]?.[0] ?? {}, mine = row(local), was = row(base), cells: [number, Cell][] = [], hits: Conflict[] = [];
  for (const [id, inc] of Object.entries(row(theirs))) {
    const own = mine[id];
    if (own?.[0] == null || inc[0] == null || own[1] === inc[1] || oneHand(own, inc, WORK, id)) continue;
    const held = waited(id), one = twoPhones(own, inc, WORK, id), had = held || was[id], still = own[1] === had?.[1], there = sawIt(theirs, own, local, true), here = sawIt(local, inc, theirs, true);
    // the copy both started from isn't at hand: it was held back for a fast clock, there are two phones with one id, or one side never saw it
    const blind = held === false || (one ? !still : held === undefined && !!had && (still ? (own[1] > inc[1] ? here : there) === false : here === false && sawIt(theirs, had, local, true) === false));
    if (!held && !one && here === undefined && had?.[0] != null && inc[1] < had[1] && within(parseJson(inc[0]), parseJson(had[0]))) continue; // an older join this device has built on: what it lacks was added since, not taken out
    if ((still && !blind) || (held === undefined && !one && (there || here)) || inc[1] === had?.[1] || when(own) <= OLD || when(inc) <= OLD) continue;
    const [early, late] = own[1] > inc[1] ? [inc, own] : [own, inc], from = had?.[0] == null ? undefined : parseJson(had[0]), a = parseJson(early[0]!), b = parseJson(late[0]!);
    if (blind) { if (!within(a, b)) hits.push(clashWork(id, side(early), side(late))); continue; } // what both started from is gone here: joining would bring back what one of them took out
    const out = join3(from, a, b), other = join3(from, b, a);
    if (!agree(out, b)) cells.push([when(late) + 1, [WORK, id, JSON.stringify(out)]]);
    if (!agree(sorted(out), sorted(other))) hits.push(clashWork(id, { ...side(early), v: JSON.stringify(other) }, { ...side(late), v: JSON.stringify(out) }));
  }
  return { cells, hits };
}
/**
 * A device still on an app's older version writes a renamed, moved or split value (a field, or a whole list or object) at its old place, where the newer version
 * never looks (ADR 0135, 0146). In data already at the app file's version, a live old cell is settled with the new one by the cells' own stamps: the later one
 * stands at the new place, the old one goes. Neither device saw the other's, so the version that loses comes back as a clash to record. A new cell that was
 * removed gives way: nothing outranks a value. Every device works out the same cells (`restore`). Left alone: a single value whose new place holds objects or
 * lists (rows of its own), and sealed data.
 */
function renamed(s: MergeableStore): Conflict[] {
  const out: Conflict[] = [];
  for (const [app, file] of Object.entries(s.getRow(T, '["apps"]'))) {
    if (typeof file !== "string" || !/"do":"(rename|move|split)"/.test(file)) continue;
    const { version, list } = fieldMoves(parseJson(file)), own = JSON.stringify(["data", app]), root = ["data", app];
    if (!list.length || s.getCell(T, own, "$version") !== String(version)) continue;
    for (const { from, to, by: cut } of list) { // in order: a field renamed twice ends at its last name
      const held = tables(s.getMergeableContent())[T]?.[0] ?? {}, by = new Map<number, Cell[]>(), name = from.at(-1)!;
      let full: Set<string> | undefined; // every path with a live row at or below it, worked out once and only when an old name is live
      const holds = (path: unknown[]) => (full ??= new Set(Object.entries(held).filter(([, [c]]) => Object.values(c).some((x) => x[0] != null)).flatMap(([x]) => { const q = steps(x); return q.map((_, i) => JSON.stringify(q.slice(0, i + 1))); }))).has(JSON.stringify(path));
      for (const [r, [cells]] of Object.entries(held)) {
        if (!(r === own || r.startsWith(`${own.slice(0, -1)},`))) continue;
        const p = steps(r).slice(2), below = p.length >= from.length; // `below`: the row belongs to the list or object that moved
        if ((!below && (p.length !== from.length - 1 || cells[name]?.[0] == null)) || (below && cut !== undefined) || !p.slice(0, from.length).every((k, i) => from[i] === "*" || k === from[i])) continue;
        const stars = p.filter((_, i) => from[i] === "*"), at = to.map((x) => { let n = 0; return [...root, ...x.map((k) => (k === "*" ? stars[n++] : k))]; });
        for (const [k, was] of Object.entries(cells)) {
          if (was[0] == null || (!below && k !== name)) continue;
          const v = parseJson(was[0]), parts = cut === undefined ? [was[0]] : typeof v !== "string" ? [] : v.split(cut).reduce<string[]>((l, x, i) => (i < at.length ? [...l, x] : [...l.slice(0, -1), l.at(-1) + cut + x]), []).map((x) => JSON.stringify(x));
          if (!parts.length || (!below && at.some((x) => holds(x)) && !/^(\[\]|\{\})$/.test(was[0]))) continue;
          let last = when(was);
          const moves = at.flatMap((x, i): Cell[] => {
            const row = JSON.stringify(below ? [...x, ...p.slice(from.length)] : x.slice(0, -1)), cell = below ? k : String(x.at(-1)), is = held[row]?.[0][cell], live = is?.[0] != null, put = parts[i] ?? '""';
            if ((!below && holds(x)) || (k === ORD && live)) return []; // an emptied old list says nothing about the new one; a list keeps the order it has
            const wins = !live || was[1] > is[1];
            if (wins && is) last = Math.max(last, when(is));
            if (live && put !== is[0]) { const [lose, win] = wins ? [is, was] : [was, is]; if (when(lose) > OLD && where(row, cell)) out.push(clash(row, cell, wins ? side(is) : { ...side(was), v: put }, wins ? { ...side(win), v: put } : side(is))); } // a seeded cell is nobody's edit
            const empty = below ? held[JSON.stringify(x.slice(0, -1))]?.[0][String(x.at(-1))] : undefined; // the new list was empty, which is one cell: it is not any more
            if (empty?.[0] != null) last = Math.max(last, when(empty));
            return [...(wins && put !== is?.[0] ? [[row, cell, put] as Cell] : []), ...(empty?.[0] != null ? [[JSON.stringify(x.slice(0, -1)), String(x.at(-1)), null] as Cell] : [])];
          });
          const done = by.get(last + 1) ?? [];
          done.push([r, k, null], ...moves);
          by.set(last + 1, done);
        }
      }
      for (const [time, cells] of by) restore(s, time, cells);
    }
  }
  return out;
}
/** A record is deleted whole or alive whole: these index the library's rows by every path above them that can be a record. */
type Found = [row: string, cell: string, Stamped];
const steps = (r: string) => parseJson<unknown[]>(r);
const depth = (p: unknown[]) => (p[0] === "data" ? 3 : p[0] === "folders" ? 2 : Infinity);
const appOf = (r: string) => String(steps(r)[1]);
const above = (r: string) => { const p = steps(r), out: [string, boolean][] = []; for (let i = depth(p); i <= p.length; i++) out.push([JSON.stringify(p.slice(0, i)), Array.isArray(p[i - 1])]); return out; }; // [path, is it a list item], outermost first
function records(c: Content) {
  const out = new Map<string, Found[]>();
  for (const [r, [cells]] of Object.entries(tables(c)[T]?.[0] ?? {})) {
    const paths = above(r); // once per row: parsing per cell was most of a merge's time
    for (const [k, cell] of Object.entries(cells)) if (!taken(cell)) for (const [p] of paths) { const list = out.get(p); if (list) list.push([r, k, cell]); else out.set(p, [[r, k, cell]]); }
  }
  return out;
}
/** The record a row belongs to under `is`: the outermost list item above it, else the row itself. */
const rootBy = (is: (path: string, item: boolean) => boolean) => {
  const known = new Map<string, string | undefined>();
  return (r: string) => (known.has(r) || known.set(r, above(r).find(([p, item]) => (item || p === r) && is(p, item))?.[0]), known.get(r));
};
/** Apps whose data is one sealed cell on either side: plain rows there are leftovers, and old fields laid over them would cover newer sealed ones. */
function sealedApps(...all: Content[]) {
  const out = new Set<string>();
  for (const c of all) for (const [app, [v]] of Object.entries(tables(c)[T]?.[0]['["data"]']?.[0] ?? {})) if (v != null && sealed(parseJson(v))) out.add(app);
  return out;
}
/** Cells dropped or doomed by a compaction floor, as conflicts: a record's go together, its seeded fields with them, so choosing either side takes the whole record. */
function unseen(cells: Found[], there: Map<string, Found[]>, at: number): Grouped[] {
  const root = rootBy((p) => !there.has(p)), live = cells.filter(([, , c]) => c[0] != null), edited = new Set(live.filter(([, , c]) => when(c) > OLD).map(([r]) => root(r) ?? r));
  return live.filter(([r, , c]) => when(c) > OLD || edited.has(root(r) ?? "")).map(([r, k, c]) => group(clash(r, k, side(c), { v: null, at, by: "" }), root(r)));
}
/**
 * One side deleted a record and the other, not having seen that, edited it later: a delete is a marker per cell, so only the edited cells would
 * win and leave a shell. `back`: the cells to write again over the markers. `hits`: the clashes, with every field of such a record in place of the edited one's.
 * Incoming content may be a delta, which lacks what didn't change: a record only counts as deleted on what the content itself says.
 */
function keepWhole(local: Content, theirs: Content, base: Content | undefined, found: Conflict[]) {
  const back = new Map<number, Cell[]>();
  const whole: Grouped[] = [], replaced = new Set<string>();
  // only a cell deleted on one side and live on the other can leave a shell or a delete-against-edit clash; old markers both sides hold cost one lookup each
  const here = tables(local)[T]?.[0] ?? {};
  let apart = false;
  each(theirs, (t, r, k, cell) => { const mine = t === T ? here[r]?.[0][k] : undefined; if (mine && (mine[0] == null) !== (cell[0] == null)) apart = true; });
  if (!apart) return { back, hits: found };
  const clashed = new Set(found.map((h) => h.row!));
  const mine = records(local), other = records(theirs), was = base ? records(base) : undefined, shut = sealedApps(local, theirs), id = (r: string, k: string) => `${r}\0${k}`;
  for (const [X, Y] of [[mine, other], [other, mine]] as const) { // X deleted it, Y still has it
    const dead = (p: string, item: boolean) => {
      const x = X.get(p), y = Y.get(p);
      if (!x || !y || x.some(([, , c]) => c[0] != null)) return false;
      if (!item && y.every(([r, k]) => r !== p || k === ORD)) return false; // a list's own row holds only its order: clearing a list deletes its items one by one
      if (item) return x.some(([r, k]) => r === p && k === "id"); // only deleting an item removes its id: one removed field never reads as a delete
      const marked = new Set(x.map(([r, k]) => id(r, k)));
      return y.every(([r, k, c]) => r !== p || c[0] == null || marked.has(id(r, k)));
    };
    const root = rootBy(dead), roots = new Set<string>();
    for (const [p, cells] of Y) if (cells.some(([r]) => r === p)) { const at = root(p); if (at !== undefined) roots.add(at); }
    for (const p of roots) {
      if (shut.has(appOf(p))) continue;
      const x = new Map(X.get(p)!.map(([r, k, c]) => [id(r, k), c])), live = Y.get(p)!.filter(([, , c]) => c[0] != null);
      if (!live.length) continue;
      const wins = live.some(([r, k, c]) => when(c) > OLD && !(x.get(id(r, k))?.[1]! >= c[1]));
      const lost = live.filter(([r, k, c]) => x.has(id(r, k)) && x.get(id(r, k))![0] == null && x.get(id(r, k))![1] > c[1]);
      if (wins) for (const [r, k, c] of lost) { const at = when(x.get(id(r, k))!) + 1, list = back.get(at); if (list) list.push([r, k, c[0]]); else back.set(at, [[r, k, c[0]]]); }
      const rows = new Set(Y.get(p)!.map(([r]) => r));
      // only a clash is listed: a field both sides changed (`clashes`), or one added inside a record the other side deleted
      const added = () => !!was && live.some(([r, k]) => !x.has(id(r, k)) && !was.get(p)?.some(([r2, k2]) => r2 === r && k2 === k));
      if (![...rows].some((r) => clashed.has(r)) && !(wins && lost.length && added())) continue;
      const rep = live.reduce((a, b) => (b[2][1] > a[2][1] ? b : a)), marker = x.get(id(rep[0], rep[1])) ?? [...x.values()].reduce((a, b) => (b[1] > a[1] ? b : a));
      [...x.keys()].forEach((k) => replaced.add(k)); // not the whole row: a delete that waits for this clock isn't among these, and its question stays
      for (const [r, k, c] of live) {
        if (x.get(id(r, k))?.[0] != null || !where(r, k)) continue; // a field added there goes with the rest, or it would stay without them
        const here: Side = { ...side(rep[2]), v: c[0] }, there = side(marker);
        whole.push(group(wins ? clash(r, k, there, here) : clash(r, k, here, there), p));
      }
    }
  }
  return { back, hits: [...found.filter((h) => !replaced.has(id(h.row!, h.cell!))), ...whole] };
}
export { DEVICE_STATE };
/** Their data, with this device's screen state: an open form, its row and the view are what is on screen here, never replaced by another device's or person's. */
export const onMyScreen = <T>(theirs: T, mine: unknown, keys: ReadonlySet<string> = DEVICE_STATE): T => Object.fromEntries([...Object.entries(theirs as object).filter(([k]) => !keys.has(k)), ...Object.entries((mine ?? {}) as object).filter(([k]) => keys.has(k))]) as T;
/** Under `ui`, what a running timer is made of: a fact, not screen state, so the newest always arrives (a press must not start over one begun elsewhere). */
export const RUNNING = new Set(["t0", "end", "br_end", "br_on", "br_phase", "br_round", "nap_end", "nap_mins", "round", "run", "ph", "rd"]);
/** An open form over a row: the fields nobody typed in (still what the row held here) follow the row as it arrives, so Save doesn't put old values back over another device's. Of a row deleted elsewhere (`gone`: its id) it becomes a new entry, so Save doesn't write into nothing. */
function refreshed(draft: Obj, id: unknown, mine: Obj, theirs: Obj): { draft: Obj; gone?: unknown } {
  const list = id ? Object.keys(mine).find((k) => rowIn(mine, k, id)) : undefined, was = list && rowIn(mine, list, id), now = list && (rowIn(theirs, list, id) ?? (listWith(mine, id) && rowIn(theirs, listWith(theirs, id) ?? list, id))); // moved to another list, it is still that entry (Save finds it: `patchOp`)
  if (!was) return { draft };
  if (!now) return { draft: Object.fromEntries(Object.entries(draft).filter(([k]) => k !== "id")), gone: id };
  return { draft: Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, k in now && JSON.stringify(v) === JSON.stringify(was[k]) ? now[k] : v])) };
}
/** One app's data as another device has it, with its screen here: `forms` are its parts that are a form. */
function withScreen(theirs: Obj, mine: Obj, forms: string[]): Obj {
  const r = onMyScreen(theirs, mine, new Set([...FORM, ...forms]));
  if (isObj(theirs.ui) && (isObj(r.ui) || Object.keys(theirs.ui).some((k) => RUNNING.has(k)))) r.ui = onMyScreen(isObj(r.ui) ? r.ui : {}, theirs.ui, RUNNING);
  for (const k of forms) if (isObj(r[k])) {
    const ui = isObj(r.ui) ? r.ui : {}, now = refreshed(r[k], (k === "draft" && ui.editing) || r[k].id, mine, theirs);
    r[k] = now.draft;
    if (now.gone) r.ui = Object.fromEntries(Object.entries(ui).map(([x, v]) => [x, v === now.gone ? "" : v]));
  }
  return r;
}
/** Every app's `onMyScreen` for your own devices and backups: an app with nothing here (a new or restored device) takes theirs, and sealed data is left whole. `forms`: the parts of an app that are a form (device/forms.ts). */
export function keepScreens<T>(theirs: Record<string, T>, mine: Record<string, unknown> | undefined, forms: (id: string) => string[] = () => ["draft"]): Record<string, T> {
  const plain = (v: unknown): v is Obj => isObj(v) && !sealed(v);
  return Object.fromEntries(Object.entries(theirs).map(([id, d]) => { const own = mine?.[id]; return [id, plain(d) && plain(own) ? (withScreen(d, own, forms(id)) as T) : d]; }));
}
type Where = { app: string; path: string };
/** The app and the readable path of a cell of the library: app data, app files and home folders (their names are yours) are conflicts a person resolves; settings and keys are not. */
export function where(row: string, cell: string): Where | undefined {
  const p = JSON.parse(row) as unknown[];
  if (p[0] === "apps") return { app: cell, path: `${cell}/app` };
  if (p[0] === "folders" && p.length > 1) return { app: "utopia", path: `utopia/folders/${(p[1] as unknown[])[0]}/${cell}` };
  if (p[0] !== "data" || cell === ORD) return undefined;
  const top = p.length > 2 ? p[2] : p.length > 1 ? cell : undefined; // an app's computed cache and screen state (view, ui, draft, stats) are nobody's edit: never a conflict to settle
  if (typeof top === "string" ? DEVICE_STATE.has(top) : Array.isArray(top) && DEVICE_STATE.has(String(top[0]))) return undefined;
  const app = String(p.length > 1 ? p[1] : cell);
  return { app, path: [app, ...p.slice(2).map((x) => (Array.isArray(x) ? x[0] : x)), ...(p.length > 1 ? [cell] : [])].join("/") };
}
type Side = { v: string | null; at: number; by: string };
const side = (c: Stamped): Side => ({ v: c[0], at: when(c), by: decodeHlc(c[1])[2] ?? "" });
/** A conflict between a cell kept (`win`) and the version it overwrote (`lose`; a null value is a delete). */
export function clash(row: string, cell: string, lose: Side, win: Side): Conflict {
  const w = where(row, cell) ?? { app: "", path: "" }, val = (c: Side) => (c.v == null ? undefined : (JSON.parse(c.v) as Json));
  return { ...w, row, cell, other: val(lose), gone: lose.v == null, at: lose.at, by: lose.by, keep: val(win), keepGone: win.v == null, keepAt: win.at, keepBy: win.by, ids: `${lose.at}${lose.by}|${win.at}${win.by}` };
}
export const devId = () => me?.client ?? "";
/** What this device holds back at a cell (see `take`): the stamp it had there, the cell from elsewhere and, for a workspace, the cell last synced before. */
const hold = (s: MergeableStore, r: string, k: string) => { const v = s.getCell(H, devId(), r + "\0" + k); return typeof v === "string" ? (JSON.parse(v) as [string, Stamped, (Stamped | false | null)?]) : undefined; };
/** This very device made it: its id, at a time it noted (`Kept`). The id alone says nothing: a phone restored from this one's backup has it too. */
const madeHere = (x: Stamped, r: string, k: string) => { const on = me?.kept?.cells?.get(when(x)); return usedHere(x) && (!me!.kept!.cells || on === "any" || !!on?.has(mark(r, k))); };
const usedHere = (x: Stamped) => by(x) === devId() && !!me?.kept?.made.has(when(x)) && counts(decodeHlc(x[1])[1], me.kept.cells?.get(when(x)));
/** Whether the counter `n` can be one of this device's at a time it used on the cells `on`: from where it began there (`#`, see `gapOf`), two for a cell at most. */
const counts = (n: number, on?: ReadonlySet<string> | "any") => { if (!on || on === "any") return true; const from = [...on].filter((x) => x[0] === "#").map((x) => parseInt(x.slice(1), 36)); return (from.length ? from : [0]).some((x) => n >= x && n <= x + Math.min(2 * on.size + 2, LOT)); };
/** Two edits by one device, so the later was made over the earlier, whatever way each came. */
const oneHand = (a: Stamped, b: Stamped, r: string, k: string) => taken(a) || taken(b) || (!raised(a[1] > b[1] ? a : b) && by(a) === by(b) ? by(a) !== devId() || (madeHere(a, r, k) && madeHere(b, r, k)) : paired(a, b));
/** One of the two is what `sameStamp` made of two texts of this very time: that already asked. */
const paired = (a: Stamped, b: Stamped) => when(a) === when(b) && [a, b].some((x) => by(x)!.startsWith(PAIR));
/** Both under this device's id and not known to be its own: they count as two people's. */
const twoPhones = (a: Stamped, b: Stamped, r: string, k: string) => by(a) === devId() && by(b) === devId() && !oneHand(a, b, r, k);
/** Whether whoever made `c` had seen `cell`, which `local` holds: by its author's newest stamp in there, no if it never met the author. An older Utopia doesn't say: undefined. */
const saw = (c: Content, cell: Stamped, local: Content, join = false): boolean | undefined => {
  const who = by(cell), row = (x: Content) => { const d = tables(x)[D]?.[0][who]?.[0]; return d?.n && d; }, there = row(c), t = there?.t?.[0];
  if (!there && !row(local) && who !== devId() && when(cell) > OLD) { // a join, or cells put back (`restore`): no device's own. It was made right after an edit, so content that lacks every edit that late lacks it too
    // It has the edits of one or more devices in it. Content that knows less of a device than `local` does, and nothing of it as late as the cell, may lack the cell: a conflict too many, never one too few.
    // For a workspace that holds for any device; for another cell, one whose edit is as late as the cell (it was made right after the edit it stands for).
    const most = decodeHlc(cell[1])[0] - 1, t = (x: Content, d: string) => tables(x)[D]?.[0][d]?.[0].t?.[0] || "", at = (x: string) => (x ? decodeHlc(x)[0] : 0);
    return Object.keys(tables(local)[D]?.[0] ?? {}).some((d) => { const mine = t(local, d), its = t(c, d); return join ? mine > its && its < cell[1] : at(mine) >= most && at(its) < most; }) ? false : undefined;
  }
  if (who === devId() && t! > (row(local)?.t?.[0] ?? "") && !usedHere([null, t!, 0] as Stamped)) return undefined; // more of this device's own than it knows of: a phone restored from a backup of this one has the same id
  return there ? (t == null ? undefined : t >= cell[1]) : when(cell) > OLD && (who === devId() || row(local)?.t?.[0] != null) ? false : undefined;
};
/** Whether content with the runs `its` has the edit stamped `at`, whose device is known here to have `ours` too: undefined when it is in no run. A run can start inside an earlier one: the last to start counts. */
const seenInRun = (at: number, its: Run[], ours: Run[]): boolean | undefined => {
  const from = Math.max(...[...its, ...ours].filter((x) => x[0] <= at && at <= x[1]).map((x) => x[0]));
  return Number.isFinite(from) ? its.some((x) => x[0] === from && x[1] >= at) : undefined;
};
/** `saw`, for an edit in a run of its own as well (`lateRuns`). */
const sawIt = (c: Content, cell: Stamped, local: Content, join = false): boolean | undefined => shutBy(cell) && marked(c, cell) ? true : raised(cell) ? false : seenInRun(when(cell), runsOf(c, by(cell)), runsOf(local, by(cell))) ?? saw(c, cell, local, join);
/** What comes in is what this device was looking at when it made its edit (`mine`), so nobody changed it since. A base without times, and that of a share (`byValue`), says it by the value: only while the edit here stands, as the same text could have been put back later, over that edit. */
const wasThere = (was: Stamped | undefined, inc: Stamped, mine: Stamped, byValue: boolean) => !!was && (was[1] === inc[1] || ((byValue || when(was) <= OLD) && mine[1] > inc[1] && sameStamped(was, inc)));
/** Nobody saw the edit `mine` before writing over it. Where an older Utopia doesn't say, that counts for this device's own edit with a value waiting over it (`x`): the question that Utopia asked may be gone. */
const unmet = (seen: boolean | undefined, x: ReturnType<typeof hold>, mine: Stamped) => seen === false || (seen === undefined && x?.[0] === mine[1] && by(mine) === devId());
/** `sawIt`, where the sender of a piece had taken in all of `onto` first (see `take`). */
const knew = (c: Content, x: Stamped, local: Content, [onto, r, k]: [onto: Content | undefined, r: string, k: string]) => (!!onto && cellAt(onto, r, k)?.[1] === x[1]) || sawIt(c, x, local);
/** Cells that both this device (`local`) and the content coming in (`theirs`) changed since `base`, to different values: two edits (or an edit and a delete) neither saw. */
function clashes(local: Content, theirs: Content, base: Content, held: (r: string, k: string) => ReturnType<typeof hold>, byValue: boolean, onto?: Content): Conflict[] {
  const out: Conflict[] = [], cell = cellAt;
  each(theirs, (t, r, k, inc) => {
    if (t !== T || !where(r, k)) return;
    const mine = cell(local, r, k), was = cell(base, r, k), h = !!held(r, k) && held(r, k)![0] !== (mine?.[1] ?? "-"); // h: changed here while the incoming cell was held back
    // a seeded cell (stamped OLD) is nobody's edit: it only fills gaps
    if (mine && when(mine) > OLD && when(inc) > OLD && mine[1] !== inc[1] && !wasThere(was, inc, mine, byValue) && !sameStamped(mine, inc) && !oneHand(mine, inc, r, k)) {
      const two = !twoPhones(mine, inc, r, k), there = two && knew(theirs, mine, local, [onto, r, k]), here = two && sawIt(local, inc, theirs);
      if (!there && !here && (h || was?.[1] !== mine[1] || (two && unmet(mine[1] > inc[1] ? here : there, held(r, k), mine)))) out.push(mine[1] > inc[1] ? clash(r, k, side(inc), side(mine)) : clash(r, k, side(mine), side(inc)));
    }
  });
  return out;
}
/** What an app starts with: device.ts says so, as this file knows nothing of packages. */
let startsWith: (pkg: Obj) => Json = () => ({});
export const onStart = (f: typeof startsWith) => void (startsWith = f);
/** Whether a cell is a text of somebody's: a value of an app that a question can be about, and not what the app, as one of `from` has it, starts with. */
export function typedIn(...from: (Content | undefined)[]): (r: string, k: string, v: string | null) => boolean {
  const starts = new Map<string, Rows[]>(), read = (app: string) => from.flatMap((c) => { const p = c && parseJson(cellAt(c, '["apps"]', app)?.[0] ?? "null"); return isObj(p) && Array.isArray(p.messages) ? [flatten({ data: { [app]: startsWith(p) } })] : []; });
  return (r, k, v) => {
    if (v != null && r === DATA && sealed(parseJson(v))) return true; // all a locked app has, as one piece: nobody can look into it here
    if (v == null || !r.startsWith('["data",') || k === "$version" || !where(r, k)) return false;
    const app = appOf(r), start = starts.get(app) ?? starts.set(app, read(app)).get(app)!;
    return !start.some((x) => x.get(r)?.[k] === v);
  };
}
/**
 * Texts of one place whose makers never met: used apart, then connected (or one backup on two devices). Nobody can say which came first, so both are kept: a question. `clashes` has the two edits made since a last sync.
 * A text a device had before its first sync (OLD) carries that device's id, and content that knows the device has its texts.
 * What is as of a last sync (COMMON) was both's, so an edit of it is no question; a text from before a first sync is. `chosen`: kept aside here (hold.ts, startOver.ts) and taken now, so whatever else stands there is asked about.
 * Only between the person's own devices (`own`): what somebody else typed in a shared app carries a device none of them knows, and is no question here (ADR 0207).
 */
function strangers(local: Content, theirs: Content, base: Content | undefined, onto?: Content, chosen?: boolean): Conflict[] {
  const typed = typedIn(local, theirs, onto), out: Conflict[] = [], edited = (x: Stamped) => when(x) > OLD;
  const met = (x: Stamped, r: string, k: string, c: Content, other: Content, on?: Content) => (edited(x) ? knew(c, x, other, [on, r, k]) !== false : [c, on].some((y) => y && tables(y)[D]?.[0][by(x)!]?.[0].n?.[0] != null));
  const settled = (mine: Stamped, inc: Stamped, r: string, k: string, edits: boolean) => ([mine, inc].some((x) => when(x) < OLD) && ![mine, inc].some((x) => when(x) === OLD)) || (edits && (!!base || oneHand(mine, inc, r, k))) || met(mine, r, k, theirs, local, onto) || met(inc, r, k, local, theirs);
  const own = (x: Stamped) => by(x) === devId() || [local, theirs].some((c) => tables(c)[D]?.[0][by(x)!]?.[0].n?.[0] != null);
  each(theirs, (t, r, k, inc) => {
    const mine = t === T ? cellAt(local, r, k) : undefined, over = onto ? cellAt(onto, r, k) : undefined;
    if (mine?.[0] == null || inc[0] == null || [inc, over].some((x) => x && sameStamped(mine, x))) return;
    const edits = edited(mine) && edited(inc), [lose, win] = mine[1] > inc[1] ? [inc, mine] : [mine, inc];
    if (typed(r, k, lose[0]) && (chosen || (own(mine) && own(inc) && !settled(mine, inc, r, k, edits)))) out.push({ ...clash(r, k, side(lose), side(win)), ...(!edits && { ids: `first:${[lose, win].map((x) => getHash(x[0]!)).join("|")}` }) });
  });
  return out;
}
/** What a round has to ask, of what is here and what comes in. `quiet`: it is this device's own, or of a share. */
const asked = (s: MergeableStore, b: Box | undefined, local: Content, theirs: Content, quiet: boolean, onto?: Content, chosen?: boolean) => [...(b?.base ? clashes(local, theirs, b.base, (r, k) => hold(s, r, k), !!b.given, onto) : apart(local, theirs)), ...(quiet || b?.given ? [] : strangers(local, theirs, b?.base, onto, chosen))];
/** With no last sync to go by the newer version of a locked app would just replace the other, which nobody can look into: both wait until it is opened (sealedmerge.ts). */
function apart(local: Content, theirs: Content): Conflict[] {
  const cells = (c: Content) => tables(c)[T]?.[0]['["data"]']?.[0] ?? {}, here = cells(local);
  return Object.entries(cells(theirs)).flatMap(([app, x]) => {
    const mine = here[app], two = [mine, x].every((v) => v?.[0] != null && sealed(parseJson(v[0])));
    return !two || sameStamped(mine!, x) ? [] : [mine![1] > x[1] ? clash('["data"]', app, side(x), side(mine!)) : clash('["data"]', app, side(mine!), side(x))];
  });
}
const DATA = '["data"]';
/**
 * What a lock takes out of the rows says so: this very counter in its stamp means "in the sealed data", never "deleted". No edit has it: the library counts on from the highest it has seen.
 * So in a locked app's rows every cell without it is a person's news.
 */
const TAKEN = 2 ** 20;
const taken = (x: Stamped) => x[0] == null && decodeHlc(x[1])[1] === TAKEN;
const markedCell = (v: string | null, at: number, count: number, client: string): Stamped => { const stamp = encodeHlc(at, count, "").slice(0, 11) + (client || "-----"); return [v, stamp, getCellHash(v as string, stamp)]; };
type Placed = [r: string, k: string, cell: Stamped];
const LOCKS = '["locks"]';
const lockOf = (c: Content, app: string): Stamped | undefined => tables(c)[T]?.[0][DATA]?.[0][app];
const shutBy = (x?: Stamped) => !!x?.[0]?.startsWith('{"$sealed":');
const shutIn = (rows: Rows, app: string) => !!rows.get(DATA)?.[app]?.startsWith('{"$sealed":');
const appRow = (r: string, app: string) => r.startsWith(`["data",${JSON.stringify(app)}`);
const cellsOf = (c: Content, app: string): Placed[] => Object.entries(tables(c)[T]?.[0] ?? {}).flatMap(([r, [cells]]) => (appRow(r, app) ? Object.entries(cells).map(([k, x]): Placed => [r, k, x]) : []));
/**
 * The library with what is left of each app `old` in `id` too, but for each cell that one has or ever had: what was moved before, and deleted there since, stays away, as does what is older than the deletes still kept (`compact`);
 * another text of a later time, or that came in since `before`, is asked. With `ask` nothing is moved: each that came in since `before` is asked about, once. A field of an entry deleted there is no entry: the question about it stays with `old`. The leftovers stay: a delete of them would be taken for one that hadn't seen them.
 */
export function under(m: MergeableStore, moves: [old: string, id: string, ask?: boolean][], before?: Content): Json {
  const c = m.getMergeableContent(), s = load(c), found: Conflict[] = [], floor = floorOf(c);
  s.transaction(() => moves.forEach(([old, id, ask]) => cellsOf(c, old).filter(([, , x]) => x[0] != null && when(x) > floor).forEach(([r, k, x]) => {
    const to = JSON.stringify(["data", id, ...steps(r).slice(2)]), has = cellAt(c, to, k), news = !!before && cellAt(before, r, k)?.[0] !== x[0];
    if (!has) {
      if (above(to).some(([p]) => cellAt(c, p, "id")?.[0] === null)) return;
      const q = group({ ...clash(to, k, side(x), { v: null, at: when(x), by: "" }), ids: `late:${getHash(x[0]!)}` }, rootBy((_, item) => item)(to));
      if (!ask && !m.hasRow(K, cid(q))) s.setCell(T, to, k, x[0]);
      else if (ask && news && where(to, k)) found.push(q);
    }
    else if (has[0] !== x[0] && (x[1] > has[1] || news) && where(to, k)) found.push(clash(to, k, side(x), side(has)));
  })));
  record(m, found);
  return snapshot(s);
}
/** What was changed in the clear in an app that is locked elsewhere: its cells with their own times, as far as known (a cell that isn't in it says nothing), and what whoever made it had seen. `rest`: the other fields of those entries, unchanged: only so that one deleted under the lock can come back whole. Put together with the sealed data once that is opened (sealedmerge.ts). */
export type Clear = { $clear: 1; rows: [string, Record<string, string>][]; t: Record<string, Record<string, string>>; seen: Record<string, [stamp: string, device: string]>; rest?: [string, Record<string, string>][] };
export const isClear = (v: Json): v is Clear => isObj(v) && v.$clear === 1;
function clearOf(cells: Placed[], from?: Content): Clear {
  const rows: Record<string, Record<string, string>> = {}, t: Clear["t"] = {}, seen: Clear["seen"] = {};
  for (const [d, [x]] of Object.entries(tables(from ?? [])[D]?.[0] ?? {})) if (x.t?.[0]) seen[d] = [x.t[0], d];
  for (const [r, k, x] of [...cells].sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1))) {
    if (x[0] != null) (rows[r] ??= {})[k] = x[0];
    if (when(x) <= OLD) continue;
    (t[r] ??= {})[k] = x[1];
    if (!(seen[by(x)]?.[0] >= x[1])) seen[by(x)] = [x[1], by(x)];
  }
  return { $clear: 1, rows: Object.entries(rows), t, seen };
}
/** The other live cells of the entries `some` are in, with their sub-items, and of the entries around those: not of other entries in the same list, which nobody touched. */
function restOf(c: Content, app: string, some: Placed[]): Clear["rest"] {
  const entries = (r: string) => above(r).flatMap(([p, item]) => (item ? [p] : [])), its = new Set(some.flatMap(([r]) => entries(r))), edited = new Set(some.map(([r]) => entries(r).at(-1))), had = new Set(some.map(([r, k]) => `${r}\0${k}`));
  const rows = clearOf(its.size ? cellsOf(c, app).filter(([r, k, x]) => x[0] != null && k !== ORD && !had.has(`${r}\0${k}`) && (its.has(entries(r).at(-1) ?? "") || entries(r).some((e) => edited.has(e)))) : []).rows;
  return rows.length ? rows : undefined;
}
/** An app's data as the store has it, with its times: for the seal of a lock that is turned on. */
export function known(s: MergeableStore, app: string): { data: Json } & Pick<Clear, "t" | "seen"> {
  const c = s.getMergeableContent(), { t, seen } = clearOf(cellsOf(c, app).filter(([, , x]) => !taken(x)), c);
  return { data: (snapshot(s) as { data?: Obj }).data?.[app], t, seen };
}
/** Sets a locked app's cells aside: one row among the questions, the same for the same cells, which this device's file keeps sealed (clashseal.ts). What waited for this clock goes with them. */
function setAside(s: MergeableStore, app: string, cells: Placed[], from: Content | undefined, now: number) {
  const held = Object.entries(s.getRow(H, devId())).flatMap(([key, v]): Placed[] => { const i = key.indexOf("\0"), r = key.slice(0, i); if (typeof v !== "string" /* let in before: nothing waits there any more */ || !appRow(r, app)) return []; s.delCell(H, devId(), key); return [[r, key.slice(i + 1), parseJson<[string, Stamped]>(v)[1]]]; });
  for (const [some, c] of [[cells, from], [held, undefined]] as const) if (some.length) {
    const rest = restOf(c ?? s.getMergeableContent(), app, some), v = { ...clearOf(some, c), ...(rest && { rest }) }, last = some.reduce((a, b) => (b[2][1] > a[2][1] ? b : a))[2];
    record(s, [{ app, path: app, row: DATA, cell: app, other: v, at: when(last), by: by(last), keep: undefined, keepGone: true, keepAt: when(last), keepBy: "", ids: `clear:${getHash(JSON.stringify([v.rows, v.t]))}` }], now);
  }
}
/** Whether no key here opens what `app` is sealed with, `locks` being those the store has: applock.ts says so. */
let keyless: (app: string, data: Json, locks?: Obj) => boolean = () => false;
export const onKeyless = (f: typeof keyless) => void (keyless = f);
/** `c` as it may leave this device: what was typed here in the clear, in an app whose lock has no key here, stays (ADR 0193), marked (`l`) so that it stays once the key is there too, until it is put together: then the sealed data has it. */
export function outgoing(s: MergeableStore, c: Content = s.getMergeableContent()): Content {
  const mine = (o: Stamped, app: string) => {
    const at = by(o) === devId() ? Object.values(parseJson<Clear>(o[0]!).t).flatMap((x) => Object.values(x)) : undefined; // others' own came here readable: it goes on as before
    return !!at && (!at.length || at.some((x) => decodeHlc(x)[2] === devId())) && keyless(app, parseJson(lockOf(c, app)?.[0] ?? "null"), (snapshot(s) as { locks?: Obj }).locks);
  };
  const stay = Object.entries(tables(c)[K]?.[0] ?? {}).flatMap(([id, [{ a, o, l }]]) => (o?.[0]?.startsWith('{"$clear":1') && (l?.[0] || mine(o, String(a?.[0]))) ? [id] : []));
  for (const id of stay) s.setCell(K, id, "l", 1);
  return stay.length ? without(c, (t, r) => t === K && stay.includes(r)) : c;
}
/** The lock's own word at these cells: the one the other side has (`said`), or this device's. */
const takeOut = (s: MergeableStore, cells: Placed[], lock: Stamped, said?: (r: string, k: string) => Stamped | undefined) => {
  const at = ([r, k, x]: Placed): Placed => { const y = said?.(r, k); return [r, k, y && taken(y) && y[1] > x[1] ? y : markedCell(null, Math.max(when(lock), when(x) + 1), TAKEN, devId())]; };
  if (cells.length) s.applyMergeableChanges(content(cells.map(at)) as never);
};
/** What is set aside and still waits, cell by cell. */
const asideNow = (s: MergeableStore): [cell: string, value: string | null][] => open(s).flatMap(({ other: v }) => {
  if (!isClear(v)) return [];
  const live = new Map(v.rows), at = (r: string, cells: object) => Object.keys(cells).map((k): [string, string | null] => [`${r}\0${k}`, live.get(r)?.[k] ?? null]);
  return [...v.rows.flatMap(([r, cells]) => at(r, cells)), ...Object.entries(v.t).flatMap(([r, cells]) => at(r, cells))];
});
/** The lock is turned off, or the app removed: what the lock took out and isn't in the data any more was deleted under it, and that is said now, and which version it went off over (`markSeen`). Not of a row that still waits to be put together (`Clear`). */
function goneUnder(s: MergeableStore, c: Content, B: Rows, M: Rows): [string, string][] {
  const off = Object.keys(B.get(DATA) ?? {}).filter((app) => shutIn(B, app) && !shutIn(M, app));
  if (!off.length) return [];
  for (const app of off) { const x = lockOf(c, app); if (x && shutBy(x) && x[0] === cellIn(B, DATA, app)) markSeen(s, x, Date.now()); }
  const waits = new Set(asideNow(s).flatMap(([cell, v]) => (v === null ? [] : [cell])));
  return off.flatMap((app) => cellsOf(c, app)).filter(([r, k, x]) => taken(x) && cellIn(M, r, k) === null && !waits.has(`${r}\0${k}`)).map(([r, k]) => [r, k]);
}
/** After an edit: rows beside a sealed app are taken out. What is news in them (`B`: what this device showed before; a lock turned on just now, `M` has it, has that sealed in) is set aside first.
 * A lock another device turned on, which came in while something was typed here, has none of it: all of that is news. */
function sweep(s: MergeableStore, B: Rows, M: Rows, now: number) {
  const c = s.getMergeableContent();
  for (const [app, lock] of Object.entries(tables(c)[T]?.[0][DATA]?.[0] ?? {})) {
    const all = shutBy(lock) ? cellsOf(c, app) : [], open = all.filter(([, , x]) => !taken(x));
    if (!open.length) continue;
    const just = shutIn(M, app) && [...B.keys()].some((r) => appRow(r, app)), marked = open.length < all.length && (shutIn(B, app) || !shutIn(M, app)) /* put back after a removal, whose deletes are nobody's news */, waits = new Map(asideNow(s).reverse() /* the newest counts */); // one round notes an edit in two stores (device.ts crdtCommit): it is set aside once
    setAside(s, app, open.filter(([r, k, x]) => (just ? (x[0] ?? null) !== cellIn(B, r, k) && !madeHere(x, r, k) : (x[0] != null || marked) && waits.get(`${r}\0${k}`) !== (x[0] ?? null))), just ? undefined : c, now);
    takeOut(s, open, lock);
  }
}
/** A lock-off that hadn't seen the newest sealed version leaves the lock on: that version is written just above it, the same cell on every device, and the clear side waits to be put together with it. Not where the app was removed. */
function stillOn(s: MergeableStore, here: Content, c: Content, app: string, chosen?: boolean): Stamped | undefined {
  const a = lockOf(here, app), b = lockOf(c, app);
  if (!a || !b) return undefined;
  const [off, on, its, from] = a[1] > b[1] ? [a, b, here, c] : [b, a, c, here], file = tables(its)[T]?.[0]['["apps"]']?.[0][app];
  if (off[0] != null || !shutBy(on) || (file && file[0] == null) || by(off) === by(on) || (chosen ? marked(its, on) : sawIt(its, on, from) === true)) return undefined;
  const cell = markedCell(on[0], when(off), TAKEN + 1, by(on));
  s.applyMergeableChanges(content([[DATA, app, cell]]) as never);
  markSeen(s, on, when(off));
  return cell;
}
/** An app that is sealed once all is in keeps the key it is sealed with: where a lock-off that lost took that key's entry or the lock's record, they are written just above it, the same cells on every device. From a side that still has them. With no record on either side it names no key: the entry's may be one a removed device has, and applock.ts (`named`) moves it on. */
function keyStays(s: MergeableStore, sides: Content[]) {
  const now = s.getMergeableContent() as Content, put: Placed[] = [], on = (k: string) => sides.map((c) => cellAt(c, LOCKS, k)).find((y) => y?.[0] != null);
  for (const [app, x] of Object.entries(tables(now)[T]?.[0][DATA]?.[0] ?? {})) {
    const ring = shutBy(x) ? `${app}#${(parseJson(x[0]!) as { $k?: string }).$k}` : "", key = on(ring);
    for (const [k, y] of key ? [[ring, key], [app, on(app) ?? ["{}", key[1]]]] as const : []) { const off = cellAt(now, LOCKS, k); if (off && off[0] == null) put.push([LOCKS, k, markedCell(y[0], when(off), TAKEN + 1, by(key!)!)]); }
  }
  if (put.length) s.applyMergeableChanges(content(put) as never);
}
/** A sealed version that was written above a lock-off (`stillOn`): its stamp says nothing of when it was made, so another one below it is no older for that. */
const raised = (x: Stamped) => shutBy(x) && decodeHlc(x[1])[1] === TAKEN + 1;
/** Goes along with a raised version, and anew with each lock-off, in the devices table: whoever has it had that version, though its writer never comes back to say when it was made. By the text, as the same one can be raised again. It holds the time, and goes with a compaction (`worn`). */
const markOf = (x: Stamped) => `u${getHash(x[0]!)}`;
const markSeen = (s: MergeableStore, x: Stamped, at: number) => s.setCell(D, by(x)!, markOf(x), String(at));
const marked = (c: Content, x: Stamped) => Object.values(tables(c)[D]?.[0] ?? {}).some(([r]) => r[markOf(x)]?.[0]);
type Ahead = (r: string, k: string, cell: Stamped) => boolean;
/** The word on an app's lock, of what is here and what comes in. One that waits for this clock (`tooNew`) is no lock here until it is let in. */
function lockNow(s: MergeableStore, here: Content, c: Content, app: string, own: boolean, tooNew: Ahead, chosen?: boolean): Stamped | undefined {
  const mine = lockOf(here, app), theirs = lockOf(c, app);
  if (!theirs || (!own && tooNew(DATA, app, theirs))) return mine;
  return (own ? undefined : stillOn(s, here, c, app, chosen)) ?? (mine && mine[1] >= theirs[1] ? mine : theirs);
}
/** Where a lock meets the app in the clear, here or in what comes in: what the other side hasn't seen is set aside before anything is let in, and those rows go. (`own`: this device's round come home, which did that already. `chosen`: it waited here and was taken, maybe under another sync code, so what the devices say they have seen counts for nothing: only the mark a lock-off left on the version it had.) */
function aside(s: MergeableStore, c: Content, now: number, own: boolean, tooNew: Ahead, chosen?: boolean): Content {
  const here = s.getMergeableContent() as Content, out = new Set<string>(), apps = new Set([here, c].flatMap((x) => Object.keys(tables(x)[T]?.[0][DATA]?.[0] ?? {})));
  for (const app of apps) {
    const lock = lockNow(s, here, c, app, own, tooNew, chosen);
    if (!lock || !shutBy(lock)) continue;
    out.add(app);
    const its = [cellsOf(here, app), cellsOf(c, app)], marked = its.flat().some(([, , x]) => taken(x));
    for (const [i, x, other] of [[0, here, c], [1, c, here]] as const) {
      const open = its[i].filter(([, , cell]) => !taken(cell)), there = lockOf(x, app);
      // deletes count where the app is in the clear; in a part of a store that doesn't say, where this lock marks its own
      // where the app was removed they are the removal's, not the person's: brought back, it has its entries
      const file = tables(x)[T]?.[0]['["apps"]']?.[0][app], deletes = (!file || file[0] != null) && (there || !i ? !shutBy(there) : marked);
      const at = (r: string, k: string) => tables(other)[T]?.[0][r]?.[0][k];
      if (!own) setAside(s, app, open.filter(([r, k, cell]) => (cell[0] != null || deletes) && (chosen && i ? when(cell) > OLD || !at(r, k) : !(i && madeHere(cell, r, k)) /* its own come back */ && (when(cell) <= OLD ? !at(r, k) : sawIt(other, cell, x) !== true))), x, now);
      takeOut(s, open, lock, at);
    }
  }
  return out.size ? without(c, (t, r, _k, cell) => t === T && !taken(cell) && r !== DATA && out.has(String(steps(r)[1]))) : c;
}
/** `c` without the cells that only just came in. */
const before = (c: Content, came: Set<string>) => (came.size ? without(c, (t, r, k) => t === T && came.has(`${r}\0${k}`)) : c);
/** What a lock took out means nothing without the lock: a row that is there, though older, is written just above it, the same cell on every device. Gives the cells it took from `c`: they say nothing of what was here. */
function lift(s: MergeableStore, c: Content, tooNew: Ahead, mirror: boolean, own: boolean): Set<string> {
  const came = new Set<string>();
  if (mirror) return came;
  const here = s.getMergeableContent() as Content, put: Placed[] = [], shut = (r: string) => [here, c].map((x) => lockOf(x, String(steps(r)[1]))).filter((x) => !!x).sort((a, b) => (a[1] < b[1] ? 1 : -1))[0];
  for (const [x, other] of [[here, c], [c, here]] as const) each(x, (t, r, k, cell) => {
    const y = t === T && taken(cell) && (own || x === here || !tooNew(r, k, cell)) ? tables(other)[T]?.[0][r]?.[0][k] : undefined;
    if (y?.[0] != null && y[1] < cell[1] && !shutBy(shut(r)) && put.push([r, k, markedCell(y[0], when(cell), TAKEN + 1, by(y))]) && other === c) came.add(`${r}\0${k}`);
  });
  if (put.length) s.applyMergeableChanges(content(put) as never);
  return came;
}
/** Clear versions whose lock is off by now (not one that only waits for this clock) go through `take`, like content from another device. They waited, so nobody made anything over them, whatever the devices say they have seen (`D`): where one meets another value it is asked. Those of a removed app wait on, for when it is put back. */
function backIn(s: MergeableStore, now: number, mirror: boolean, own: boolean) {
  if (mirror || own) return;
  const cell = (row: string, app: string) => tables(s.getMergeableContent())[T]?.[0][row]?.[0][app], gone = (app: string) => { const x = cell('["apps"]', app); return !!x && x[0] == null; };
  for (const w of open(s).filter((x) => isClear(x.other) && !shutBy(cell(DATA, x.app)) && !shutBy(hold(s, DATA, x.app)?.[1]) && !gone(x.app))) {
    const c = contentOf(w.other as Clear), here = without(s.getMergeableContent(), (t) => t === D), { hits } = keepWhole(here, c, undefined, clashes(here, c, content([]), () => undefined, false));
    joinedShut(s, [w.id!], now);
    take(s, { crdt: c }, now);
    record(s, hits, now);
  }
}
/** A clear version as the content of the device that made it, with its true times. */
function contentOf(v: Clear): Content {
  const old = encodeHlc(OLD, 0, "0000000"), cell = (x: string | null, stamp = old): Stamped => [x, stamp, getCellHash(x as string, stamp)], live = new Map(v.rows);
  const out = content([...(v.rest ?? []).flatMap(([r, cells]) => Object.entries(cells).map(([k, x]): Placed => [r, k, cell(x)])), ...v.rows.flatMap(([r, cells]) => Object.entries(cells).map(([k, x]): Placed => [r, k, cell(x, v.t[r]?.[k])])), ...Object.entries(v.t).flatMap(([r, cells]) => Object.entries(cells).filter(([k]) => live.get(r)?.[k] === undefined).map(([k, stamp]): Placed => [r, k, cell(null, stamp)]))]);
  tables(out)[D] = [Object.fromEntries(Object.entries(v.seen).map(([d, [stamp]]) => [d, [{ n: cell(d), t: cell(stamp) }, "", 0]])), "", 0];
  return rehash(out);
}
/** The versions of a locked app that wait to be put together: one row per meeting, oldest first. */
export const waiting = (s: MergeableStore, app: string) => open(s).filter((c) => c.app === app && whole(c)).reverse();
/** A question about a locked app's data as one piece, which no person is ever asked: another version of it, or what was changed in the clear where the lock wasn't known (`Clear`). */
export const whole = (c: Conflict) => c.row === DATA && (isClear(c.other) || (sealed(c.keep) && (!!c.gone || sealed(c.other))));
/** The rows of an app's questions, as they are kept, and back again as they are after a choice (sealedmerge.ts `choose`). */
export const asks = (s: MergeableStore, app: string) => Object.fromEntries(Object.entries(s.getTable(K)).filter(([, r]) => r.a === app && r.row !== '["data"]')) as Record<string, Record<string, string | number>>;
export const putAsks = (s: MergeableStore, rows: ReturnType<typeof asks>) => s.transaction(() => Object.entries(rows).forEach(([id, r]) => canon(s.getRow(K, id)) !== canon(r) && s.setPartialRow(K, id, r)));
/** They were put together: the rows are settled, and let go of the two copies the merged version now holds. `had`: the app has what was in them, so each gets its mark (`markOf`): one that comes in again, as a relay's log is read anew, is no news to a lock-off made since. */
export const joinedShut = (s: MergeableStore, ids: string[], now = Date.now(), had = false) => s.transaction(() => ids.forEach((id) => {
  if (had) for (const x of open(s).filter((c) => c.id === id).flatMap((c) => [c.keep, c.other])) if (sealed(x)) s.setCell(D, devId(), `u${getHash(JSON.stringify(x))}`, String(now));
  s.setPartialRow(K, id, { o: "", w: "", rs: JSON.stringify({ pick: "merge", at: now, by: devId(), prev: "" }) });
}));
/** What goes to other devices: the store's content, compacted first. */
export const wire = (s: MergeableStore, now = Date.now(), content: (s: MergeableStore) => Content = withHeld) => (me && s.setPartialRow(D, me.client, { n: myName(s), t: seenOf(s, me.client), s: String(Math.floor(now / MONTH)), v: String(VERSION) }), tellMakers(s), compact(s, now), { v: VERSION, crdt: content(s) });
/** What stays on this device: its own value at a cell where a later one from elsewhere is held back (`wire` sends that one on in its place). */
export const own = (s: MergeableStore) => wire(s, Date.now(), (x) => clone(x.getMergeableContent()));
/** A time later than anything this device stamped before, which other devices may have: its newest stamp (`t`) says what they have seen. Unless that is far ahead: this clock has been put right since. */
const pastMine = (s: MergeableStore, c?: Content) => { const t = me ? lastOf(s, me.client, "~", c) : ""; return t ? decodeHlc(t)[0] + 1 : 0; };
/** The newest stamp of this device's own the library's cells have had. One from while its clock was far ahead counts no more once that is put right. */
const lastOf = (s: MergeableStore, client: string, cut = "~", c: Content = s.getMergeableContent()) => {
  const top = Date.now() + SKEW, ok = (x: string) => { const at = x ? decodeHlc(x)[0] : 0; return at > OLD && at <= top; }; // a seeded cell is nobody's edit
  let t = String(s.getCell(D, client, "t") ?? "");
  if (!ok(t)) t = "";
  each(c, (tb, _r, _k, cell) => { if (tb === T && cell[1] > t && cell[1] < cut && cell[1].endsWith(client) && ok(cell[1])) t = cell[1]; });
  return t;
};
const runsOf = (c: Content, client: string): Run[] => Object.entries(tables(c)[D]?.[0][client]?.[0] ?? {}).flatMap(([k, [v]]) => (/^l\d/.test(k) && v ? [[Number(k.slice(1)), Number(v)]] : []));
type Run = readonly [from: number, to: number];
/**
 * The time of an edit made at `at` over something of time `from` - 1. With the clock behind that would be `from` itself, and a phone put back from an image, which has forgotten its edits since,
 * would give its next one the very time a forgotten one has: who has seen that one would seem to have seen this one. So what the edit says (`gap`) moves it on, by up to a second, and begins the counter (`seq`).
 */
const movedOn = (at: number, from: number, gap: Gap) => (at >= from - GAP ? Math.max(at, from) : from + gap.ms());
const GAP = 1000;
type Gap = ReturnType<typeof gapOf>;
const gapOf = (what: unknown) => { let n: number | undefined; return { ms: () => (n ??= getHash(JSON.stringify(what))) % GAP, seq: () => (n === undefined ? 0 : 1 + (Math.floor(n / GAP) % SEQ)) }; };
/** The times this device stamped edits with. `own`: those in the store and the newest it told others; `made`: all it noted, also of edits replaced since and of stores started from what was last shared. */
type Times = { own: ReadonlySet<number>; made: ReadonlySet<number> };
const latest = ({ own, made }: Times) => { let top = 0; for (const all of [own, made]) for (const x of all) top = Math.max(top, x); return top; };
/** A time before this device's latest is one it hasn't used yet: two edits of one time, one sent and one not, couldn't be told apart. */
export const unused = (at: number, times: Times, top = latest(times)) => { while (at > OLD && at < top && (times.own.has(at) || times.made.has(at))) at++; return at; };
/**
 * The run each new edit time (`ats`) belongs to that comes before one this device stamped earlier: its clock was set back, or was ahead and is right again. Others may have the later stamp
 * and not this edit, so `t` can't say whether they saw it. Lifting it over the later stamp instead would let one wrong year win over everyone from then on. No other edit of its own lies
 * inside a run when it is made.
 */
export function lateRuns(ats: number[], times: Times, runs: Run[]): Map<number, number> {
  const out = new Map<number, number>(), top = latest(times), used = [...times.own, ...times.made];
  let [from, to] = runs.reduce((a, b) => (b[1] > a[1] ? b : a), [0, 0]);
  for (const at of ats.filter((x) => x > OLD && x < top).sort((a, b) => a - b)) {
    if (!to || at < to || used.some((x) => x > to && x <= at)) from = at;
    out.set(at, from);
    to = at;
  }
  return out;
}
/** This device's times and runs, for the edits about to go into `s`, which holds `c`. */
function mineIn(s: MergeableStore, c: Content): { times: Times; top: number; runs: Run[] } {
  const own = new Set<number>(), client = devId(), t = client && String(s.getCell(D, client, "t") ?? "");
  if (t) own.add(when([null, t, 0]));
  if (client) each(c, (tb, _r, _k, cell) => void (tb === T && cell[1].endsWith(client) && when(cell) > OLD && own.add(when(cell))));
  const times = { own, made: new Set(me?.kept?.made) }; // as they are now: `stamp` adds to them
  return { times, top: latest(times), runs: client ? runsOf(c, client) : [] };
}
/** What this device's row says others who hold this content have seen of it: its newest stamp, but none from its first edit on that goes out as the later, held one instead (`withHeld`). */
const seenOf = (s: MergeableStore, client: string, c: Content = s.getMergeableContent()) => {
  const all = tables(c)[T]?.[0] ?? {}, was = String(s.getCell(D, client, "t") ?? ""), runs = runsOf(c, client);
  const untold = (y: string) => y > was || runs.some(([from, to]) => from <= decodeHlc(y)[0] && decodeHlc(y)[0] <= to); // (in a run it is earlier than what was told)
  let cut = "~";
  for (const [key, [json]] of Object.entries(tables(c)[H]?.[0][client]?.[0] ?? {})) {
    const i = key.indexOf("\0"), x = i > 0 ? all[key.slice(0, i)]?.[0][key.slice(i + 1)]?.[1] : undefined;
    if (json == null || !x?.endsWith(client)) continue;
    const [first, wait] = JSON.parse(json as string) as [string, Stamped];
    if (wait[1] > x) cut = [cut, ...[first, x].filter((y) => y.endsWith(client) && untold(y))].sort()[0]!; // `first`: an edit here it was held back over, replaced by a later one since
  }
  return lastOf(s, client, cut, c);
};
/**
 * Writes down this device's newest edit, unless what comes in, `c`, says the same: written again it would be a change to send, each round. Nor where it says a later one: a store begun for one
 * round doesn't know of edits here that others have replaced since, and whoever still shows one would be told that nobody had seen it, and be asked. (One from a clock that was ahead goes, `lastOf`.)
 */
const sayMine = (s: MergeableStore, c: Content, mid: Content, quiet: boolean) => {
  if (!me || quiet) return;
  const t = seenOf(s, me.client, mid);
  const said = s.getCell(D, me.client, "t") ?? tables(c)[D]?.[0][me.client]?.[0].t?.[0];
  if (t !== said && !(typeof said === "string" && t < said && when([null, said, 0]) <= Date.now() + SKEW)) s.setCell(D, me.client, "t", t);
};
/** Says that this device had seen its own edits in `was`, though others have replaced them in `s` since: or whoever still shows one, away all that time, would be told that nobody had. */
export function toldOwn(s: MergeableStore, was: Content) {
  if (!me) return;
  const t = lastOf(s, me.client, "~", was);
  if (t && t > String(s.getCell(D, me.client, "t") ?? "")) s.setCell(D, me.client, "t", t);
}
/** Takes the word back that who holds `c` has this device's edit `cell`, which goes out as the later, held one instead: its run ends before it (see `seenOf` for `t`). */
function unsaid(c: Content, cell?: Stamped) {
  const own = (x: Stamped) => !!x[1]?.endsWith(devId()); // (a field named "constructor" that isn't there reads as a function)
  if (!me || !cell || !own(cell)) return;
  const row = tables(c)[D]?.[0][devId()]?.[0], x = when(cell), run = row && runsOf(c, devId()).find(([from, to]) => from <= x && x <= to);
  if (!run) return;
  let to = 0;
  each(c, (t, _r, _k, y) => { const at = t === T && own(y) ? when(y) : 0; if (at >= run[0] && at < x) to = Math.max(to, at); });
  delete row[`l${run[0]}`];
  if (to) row[`l${run[0]}`] = tables(runAt(run[0], to).getMergeableContent())[D][0][devId()][0][`l${run[0]}`]; // as it was written when that edit was made
}
/** Without what devices noted of themselves at a time this clock hasn't reached: `take` leaves that out, with no note of it here (`H` has only the app's own cells). */
export const letIn = (c: Content, now = Date.now()) => without(c, (t, _r, _k, cell) => (t === D || t === H) && when(cell) > now + SKEW);
/** The content with the cells this device holds back put in again where it has nothing newer: what it sends on must not drop them from the relay, or the device they came from would think they got through. */
export function withHeld(s: MergeableStore) {
  const c = clone(s.getMergeableContent()) as Content, row = Object.entries(tables(c)[H]?.[0][devId()]?.[0] ?? {});
  for (const [key, [json]] of row) {
    const cut = key.indexOf("\0"), r = key.slice(0, cut), k = key.slice(cut + 1), held = json == null ? undefined : (JSON.parse(json as string) as [string, Stamped]) /* a cell's own name can hold \0: a list's order does */, cell = held?.[1], t = r ? T : F, rw = r || "f", at = (tables(c)[t] ??= [{}, "", 0])[0][rw]?.[0][k];
    if (!cell || (at && at[1] >= cell[1])) continue;
    (tables(c)[t][0][rw] ??= [{}, "", 0])[0][k] = cell;
    unsaid(c, at);
    unsaid(c, [null, held![0], 0]);
  }
  return outgoing(s, rehash(c));
}
/** The time by which a marker's age is told: this device's, but no later than the latest any other device has told; one that syncs alone has nobody to bring anything back. */
export const agedAt = (now: number, others: number[]) => (others.length ? Math.min(now, Math.max(...others)) : now);
/**
 * Compaction: deleted-cell markers older than HORIZON go (the newest stamp dropped becomes the floor), so what sync carries stops growing with every
 * delete. A marker can't be had back, so this clock alone doesn't decide how old one is: each device says once a month what time it has (`s` in its row), and another device's word is needed (`agedAt`). Safe because a device that missed the delete removes the stale cells when it sees the floor (see `take`); its edits since its last sync stay.
 */
export function compact(s: MergeableStore, now = Date.now(), horizon = HORIZON) {
  const c = s.getMergeableContent(), others = Object.entries(tables(c)[D]?.[0] ?? {}).flatMap(([id, [r]]) => (id === devId() ? [] : [Number(r.s?.[0] ?? 0) * MONTH])), cut = agedAt(now, others) - horizon, dead = (t: string, cell: Stamped) => t === T && cell[0] == null && when(cell) < cut;
  let top = 0;
  each(c, (t, _r, _k, cell) => dead(t, cell) && (top = Math.max(top, when(cell))));
  if (top) {
    const f = Math.max(top, floorOf(c));
    swap(s, without(c, (t, _r, k, cell) => dead(t, cell) || (t === F && Number(k) < f)));
    s.setCell(F, "f", String(f), "1");
  }
  worn(s, cut, now);
  tidy(s, now);
}
/** Marks (`markOf`) from before `cut` go. That of a version still in use is given the time anew each month: once another takes its place, devices that still hold it need the mark a while longer. */
function worn(s: MergeableStore, cut: number, now: number) {
  const c = s.getMergeableContent(), used = new Set(Object.values(tables(c)[T]?.[0][DATA]?.[0] ?? {}).flatMap((x) => (raised(x) ? [markOf(x)] : []))), old = new Set<string>();
  each(c, (t, r, k, cell) => {
    if (t !== D || !/^u\d/.test(k)) return;
    if (!used.has(k)) Number(cell[0]) < cut && old.add(k);
    else if (Number(cell[0]) < now - MONTH) s.setCell(D, r, k, String(now));
  });
  if (old.size) swap(s, without(s.getMergeableContent(), (t, _r, k) => t === D && old.has(k)));
}
/** A question 2.8.7 wrote by its path alone, noted again with its line and both versions (the share moved to the new format): one question, with the answer it has. */
function oneOf(s: MergeableStore) {
  const all = Object.entries(s.getTable(K)), old = all.filter(([, r]) => r.row === undefined), about = (r: (typeof all)[number][1]) => `${r.a}\0${r.p}\0${r.t}\0${r.o}`;
  const whole = new Map(old.length ? all.flatMap(([id, r]) => (r.row === undefined ? [] : [[about(r), id] as const])) : []);
  for (const [id, r] of old) { const to = whole.get(about(r)); if (!to) continue; if (r.rs && !s.getCell(K, to, "rs")) s.setCell(K, to, "rs", r.rs); s.delRow(K, id); }
}
/** Settled conflicts kept within their window and size (an open one never goes), the same rows on every device that holds the same ones. */
function tidy(s: MergeableStore, now: number) {
  oneOf(s);
  answeredToo(s);
  const rows = Object.entries(s.getTable(K)).filter(([, r]) => r.rs).map(([id, r]) => [id, Number((parse(r.rs) as Resolution | undefined)?.at ?? r.t)] as const).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const gone = new Set(rows.filter(([, t], i) => t < now - (i < CONFLICT_MAX ? CONFLICT_DAYS : CONFLICT_FRESH) * 864e5).map(([id]) => id));
  if (gone.size) swap(s, without(s.getMergeableContent(), (t, r) => t === K && gone.has(r)));
}
/**
 * Two versions of one cell: `other` lost the cell to `keep` (the newer stamp) when the devices merged; either may be a delete (`gone`). `row` and `cell` say
 * where in the library it lives (so resolving can put a version back). A locked app's versions are both sealed, as everything else is: the screen opens them after unlock.
 * Rows an older build wrote have no `keep`, `row` or `cell`: they can only be dismissed.
 */
export type Conflict = {
  app: string; path: string; other: Json; at: number;
  id?: string; row?: string; cell?: string; gone?: boolean; by?: string; keep?: Json; keepGone?: boolean; keepAt?: number; keepBy?: string; ids?: string;
  done?: Resolution;
  /** One of a deleted entry's questions: one answer settles them all. "part": not all of the entry is held, so it can't be brought back. */
  entry?: "whole" | "part";
};
/** How a conflict was settled: `pick` which version stands (or a `merge` of both), when, by which device, and the cell's value before (so Undo can put it back; "" was deleted). */
export type Resolution = { pick: "keep" | "other" | "merge"; at: number; by: string; prev?: string; /** a hash of the text the answer put there */ h?: number };
/** `g`: the record a whole-record clash belongs to, so its fields settle together. Kept off the object's visible fields: it is no part of the contract, but rides with it from a shared app's round to this library. */
type Grouped = Conflict & { g?: string };
/**
 * A conflict found outside the store (a watch's), placed at its cell so a pick is written there. A record deleted on one side and edited on the other
 * is one clash for each of its fields, settled together, as when two devices of the library meet (`keepWhole`).
 */
export function noted(c: Conflict, at: unknown[]): Conflict[] {
  const placed = (x: Conflict, row: string, cell: string): Conflict => ({ ...x, row, cell, by: "~watch", keepBy: "~here", keepAt: c.at, ids: `watch:${c.at}:${getHash(text(x.other, x.gone))}:${getHash(text(x.keep, x.keepGone))}` });
  const left = c.gone ? c.keep : c.other;
  if (!c.gone === !c.keepGone || !isObj(left)) return [typeof at.at(-1) === "string" ? placed(c, JSON.stringify(at.slice(0, -1)), String(at.at(-1))) : c];
  return [...flatten(left, at)].flatMap(([r, cells]) => Object.entries(cells).flatMap(([k, v]) => {
    const w = where(r, k), val = parseJson<Json>(v);
    return w ? [group(placed({ ...c, ...w, other: c.gone ? undefined : val, keep: c.keepGone ? undefined : val }, r, k), JSON.stringify(at))] : [];
  }));
}
const group = (c: Conflict, g: unknown): Grouped => (g ? Object.defineProperty(c as Grouped, "g", { value: String(g) }) : c);
/** One that a list gave (from a shared app's round) keeps the id it has there: the same question isn't asked again under another. */
const cid = (c: Conflict) => { if (c.id && !c.ids && c.row !== undefined) return c.id; const k = c.ids ? `${c.row}\n${c.cell}\n${c.ids}` : `${c.app}\n${c.path}\n${c.at}`; return `${getHash(k)}-${getHash(`\0${k}`)}`; };
const text = (v: Json, gone?: boolean) => (gone ? "" : JSON.stringify(v ?? null));
const parse = (t: unknown) => (t === "" || t === undefined ? undefined : readText<Json>(String(t)));
/** Who made a version, as a row holds it: a device's id, or (in one that a list gave) the name it was listed with. */
const maker = (c: Conflict, by = "") => (by && !c.ids ? `~${by}` : by);
/**
 * Whether a person has chosen between these very texts since the edit that lost was made: two devices that answered one question differently don't make another. Both stay with the answered one.
 * An edit older than what was asked about is none of the two and no answer to them: somebody else's, whose clock is behind or who was offline. It is asked about.
 * So is a text that would take the place of the chosen one without being an answer itself: it is later than the newest answer (typed offline since, or on a clock that is ahead).
 */
function answeredFor(s: MergeableStore): (c: Conflict) => (Resolution & { over: string }) | undefined {
  const done = Object.values(s.getTable(K)).flatMap((r) => { const rs = r.row === undefined ? undefined : (parse(r.rs) as Resolution | undefined); return rs?.pick ? [{ rs: { ...rs, over: String(r.o) }, at: `${r.row}\0${r.cell}`, time: rs.at, sides: [Number(r.t), Number(r.wt)], texts: [r.o, r.w, rs.prev], chose: (x: string) => (rs.pick === "merge" ? rs.h === getHash(x) : x === (rs.pick === "keep" ? r.w : r.o)) }] : []; });
  return (c) => (c.at > 864e5 ? done : []).find((q) => q.at === `${c.row}\0${c.cell}` && q.time >= c.at && (q.sides.includes(c.at) || c.at >= Math.max(...q.sides)) && q.texts.includes(text(c.other, c.gone)) && (q.chose(text(c.keep, c.keepGone)) || (q.texts.includes(text(c.keep, c.keepGone)) && (c.keepAt ?? 0) <= q.time)))?.rs;
}
const turned = { keep: "other", other: "keep", merge: "merge" } as const;
/** A question another device noted by itself, about the two versions somebody chose between already, has that answer too: one is enough, and one Undo takes both back. */
function answeredToo(s: MergeableStore) {
  const all = conflicts(s) as Grouped[], done = all.some((c) => c.done) && all.some((c) => !c.done) ? withTwins(all, all.flatMap((c) => (c.done ? [c.id!] : []))) : undefined, answer = done && answeredFor(s);
  for (const c of all) { const rs = !c.done && done?.has(c.id!) && answer!(c); if (rs) { const { over, ...was } = rs; s.setCell(K, c.id!, "rs", JSON.stringify({ ...was, pick: over === text(c.other, c.gone) ? was.pick : turned[was.pick] })); } }
}
/** Adds to the history in the store (it syncs with everything else); returns the ones it did not hold yet. A row already held is left as it is (it may be resolved). */
export function record(s: MergeableStore, found: Conflict[], now = Date.now()): Conflict[] {
  const settled = found.length ? answeredFor(s) : undefined, fresh = found.filter((c) => !s.hasRow(K, cid(c)) && !settled!(c));
  s.transaction(() => fresh.forEach((c) => s.setRow(K, cid(c), { a: c.app, p: c.path, o: text(c.other, c.gone), t: real(c.at) ?? now, ...(c.row !== undefined ? { row: c.row, cell: c.cell!, w: text(c.keep, c.keepGone), wt: real(c.keepAt) ?? now, lb: maker(c, c.by), wb: maker(c, c.keepBy), ...(c.gone && { og: 1 }), ...(c.keepGone && { wg: 1 }), ...((c as Grouped).g && { g: (c as Grouped).g! }) } : {}) })));
  tidy(s, now);
  return fresh;
}
/** What `mine` has otherwise than `theirs` (`only`: of these cells), as questions in which theirs stands; a record only one side has is asked about as a whole. Named by what they are about, so all of a person's devices ask the same one. */
export function offered(mine: Json, theirs: Json, only: (row: string, cell: string) => boolean = () => true): Conflict[] {
  const M = flatten(mine), N = flatten(theirs), s = load(), root = rootBy((p) => M.has(p) !== N.has(p)), found: Conflict[] = [];
  for (const r of new Set([...M.keys(), ...N.keys()])) for (const k of Object.keys({ ...M.get(r), ...N.get(r) })) {
    const v = M.get(r)?.[k] ?? null, now = N.get(r)?.[k] ?? null;
    if (v !== now && k !== ORD && where(r, k) && only(r, k)) found.push(group(clash(r, k, { v, at: OLD + 1, by: `:${getHash(v ?? "")}` }, { v: now, at: OLD + 1, by: "" }), root(r)));
  }
  record(s, found);
  return open(s);
}
/** Cells both `mine` and `theirs` changed since `base`; of a record gone on one side, all of it when the other side changed it. */
export function bothChanged(base: Json, mine: Json, theirs: Json) {
  const [B, M, N] = [flatten(base), flatten(mine), flatten(theirs)], differs = (X: typeof B, r: string, k: string) => X.get(r)?.[k] !== B.get(r)?.[k], any = (X: typeof B, r: string) => Object.keys({ ...B.get(r), ...X.get(r) }).some((k) => differs(X, r, k));
  return (r: string, k: string) => (M.has(r) && N.has(r) ? differs(M, r, k) && differs(N, r, k) : B.has(r) && (M.has(r) ? any(M, r) : any(N, r)));
}
/** `offered` questions beside those held: one answered before is asked anew (under a further id) when it is about a later edit. Only a yes to the same two texts still counts. */
export function askAnew(found: Conflict[], held: Conflict[]): Conflict[] {
  const had = new Map(held.map((c) => [c.id, c]));
  return found.map((c): Conflict => {
    let id = c.id!;
    for (let was = had.get(id); was?.done && !(was.done.pick === "other" && text(was.keep, was.keepGone) === text(c.keep, c.keepGone)); was = had.get(id)) id += "+";
    return id === c.id ? c : group({ ...c, id }, (c as Grouped).g);
  });
}
/**
 * Where each path of the store is kept, deleted cells too; read only if asked. A locked app's cells are sealed away, so none of them.
 * `g` is the outermost deleted entry around a cell, and `part` says the questions don't hold all of that entry.
 */
function cellsByPath(s: MergeableStore) {
  type Hit = { row: string; cell: string; g?: string };
  const found = new Map<string, Hit>(), part = new Set<string>();
  let read = false;
  const fill = () => {
    const c = s.getMergeableContent() as Content, shut = sealedApps(c), all = Object.entries(tables(c)[T]?.[0] ?? {});
    const live = new Set(all.flatMap(([r, [cells]]) => (Object.entries(cells).some(([k, x]) => k !== ORD && x?.[0] != null) ? above(r).map(([p]) => p) : [])));
    const asked = new Set(Object.values(s.getTable(K)).flatMap((r) => (r.row === undefined ? [String(r.p)] : [])));
    for (const [row, [cells]] of all) {
      const g = above(row).find(([p, item]) => item && !live.has(p))?.[0];
      for (const cell of Object.keys(cells)) {
        const at = cell === ORD ? undefined : where(row, cell);
        if (!at || shut.has(at.app)) continue;
        if (g && !asked.has(at.path)) part.add(g);
        found.set(at.path, { row, cell, g });
      }
    }
    read = true;
  };
  return (path: string) => {
    if (!read) fill();
    const hit = found.get(path);
    return hit && { ...hit, part: !!hit.g && part.has(hit.g) };
  };
}
/** A question listed by its path alone, with only the version that lost: read against what is there now (`keepAt` 0 marks it). A deleted entry's are one question. */
function located(s: MergeableStore, c: Conflict, hit: ReturnType<ReturnType<typeof cellsByPath>>): Conflict {
  if (!hit) return c;
  const { row, cell, g, part } = hit, now = s.getCell(T, row, cell) as string | undefined;
  return group({ ...c, row, cell, keep: now === undefined ? undefined : parse(now), keepBy: "here", keepAt: 0, ...(now === undefined && { keepGone: true }), ...(g && { entry: part ? ("part" as const) : ("whole" as const) }) }, g);
}
/** Such a question whose text is there again asks nothing. */
const moot = (c: Conflict) => !c.done && c.keepAt === 0 && !c.keepGone && agree(sorted(c.keep), sorted(c.other));
/** The history, newest first. Open ones (no `done`) are the ones a person still has to settle. */
export const conflicts = (s: MergeableStore): Conflict[] => {
  const name = (c: unknown) => (String(c).startsWith("~") ? String(c).slice(1) : String(s.getCell(D, String(c), "n") ?? ""));
  const at = cellsByPath(s);
  return Object.entries(s.getTable(K)).map(([id, r]): Conflict => {
    const { ord: _, ...done } = (parse(r.rs) ?? {}) as Resolution & { ord?: unknown };
    const c: Conflict = {
      id, app: String(r.a), path: String(r.p), other: r.og ? undefined : parse(r.o), at: Number(r.t), ...((r.og || (r.row === undefined && r.o === "")) && { gone: true }),
      ...(r.row !== undefined && { row: String(r.row), cell: String(r.cell), keep: r.wg ? undefined : parse(r.w), keepAt: Number(r.wt), by: name(r.lb), keepBy: name(r.wb), ...(r.wg && { keepGone: true }) }),
      ...(done.pick && { done: { ...done, by: name(done.by) } }),
    };
    return r.row === undefined ? located(s, c, at(c.path)) : group(c, r.g);
  }).filter((c) => !moot(c)).sort((a, b) => b.at - a.at || (a.id! < b.id! ? -1 : 1));
};
/** The same from a store's content, without loading its rows: only the questions and the names of the devices are read. */
export const asksIn = (c: Content): Conflict[] => { const s = createMergeableStore(), { [K]: k, [D]: d } = tables(c); s.setTables(Object.fromEntries(Object.entries({ ...(k && { [K]: k }), ...(d && { [D]: d }) }).map(([t, [all]]) => [t, Object.fromEntries(Object.entries(all).map(([r, [row]]) => [r, Object.fromEntries(Object.entries(row).flatMap(([x, [v]]) => (v == null ? [] : [[x, v]])))]))]))); return conflicts(s); };
export const open = (s: MergeableStore) => conflicts(s).filter((c) => !c.done);
/** When an edit was made that is an answer given here (`given`): at the answer, not when it is sent, so a line somebody changed after it stands. */
export function answeredAt(given: Conflict[] = [], mine: Json): (row: unknown[], cell: string) => number | undefined {
  const cells = given.length ? flatten(mine) : undefined, times = new Map<string, number>();
  for (const { row = "", cell = "", done } of given) if (done?.h === getHash(cells!.get(row)?.[cell] ?? "")) times.set(`${row}\0${cell}`, Math.max(done.at, times.get(`${row}\0${cell}`) ?? 0));
  return (row, cell) => times.get(`${JSON.stringify(row)}\0${cell}`);
}
/** Answers given here that left the text as it was: chosen again at that time, so that no edit made before it, and sent later, takes its place. */
export function confirm(s: MergeableStore, given: Conflict[] = [], base: Json, mine: Json) {
  const kept = given.filter((c) => c.done?.pick === "keep" && c.done.h !== undefined && c.row !== undefined);
  if (!kept.length) return;
  const B = flatten(base), M = flatten(mine), at = (X: Rows, c: Conflict) => X.get(c.row!)?.[c.cell!];
  for (const c of kept) if (at(M, c) === at(B, c) && c.done!.h === getHash(at(M, c) ?? "")) stamp(s, ahead(c.done!.at, Math.min(c.done!.at, Date.now())), [[c.row!, c.cell!, at(M, c) ?? null]]);
}
/**
 * An edit made here (`made`) over the very text the others still have goes after it. The round's store had that text without its time, so on a clock that is a little behind the edit would be the older one, and lose to what it took the place of.
 * Not one typed before the answer that chose this text again: `since` says when this device heard of an answer about a cell, by its own clock.
 * And every edit goes after this device's newest one the others know of: one from before that (its clock was set back) would count as seen by all of them, and be lost unasked.
 */
export function overSeen(s: MergeableStore, theirs: unknown, base: Json, made: Unsent[], since: (row: string, cell: string) => number | undefined, typed?: (row: unknown[], cell: string) => number | undefined) {
  if (!made.length || !isObj(theirs) || !("crdt" in theirs)) return;
  const all = theirs.crdt as Content, held = s.getMergeableContent() as Content, own = afterTold(all), over = afterShown(all, flatten(base), since), back: Conflict[] = [];
  for (const [r, k, , at] of made) {
    const mine = cellAt(held, r, k);
    if (mine?.[1] !== at) continue;
    const shown = over(mine, r, k), to = Math.max(own(mine), shown), x = cellAt(all, r, k);
    if (to) stamp(s, to, [[r, k, (mine[0] ?? null) as string | null]]);
    if (shown && x && !sawThen(boxes.get(s), x) && putBack(x, mine, r, k, typed)) back.push(clash(r, k, side(x), side(cellAt(s.getMergeableContent(), r, k)!)));
  }
  record(s, back);
}
/** Each device's newest edit in what a share brought: kept with its base, it tells an old text put back since from the one this device was looking at. */
export const sawIn = (c: Content): Record<string, string> => Object.fromEntries(Object.entries(tables(c)[D]?.[0] ?? {}).flatMap(([id, [r]]) => (r.t?.[0] ? [[id, String(r.t[0])]] : [])));
const sawThen = (b: Box | undefined, x: Stamped) => x[1] <= (b?.saw?.[by(x)] ?? "");
/** The others have the very text the edit `mine` was made over, written after it was typed: it was never seen here, or clocks differ, and the value can't say which. */
const putBack = (x: Stamped, mine: Stamped, r: string, k: string, typed?: (row: unknown[], cell: string) => number | undefined) => x[0] !== mine[0] && where(r, k) && when(x) > (typed?.(parseJson<unknown[]>(r), k) ?? Infinity);
/** The time an edit needs to come after this device's newest one that content `all` tells of; 0: it does already. */
function afterTold(all: Content) {
  const told = String(tables(all)[D]?.[0][devId()]?.[0].t?.[0] ?? ""), at = told ? when([null, told, 0]) : 0;
  return (mine: Stamped) => (at && at <= Date.now() + SKEW && mine[1] <= told ? at + 1 : 0);
}
/** The time an edit needs to come after the text in `all` that it was typed over; 0: it does already, or was typed over another one or before an answer to it. */
function afterShown(all: Content, B: Rows, since: (row: string, cell: string) => number | undefined) {
  const settled = new Set(Object.values(tables(all)[K]?.[0] ?? {}).flatMap(([r]) => (r.rs?.[0] ? [`${r.row?.[0]}\0${r.cell?.[0]}`] : [])));
  const heard = (r: string, k: string) => (settled.has(`${r}\0${k}`) ? since(r, k) ?? Infinity : 0);
  return (mine: Stamped, r: string, k: string) => {
    const x = cellAt(all, r, k), shown = !!x && when(x) <= Date.now() + SKEW && (x[0] ?? null) === (B.get(r)?.[k] ?? null);
    return shown && x[1] > mine[1] && when(mine) > heard(r, k) ? when(x) + 1 : 0;
  };
}
/** Whether an answer given on this device (only those note `h`) came after the one a question holds (`rs`), if it holds one. */
const newer = (rs: unknown, done: Resolution) => { const had = rs ? (parse(rs) as Resolution | undefined) : undefined; return !had?.pick || (done.h !== undefined && done.at > had.at); };
/** Notes the answers given here (`given`) on the questions `theirs`, a shared app's space, still has open: everybody there was asked the same, and one answer settles it for all. Of two, the newer is told: its text is the one that stands. */
export function tellAnswers(s: MergeableStore, theirs: unknown, given: Conflict[] = []) {
  const rows = isObj(theirs) && "crdt" in theirs ? tables(theirs.crdt as Content)[K]?.[0] ?? {} : {};
  for (const { id = "", done } of given) if (done && Object.hasOwn(rows, id) && newer(rows[id]![0].rs?.[0], done)) s.setCell(K, id, "rs", JSON.stringify({ ...done, by: devId() }));
}
/** The time of an answer from a clock that is ahead (a day at most), or now: whoever takes it back and answers anew is later than it, though that lies in the future. */
const ahead = (at: number, now: number) => (at > now && at < now + 864e5 ? at : now);
/** Notes the time of answers from a clock that is ahead as they are taken back (`u`): the next answer here comes after it. */
const noteBack = (s: MergeableStore, back: Conflict[], now: number) => back.forEach((x) => x.done!.at > now && s.setCell(K, x.id!, "u", x.done!.at));
/** The time of an answer given now: after the one taken back here before, if that lies in the future. */
const laterThan = (s: MergeableStore, id: string, now: number) => { const at = ahead(Number(s.getCell(K, id, "u") ?? 0), now); return at > now ? at + 1 : now; };
/** Takes over answers others gave in a shared app (`given`): the question closes, both versions stay with it. One answered here before, or taken back here, stays as it is. What comes in is another person's word: only what an answer can be is kept. */
export function takeAnswers(s: MergeableStore, given: Conflict[], now = Date.now()): boolean {
  const held = new Map(conflicts(s).map((c) => [c.id, c])), fresh = given.filter(({ id = "", done }) => done && ["keep", "other", "merge"].includes(done.pick) && held.has(id) && (s.getCell(K, id, "rs") === undefined || (Number(done.at) > (held.get(id)!.done?.at ?? Infinity) && Number(done.at) <= now)));
  for (const { id = "", done } of fresh) {
    const c = held.get(id)!, both = [text(c.keep, c.keepGone), text(c.other, c.gone)];
    s.setCell(K, id, "rs", JSON.stringify({ pick: done!.pick, at: ahead(Number(done!.at), now), by: `~${String(done!.by).slice(0, 60)}`, prev: both.includes(done!.prev ?? "") ? done!.prev : both[0] }));
  }
  return fresh.length > 0;
}
/** A question as things stand now: the line may have been edited since it was asked, and what "keep" means is what is in use (`cells`), never an older text over it. */
export function asNow(c: Conflict, cells: ReturnType<typeof flatten>): Conflict {
  const v = c.done || c.row === undefined || c.keepGone || c.gone || (c as Grouped).g ? undefined : cells.get(c.row)?.[c.cell!], now = v == null ? undefined : parseJson<Json>(v);
  return v == null || [c.keep, c.other].some((x) => text(x) === text(now)) ? c : { ...c, keep: now };
}
const inUse = (s: MergeableStore, shown?: Json) => flatten(shown ?? snapshot(s));
/** The version a pick stands for: the kept one, the other, or a merged value (undefined: deleted). */
const chosen = (c: Conflict, pick: Resolution["pick"], merged?: Json) => {
  // a deleted entry comes back whole or not at all
  if (pick !== "keep" && c.entry === "part") throw new Error(w("Part of this entry is no longer stored, so it can't be brought back whole. The question stays open.")); // error-ok: already in the person's words (w)
  return pick === "merge" ? { v: merged, gone: false } : pick === "keep" ? { v: c.keep, gone: !!c.keepGone } : { v: c.other, gone: !!c.gone };
};
/** The rows of a value that isn't one cell (an object, a list of records) put at a cell; none for one that is. Kept in the cell itself, the next edit inside it would lose the rest. */
const laid = (row: string, cell: string, v: Json): Cell[] => { const all = [...flatten({ [cell]: v }, steps(row))]; return all.length === 1 && all[0]![0] === row ? [] : all.flatMap(([r, c]) => Object.entries(c).map(([k, x]): Cell => [r, k, x])); };
/** A question's two versions, whichever of them stands. */
export const pairOf = (c: Conflict) => [text(c.other, c.gone), text(c.keep, c.keepGone)].sort().join("\0");
/** The questions among `list` settled with `ids`: those, and each that asks about the very same two versions again (two devices noted it, or an older copy met the newer one). True where they are the other way round. A whole entry's go with them only if all its fields do. */
function withTwins(list: Grouped[], ids: string[]): Map<string, boolean> {
  const out = new Map(ids.map((id) => [id, false])), at = (c: Conflict) => `${c.row}\0${c.cell}\0${pairOf(c)}`, asked = new Map(list.filter((c) => out.has(c.id!)).map((c) => [at(c), c])), sets = new Map<string, Grouped[]>();
  for (const c of list) if (c.row !== undefined && !out.has(c.id!)) { const k = c.g ? `${c.g}\0${!!c.gone}\0${!!c.keepGone}` : c.id!; sets.set(k, [...(sets.get(k) ?? []), c]); }
  for (const set of sets.values()) if (set.every((c) => asked.has(at(c)))) for (const c of set) { const y = asked.get(at(c))!; out.set(c.id!, text(c.other, c.gone) !== text(y.other, y.gone)); }
  return out;
}
/** The rows settled with `id`: the open (or, with `rs`, together settled) fields of its record that clashed the same way round. */
function together(s: MergeableStore, id: string, rs: (x: string) => boolean) {
  const all = s.getTable(K), one = all[id];
  if (one && one.row === undefined) {
    const list = conflicts(s) as Grouped[], g = list.find((x) => x.id === id)?.g;
    return g ? list.filter((x) => x.g === g && rs(String(all[x.id!]!.rs ?? ""))).map((x) => x.id!) : [id];
  }
  if (one?.g === undefined) return [id];
  return Object.keys(all).filter((x) => all[x].g === one.g && !all[x].og === !one.og && !all[x].wg === !one.wg && rs(String(all[x].rs ?? "")));
}
/** Writes `cells` as new edits, each stamped after what the store holds there; returns what it held ("" was deleted). */
function write(s: MergeableStore, cells: Cell[], now: number) {
  const held = s.getMergeableContent(), by = new Map<number, Cell[]>(), mine = pastMine(s), late = mineIn(s, s.getMergeableContent()), gap = gapOf(cells);
  const prev = cells.map(([r, k, v]) => {
    const cur = cellAt(held, r, k), at = unused(movedOn(now, Math.max(mine, cur ? when(cur) + 1 : 0), gap), late.times, late.top), list = by.get(at);
    if (list) list.push([r, k, v]); else by.set(at, [[r, k, v]]);
    return cur?.[0] ?? "";
  });
  const runs = lateRuns([...by.keys()], late.times, late.runs);
  for (const [at, list] of by) stamp(s, at, list, undefined, runs.get(at), gap.seq());
  return prev;
}
/**
 * Settles a conflict: the picked version (or a merge, given as a value) is written into its cell as a new edit stamped after both, and the row notes how.
 * Both versions stay in the row, so `unresolve` can put things back. A row from an older build has no cell: it is only marked.
 * `shown`: what the person had before them, so what was in use then counts as seen; without it, only the question's two texts do.
 * A whole-record clash settles every field of the record the same way; a merge goes into its own cell and the rest of the record stays.
 */
export function resolve(s: MergeableStore, id: string, pick: Resolution["pick"], merged?: Json, now = Date.now(), shown?: Json) {
  const cells0 = inUse(s, shown), asked = conflicts(s), list = asked.map((x) => asNow(x, cells0)), c = list.find((x) => x.id === id) as Grouped | undefined;
  if (!c) throw new Error(w("That conflict is gone"));
  if (c.done) throw new Error(w("That conflict is already settled"));
  now = laterThan(s, id, now);
  const ids = withTwins(list.filter((x) => !x.done), together(s, id, (rs) => !rs)), all = list.filter((x) => ids.has(x.id!)), pickOf = (x: Conflict) => (ids.get(x.id!) ? turned[pick] : pick), cells: Cell[] = [], at: string[] = [], deep: Cell[] = [];
  for (const x of all) {
    if (x.row === undefined) continue;
    const to = chosen(x, pick === "merge" && `${x.row}\0${x.cell}` !== `${c.row}\0${c.cell}` ? (x.keepGone ? "other" : "keep") : pickOf(x), merged);
    const parts = to.gone ? [] : laid(x.row, x.cell!, to.v ?? null);
    cells.push([x.row, x.cell!, to.gone || parts.length ? null : JSON.stringify(to.v ?? null)]);
    deep.push(...parts);
    at.push(x.id!);
  }
  // a removed record takes the order of the lists inside it too, or their empty rows would keep its shell
  const ord = c.g && pick !== "merge" && chosen(c, pick).gone ? Object.entries(rows(s)).filter(([r, v]) => ORD in v && above(r).some(([p]) => p === c.g)).map(([r]) => r) : [];
  const held = tables(s.getMergeableContent())[T]?.[0] ?? {};
  const prev = write(s, [...cells, ...ord.map((r): Cell => [r, ORD, null]), ...deep], now);
  // changed elsewhere since the conflict: the conflict showed only its own two versions, so that third one is not given up unasked
  const third = all.flatMap((x) => { const was = held[x.row!]?.[0][x.cell!], to = cells.find(([r, k]) => r === x.row && k === x.cell); return was?.[0] != null && !madeHere(was, x.row!, x.cell!) && !deep.length && ![x.other, (shown ? x : asked.find((y) => y.id === x.id)!).keep, to?.[2] == null ? undefined : parseJson(to[2])].some((v) => agree(sorted(v), sorted(parseJson(was[0]!)))) ? [clash(x.row!, x.cell!, side(was), { v: to?.[2] ?? null, at: now, by: devId() })] : []; });
  const picked = new Set(all.flatMap((x) => [text(x.other, x.gone), text(x.keep, x.keepGone)]));
  record(s, shapes(s).filter((x) => !picked.has(text(x.other, x.gone))), now); // the pick took the place of something the conflict didn't show
  const order = Object.fromEntries(ord.map((r, i) => [r, prev[cells.length + i]]));
  record(s, third, now);
  const wrote = new Map(at.map((x, i) => [x, { prev: prev[i], h: getHash(cells[i]![2] ?? "") }]));
  for (const x of all) s.setCell(K, x.id!, "rs", JSON.stringify({ pick: pickOf(x), at: now, by: devId(), ...(wrote.get(x.id!) ?? { prev: "" }), ...(x.id === id && ord.length && { ord: order }) }));
  renamed(s); // a version put back under a renamed field's old name shows under the new one; the person just chose, so nothing is left to ask
}
/** Takes a settlement back: each cell settled together gets the value it had before, and the conflict is open again. */
export function unresolve(s: MergeableStore, id: string, now = Date.now()) {
  const list = conflicts(s), c = list.find((x) => x.id === id);
  if (!c?.done) throw new Error(w("That conflict is not settled"));
  const stamped = (rs: unknown) => { const r = parse(rs) as Resolution | undefined; return `${r?.at} ${r?.by}`; }, mine = stamped(s.getCell(K, id, "rs"));
  const ids = [...withTwins(list.filter((x) => stamped(s.getCell(K, x.id!, "rs")) === mine), together(s, id, (rs) => !!rs && stamped(rs) === mine)).keys()], cells: Cell[] = [];
  for (const x of list.filter((x) => ids.includes(x.id!))) {
    if (x.row !== undefined) cells.push([x.row, x.cell!, x.done!.prev ? JSON.stringify(parse(x.done!.prev)) : null], ...(x.done!.prev || x.keepGone ? [] : laid(x.row, x.cell!, x.keep)));
    const ord = (parse(s.getCell(K, x.id!, "rs")) as { ord?: Record<string, string> } | undefined)?.ord;
    for (const [r, v] of Object.entries(ord ?? {})) cells.push([r, ORD, v || null]);
  }
  write(s, cells, now);
  shapes(s);
  noteBack(s, list.filter((x) => ids.includes(x.id!)), now);
  for (const x of ids) s.setCell(K, x, "rs", "");
}
/** Whether two stores hold the same: nothing new to send. */
export const equal = (a: MergeableStore, b: MergeableStore) => JSON.stringify(a.getMergeableContentHashes()) === JSON.stringify(b.getMergeableContentHashes());
/** The first start on this engine: the store is the old base, stamped as old as can be, so every edit since wins over it on every device. `own`: some of it never synced. */
export function seed(base: Json, saw?: Record<string, string>, own = false) {
  const s = load();
  boxes.get(s)!.saw = saw;
  fill(s, base, own ? OLD : COMMON);
  if (flatten(base).size) Object.assign(boxes.get(s)!, { since: OLD, base: s.getMergeableContent() }); // its cells are as of the last sync, so a floor from other devices applies to them like any older cell
  return s;
}
