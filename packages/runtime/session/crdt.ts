import { createMergeableStore, getHash, getHlcFunctions, getRowHash, getTableHash, getTablesHash, type MergeableStore } from "tinybase";
import { parseJson } from "@utopia/util/json";
import { w } from "@utopia/util/say";
import { isObj } from "@utopia/util/obj";
import { clone } from "@utopia/util/json";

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
 *   synced edit of the row's `rs` cell plus the data cell (so it can be undone). Only resolved rows age out (CONFLICT_DAYS, CONFLICT_MAX).
 * - `d` (devices): each device's name under its stable stamp id, so a conflict says which device made which version.
 * Cells stamped more than SKEW ahead of this clock are held back by `take` until the clock reaches them (the sender keeps them), and `onSkew` says so.
 */
type Json = unknown;
type Obj = Record<string, Json>;
type Rows = Map<string, Record<string, string>>;
const idList = (v: Json): v is { id: string | number }[] => Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && (typeof x.id === "string" || typeof x.id === "number"));
const T = "j", K = "k", F = "f", D = "d", H = "h", ORD = "\0o", VAULT = '["vault"]'; // legacy vault rows from an older device are dropped on the way in; secrets stay on the device (commit 8d577fb5d)
const ATOMIC = new Set(["vault", "locks", "apps", "push", "workspaces"]); // entries that are one piece (a signed app, a sealed blob, a wrapped key): never mixed cell by cell
const sealed = (v: Json) => isObj(v) && typeof v.$sealed === "string"; // a locked app's data

/** A snapshot as rows: row name (JSON path; a list item's step is [id]) → cell → JSON text. */
export function flatten(v: Json, path: unknown[] = [], out: Rows = new Map()): Rows {
  const cells: Record<string, string> = {}, whole = path.length === 1 && ATOMIC.has(path[0] as string);
  if (idList(v)) {
    cells[ORD] = JSON.stringify(v.map((x) => x.id));
    for (const x of v) flatten(x, [...path, [x.id]], out);
  } else if (isObj(v)) {
    for (const [k, x] of Object.entries(v)) {
      if (!path.length && k === "vault") continue; // an older device's sealed secrets: ignored, never merged or sent on (the secrets decision (ADR 0108))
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
  const out = build(root), data = root.kids.find(([s]) => s === "data")?.[1];
  // A locked app's sealed cell next to plain rows: a device that hadn't seen the lock edited it. The rows can't replace the sealed data
  // (that dropped everything else and the lock with it): they ride along as `$edits`, laid over it when it is opened (applock.ts).
  for (const [id] of data?.kids ?? []) {
    const cell = data!.cells[id as string], v = cell === undefined ? undefined : parseJson(cell), o = out as { data: Obj; locks?: Obj };
    if (sealed(v) && o.locks?.[id as string]) o.data[id as string] = { ...(v as Obj), $edits: overlay((v as Obj).$edits, o.data[id as string]) };
  }
  return out;
}

/** `edits` (a partial copy: only what changed) laid over `base`: objects key by key, list items by id (new ones first, none dropped). */
export function overlay(base: Json, edits: Json): Json {
  if (base === undefined) return edits;
  if (idList(base) && Array.isArray(edits)) {
    const by = new Map((edits as { id: string | number }[]).map((x) => [x.id, x]));
    return [...[...by.values()].filter((x) => !base.some((b) => b.id === x.id)), ...base.map((b) => (by.has(b.id) ? overlay(b, by.get(b.id)) : b))];
  }
  if (isObj(base) && isObj(edits)) return { ...base, ...Object.fromEntries(Object.entries(edits).map(([k, v]) => [k, overlay((base as Obj)[k], v)])) };
  return edits;
}

/**
 * After a merge: rows now carried inside a sealed value (`unflatten`, `$edits`) become part of its one cell and leave the store, so they
 * aren't laid over later saves again. Stamped just after what they replace: any real edit made elsewhere still wins.
 */
export function foldEdits(s: MergeableStore, merged: Json) {
  const held = tables(s.getMergeableContent())[T]?.[0] ?? {}, by = new Map<number, Cell[]>();
  const add = (r: string, c: string, v: string | null) => {
    const seen = held[r]?.[0][c], at = seen ? decodeHlc(seen[1])[0] + 1 : Date.now();
    by.set(at, [...(by.get(at) ?? []), [r, c, v]]);
  };
  for (const [id, v] of Object.entries((merged as { data?: Obj })?.data ?? {})) {
    if (!sealed(v)) continue;
    const own = JSON.stringify(["data", id]).slice(0, -1), mine = Object.entries(rows(s)).filter(([r]) => r.startsWith(`${own}]`) || r.startsWith(`${own},`));
    if (!mine.length) continue;
    for (const [r, cells] of mine) for (const c of Object.keys(cells)) add(r, c, null);
    add('["data"]', id, JSON.stringify(v));
  }
  for (const [at, cells] of by) stamp(s, at, cells);
}

export type Content = unknown;
const SKEW = 300_000; // ms a stamp from elsewhere may be ahead of this clock before `take` holds it back
const HORIZON = 180 * 864e5, CONFLICT_DAYS = 365, CONFLICT_MAX = 200; // days and rows a RESOLVED conflict is kept: an open one is kept until someone resolves it
type Stamped = [string | null, string, number]; // value (null: deleted), stamp, hash
type Tables = Record<string, [Record<string, [Record<string, Stamped>, string, number]>, string, number]>;
const [, , , decodeHlc] = getHlcFunctions();
const tables = (c: Content): Tables => (c as { 0?: { 0?: Tables } })?.[0]?.[0] ?? {};
const when = (c: Stamped) => decodeHlc(c[1])[0];
function each(c: Content, f: (t: string, r: string, k: string, cell: Stamped) => void) {
  for (const [t, [rows]] of Object.entries(tables(c))) for (const [r, [cells]] of Object.entries(rows)) for (const [k, cell] of Object.entries(cells)) f(t, r, k, cell);
}
/** `c` without the cells `drop` names (no deleted markers left behind), and without rows and tables that empties. */
function without(c: Content, drop: (t: string, r: string, k: string, cell: Stamped) => boolean): Content {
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
function rehash(c: Content): Content {
  const all = tables(c), tableHashes: Record<string, number> = {};
  for (const [t, tv] of Object.entries(all)) {
    const rowHashes: Record<string, number> = {};
    for (const [r, rv] of Object.entries(tv[0])) rowHashes[r] = rv[2] = getRowHash(Object.fromEntries(Object.entries(rv[0]).map(([k, cell]) => [k, cell[2]])));
    tableHashes[t] = tv[2] = getTableHash(rowHashes);
  }
  (c as [[Tables, string, number]])[0][2] = getTablesHash(tableHashes);
  return c;
}
const floorOf = (c: Content) => Math.max(0, ...Object.keys(tables(c)[F]?.[0].f?.[0] ?? {}).map(Number));
const newest = (c: Content) => { let m = 0; each(c, (_t, _r, _k, cell) => (m = Math.max(m, when(cell)))); return m; };
/** TinyBase can't remove cells from a store without leaving deleted markers, so a store is a stand-in whose insides can be swapped for a rebuilt copy. */
type Box = { s: MergeableStore; clock: () => number; since: number; base?: Content };
const boxes = new WeakMap<object, Box>();
/** This device's stable stamp id and name (device.ts): stamps then say which device made an edit, and conflicts name it. */
let me: { id: string; name: string } | undefined;
const clientOf = (id: string) => { const s = createMergeableStore(id, () => 1); s.setCell("x", "x", "x", 1); return decodeHlc((s.getMergeableContent() as never as [[Record<string, [Record<string, [Record<string, Stamped>]>]>]])[0][0].x[0].x[0].x[1])[2]; };
export const identify = (id: string, name: string) => void (me = { id, name });
/** Secrets never ride a sync (the secrets decision (ADR 0108)): a `vault` row an older device wrote is dropped on the way in and never sent on. Nothing local is touched: secrets live in secret storage, not here. */
const noVault = (c: Content): Content => (tables(c)[T]?.[0][VAULT] ? without(c, (t, r) => t === T && r === VAULT) : c);
const make = (content: Content | undefined, clock: () => number) => {
  const s = createMergeableStore(me?.id, clock, Infinity);
  if (content) s.setMergeableContent(noVault(content) as never);
  return s;
};
const swap = (s: MergeableStore, content: Content) => { const b = boxes.get(s)!; b.s = make(content, b.clock); };
/** A store holding `content`, or empty. `clock` stamps edits: the old time for seeding, so later edits on any device win over it. `since`: the newest stamp in `content`, as of this device's last sync. */
export function load(content?: Content, clock: () => number = Date.now): MergeableStore {
  const b: Box = { s: make(content, clock), clock, since: content ? newest(content) : 0, base: content };
  const p = new Proxy({} as MergeableStore, { get: (_, k) => { const v = Reflect.get(b.s, k); return typeof v === "function" ? v.bind(b.s) : v; } });
  boxes.set(p, b);
  return p;
}
/** The store's rows. A deleted cell can still show as null after content was loaded: left out. */
const rows = (s: MergeableStore) =>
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
/** A time that happened: a finite number after OLD (0, NaN and a missing time are not, and would show as 1969). */
const real = (t: number | undefined) => (t !== undefined && Number.isFinite(t) && t > OLD ? t : undefined);
/** A vault entry is stamped with its own `at` (0: re-sealed under a new code, so as old as can be): the newer entry wins as vault.ts means it. */
const vaultAt = (r: string, v: string | null) => (r === VAULT && v ? JSON.parse(v).at || OLD : undefined);
/**
 * What changed from `base` to `mine` (as both devices saw it), written into the store, each cell stamped `when(row)` (when the user made the edit,
 * if known) or now. No base (a first sync, or a device that lost its memory of the last one) means nothing was edited: `mine` only fills gaps, so it can't
 * bring back what others deleted or override what they changed. A vault entry re-sealed under a new code (at 0) isn't a change: it loses to any real one.
 */
export function edit(s: MergeableStore, base: Json, mine: Json, when: (row: unknown[]) => number | undefined = () => undefined) {
  const B = flatten(base), M = flatten(mine), by = new Map<number, Cell[]>(), now = Date.now(), held = tables(s.getMergeableContent())[T]?.[0];
  if (!B.size) return fill(s, mine);
  const add = (r: string, c: string, v: string | null) => {
    // an edit is made over the value this device was looking at, so it is stamped after it even if this device's clock runs behind: it can't lose to what it replaced
    const seen = held?.[r]?.[0][c], at = Math.max(vaultAt(r, v) ?? real(when(JSON.parse(r))) ?? now, vaultAt(r, v) === undefined && seen ? decodeHlc(seen[1])[0] + 1 : 0);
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
function fill(s: MergeableStore, was: Json) {
  const by = new Map<number, Cell[]>();
  for (const [r, cells] of flatten(was)) for (const [c, v] of Object.entries(cells)) { const at = vaultAt(r, v) ?? OLD, list = by.get(at); if (list) list.push([r, c, v]); else by.set(at, [[r, c, v]]); } // push, not copy: a copy per cell made a first sync of a big library quadratic
  for (const [at, cells] of by) stamp(s, at, cells);
}
/** What a backup (or link) holds at cells where yours hold something else: yours stay, and theirs are kept as open conflicts so the person can choose (names "backup" and "here" are not devices). */
export function differ(mine: Json, theirs: Json, at = Date.now()): Conflict[] {
  const M = flatten(mine), out: Conflict[] = [];
  for (const [r, cells] of flatten(theirs)) {
    for (const [c, v] of Object.entries(cells)) {
      const m = M.get(r)?.[c];
      if (m !== undefined && m !== v && where(r, c) && !vaultAt(r, v)) out.push({ ...clash(r, c, { v, at: at - 1, by: "~backup" }, { v: m, at, by: "~here" }), ids: `import:${getHash(v)}:${getHash(m)}` });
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
/** The format this build writes (`v` 3: open conflicts that never age out, with both versions; `v` 2 had floors and an expiring history of overwritten edits). Older builds refuse it with `Newer`, so they never merge it wrong. */
const VERSION = 3;
/** Takes in another device's content (what `wire` made); an old snapshot (no `crdt`) is filled in. */
export function take(s: MergeableStore, theirs: Json, now = Date.now()) {
  if (!isObj(theirs)) throw new Error("Not a sync payload"); // a damaged one is refused whole, never half-merged
  if (isObj(theirs) && "v" in theirs && (theirs.v as number) > VERSION) throw new Newer();
  if (!(isObj(theirs) && "crdt" in theirs)) return fill(s, theirs);
  let c = noVault(theirs.crdt as Content), ahead = 0;
  const all = c; // what was sent, including cells held back below: a clash with one is found now, not when it is let in (this device may have sent its own side on by then)
  const b = boxes.get(s), local = s.getMergeableContent(), has = (x: Content, t: string, r: string, k: string) => !!tables(x)[t]?.[0][r]?.[0][k];
  each(c, (_t, _r, _k, cell) => (ahead = Math.max(ahead, when(cell) - now)));
  if (ahead > SKEW) { // a clock is off: those cells wait (the sender keeps them) until this clock reaches them
    skewed.forEach((g) => g(ahead));
    c = without(c, (_t, _r, _k, cell) => when(cell) > now + SKEW);
    // note the held cells and the stamp this device has at each ("-" for none): an edit made meanwhile is concurrent with the held cell, though the next sync's base will already include it
    each(all, (t, r, k, cell) => when(cell) > now + SKEW && (t === T ? s.setCell(H, devId(), r + "\0" + k, JSON.stringify([hold(s, r, k)?.[0] ?? tables(local)[T]?.[0][r]?.[0][k]?.[1] ?? "-", cell])) : t === F && s.setCell(H, devId(), "\0" + k, JSON.stringify(["-", cell])))); // a floor is held back too, and sent on like a held cell: dropping it would forget the deletes it stands for
  }
  // Compaction left a floor behind: a cell this device held at its last sync (`since`, `base`) that their content lacks and that is not newer than the floor was deleted over there (an edit of it too: its delete may have been newer), so it goes; `lost` lists an edit that goes.
  const floor = floorOf(c);
  if (b && floor) {
    const stale = (t: string, r: string, k: string, cell: Stamped) => t === T && when(cell) <= floor && !has(c, t, r, k) && (when(cell) <= b.since || (!!b.base && has(b.base, t, r, k)));
    const at: [string, string, Stamped][] = [];
    each(local, (t, r, k, cell) => stale(t, r, k, cell) && at.push([r, k, cell]));
    if (at.length) {
      swap(s, without(s.getMergeableContent(), stale)); // not `local`: the cells held back above are in the store now
      // a cell deleted over there after its marker was compacted away: this device can't tell an old copy from an edit nobody there saw, so its value is kept as a conflict first
      const edited = at.filter(([, , cell]) => cell[0] != null && when(cell) > OLD);
      record(s, edited.map(([r, k, cell]) => clash(r, k, side(cell), { v: null, at: floor, by: "" })), now);
    }
  }
  // An edit here that the floor reaches (stamped no later than it) and their content lacks may have been deleted over there after its marker was compacted away: it stays, as a conflict with that delete.
  // A floor held back (a fast clock) counts too, and a seeded cell it reaches goes, so it is not sent back.
  const reach = floorOf(all), gone: [string, string, Stamped][] = [], known = (t: string, r: string, k: string, cell: Stamped) => when(cell) <= b!.since || (!!b!.base && has(b!.base, t, r, k)); // known: held at the last sync
  if (b && reach) each(local, (t, r, k, cell) => t === T && cell[0] != null && when(cell) <= reach && !has(all, t, r, k) && (reach > floor || !known(t, r, k, cell)) && gone.push([r, k, cell]));
  record(s, gone.filter(([, , cell]) => when(cell) > OLD).map(([r, k, cell]) => clash(r, k, side(cell), { v: null, at: reach, by: "" })), now);
  if (b && reach > floor) swap(s, without(s.getMergeableContent(), (t, r, k, cell) => t === T && when(cell) <= OLD && gone.some(([r2, k2]) => r2 === r && k2 === k) && known(t, r, k, cell)));
  const hits = b?.base ? clashes(s.getMergeableContent(), all, b.base, (r, k) => hold(s, r, k)) : [];
  each(c, (t, r, k) => { const x = t === T ? r : t === F ? "" : undefined; x !== undefined && hold(s, x, k) && s.delCell(H, devId(), x + "\0" + k); }); // let in now: no longer held
  s.applyMergeableChanges(c as never);
  record(s, hits, now);
  tidy(s, now);
}
const DEVICE_STATE = new Set(["view", "ui", "draft", "stats"]);
type Where = { app: string; path: string };
/** The app and the readable path of a cell of the library: app data, app files and home folders (their names are yours) are conflicts a person resolves; settings and keys are not. */
function where(row: string, cell: string): Where | undefined {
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
function clash(row: string, cell: string, lose: Side, win: Side): Conflict {
  const w = where(row, cell) ?? { app: "", path: "" }, val = (c: Side) => (c.v == null ? undefined : (JSON.parse(c.v) as Json));
  return { ...w, row, cell, other: val(lose), gone: lose.v == null, at: lose.at, by: lose.by, keep: val(win), keepGone: win.v == null, keepAt: win.at, keepBy: win.by, ids: `${lose.at}${lose.by}|${win.at}${win.by}` };
}
const devId = () => (me ? clientOf(me.id) : "");
/** What this device holds back at a cell (see `take`): the stamp it had there, and the cell from elsewhere. */
const hold = (s: MergeableStore, r: string, k: string) => { const v = s.getCell(H, devId(), r + "\0" + k); return typeof v === "string" ? (JSON.parse(v) as [string, Stamped]) : undefined; };
/** Cells that both this device (`local`) and the content coming in (`theirs`) changed since `base`, to different values: two edits (or an edit and a delete) neither saw. */
function clashes(local: Content, theirs: Content, base: Content, held: (r: string, k: string) => [string, Stamped] | undefined): Conflict[] {
  const out: Conflict[] = [], cell = (x: Content, r: string, k: string) => tables(x)[T]?.[0][r]?.[0][k];
  each(theirs, (t, r, k, inc) => {
    if (t !== T || !where(r, k)) return;
    const mine = cell(local, r, k), was = cell(base, r, k), h = !!held(r, k) && held(r, k)![0] !== (mine?.[1] ?? "-"); // h: changed here while the incoming cell was held back
    // a seeded cell (stamped OLD) is nobody's edit: it only fills gaps
    if (mine && when(mine) > OLD && when(inc) > OLD && mine[1] !== inc[1] && (h || was?.[1] !== mine[1]) && was?.[1] !== inc[1] && mine[0] !== inc[0]) out.push(mine[1] > inc[1] ? clash(r, k, side(inc), side(mine)) : clash(r, k, side(mine), side(inc)));
  });
  return out;
}
/** What goes to other devices: the store's content, compacted first. */
export const wire = (s: MergeableStore, now = Date.now()) => (me && s.setRow(D, clientOf(me.id), { n: me.name }), compact(s, now), { v: VERSION, crdt: withHeld(s) });
/** The content with the cells this device holds back put in again where it has nothing newer: what it sends on must not drop them from the relay, or the device they came from would think they got through. */
function withHeld(s: MergeableStore) {
  const c = clone(s.getMergeableContent()) as Content, row = Object.entries(tables(c)[H]?.[0][devId()]?.[0] ?? {});
  for (const [key, [json]] of row) {
    const [r, k] = key.split("\0"), cell = json == null ? undefined : (JSON.parse(json as string) as [string, Stamped])[1], t = r ? T : F, rw = r || "f", at = (tables(c)[t] ??= [{}, "", 0])[0][rw]?.[0][k];
    if (cell && (!at || at[1] < cell[1])) ((tables(c)[t][0][rw] ??= [{}, "", 0])[0][k] = cell);
  }
  return rehash(c);
}
/**
 * Compaction: deleted-cell markers older than HORIZON go (the newest stamp dropped becomes the floor), so what sync carries stops growing with every
 * delete. Safe because a device that missed the delete removes the stale cells when it sees the floor (see `take`); its edits since its last sync stay.
 */
export function compact(s: MergeableStore, now = Date.now(), horizon = HORIZON) {
  const c = s.getMergeableContent(), cut = now - horizon, dead = (t: string, cell: Stamped) => t === T && cell[0] == null && when(cell) < cut;
  let top = 0;
  each(c, (t, _r, _k, cell) => dead(t, cell) && (top = Math.max(top, when(cell))));
  if (top) {
    const f = Math.max(top, floorOf(c));
    swap(s, without(c, (t, _r, k, cell) => dead(t, cell) || (t === F && Number(k) < f)));
    s.setCell(F, "f", String(f), "1");
  }
  tidy(s, now);
}
/** Settled conflicts kept within their window and size (an open one never goes), the same rows on every device that holds the same ones. */
function tidy(s: MergeableStore, now: number) {
  const rows = Object.entries(s.getTable(K)).filter(([, r]) => r.rs).map(([id, r]) => [id, Number((parse(r.rs) as Resolution | undefined)?.at ?? r.t)] as const).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const gone = new Set(rows.filter(([, t], i) => i >= CONFLICT_MAX || t < now - CONFLICT_DAYS * 864e5).map(([id]) => id));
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
};
/** How a conflict was settled: `pick` which version stands (or a `merge` of both), when, by which device, and the cell's value before (so Undo can put it back; "" was deleted). */
export type Resolution = { pick: "keep" | "other" | "merge"; at: number; by: string; prev?: string };
const cid = (c: Conflict) => { const k = c.ids ? `${c.row}\n${c.cell}\n${c.ids}` : `${c.app}\n${c.path}\n${c.at}`; return `${getHash(k)}-${getHash(`\0${k}`)}`; };
const text = (v: Json, gone?: boolean) => (gone ? "" : JSON.stringify(v ?? null));
const parse = (t: unknown) => (t === "" || t === undefined ? undefined : (JSON.parse(String(t)) as Json));
/** Adds to the history in the store (it syncs with everything else); returns the ones it did not hold yet. A row already held is left as it is (it may be resolved). */
export function record(s: MergeableStore, found: Conflict[], now = Date.now()): Conflict[] {
  const fresh = found.filter((c) => !s.hasRow(K, cid(c)));
  s.transaction(() => fresh.forEach((c) => s.setRow(K, cid(c), { a: c.app, p: c.path, o: text(c.other, c.gone), t: real(c.at) ?? now, ...(c.ids ? { row: c.row!, cell: c.cell!, w: text(c.keep, c.keepGone), wt: real(c.keepAt) ?? now, lb: c.by ?? "", wb: c.keepBy ?? "", ...(c.gone && { og: 1 }), ...(c.keepGone && { wg: 1 }) } : {}) })));
  tidy(s, now);
  return fresh;
}
/** The history, newest first. Open ones (no `done`) are the ones a person still has to settle. */
export const conflicts = (s: MergeableStore): Conflict[] => {
  const name = (c: unknown) => (String(c).startsWith("~") ? String(c).slice(1) : String(s.getCell(D, String(c), "n") ?? ""));
  return Object.entries(s.getTable(K)).map(([id, r]): Conflict => {
    const done = parse(r.rs) as Resolution | undefined;
    return {
      id, app: String(r.a), path: String(r.p), other: r.og ? undefined : parse(r.o), at: Number(r.t), ...(r.og && { gone: true }),
      ...(r.row !== undefined && { row: String(r.row), cell: String(r.cell), keep: r.wg ? undefined : parse(r.w), keepAt: Number(r.wt), by: name(r.lb), keepBy: name(r.wb), ...(r.wg && { keepGone: true }) }),
      ...(done && { done: { ...done, by: name(done.by) } }),
    };
  }).sort((a, b) => b.at - a.at || (a.id! < b.id! ? -1 : 1));
};
export const open = (s: MergeableStore) => conflicts(s).filter((c) => !c.done);
/** The version a pick stands for: the kept one, the other, or a merged value (undefined: deleted). */
const chosen = (c: Conflict, pick: Resolution["pick"], merged?: Json) => (pick === "merge" ? { v: merged, gone: false } : pick === "keep" ? { v: c.keep, gone: !!c.keepGone } : { v: c.other, gone: !!c.gone });
/**
 * Settles a conflict: the picked version (or a merge, given as a value) is written into its cell as a new edit stamped after both, and the row notes how.
 * Both versions stay in the row, so `unresolve` can put things back. A row from an older build has no cell: it is only marked.
 */
export function resolve(s: MergeableStore, id: string, pick: Resolution["pick"], merged?: Json, now = Date.now()) {
  const c = conflicts(s).find((x) => x.id === id);
  if (!c) throw new Error(w("That conflict is gone"));
  if (c.done) throw new Error(w("That conflict is already settled"));
  let prev = "";
  if (c.row !== undefined) {
    const cur = tables(s.getMergeableContent())[T]?.[0][c.row]?.[0][c.cell!], to = chosen(c, pick, merged);
    prev = cur?.[0] ?? "";
    stamp(s, Math.max(now, cur ? when(cur) + 1 : 0), [[c.row, c.cell!, to.gone ? null : JSON.stringify(to.v ?? null)]]);
  }
  s.setCell(K, id, "rs", JSON.stringify({ pick, at: now, by: me ? clientOf(me.id) : "", prev } satisfies Resolution));
}
/** Takes a settlement back: the cell gets the value it had before, the conflict is open again. */
export function unresolve(s: MergeableStore, id: string, now = Date.now()) {
  const c = conflicts(s).find((x) => x.id === id);
  if (!c?.done) throw new Error(w("That conflict is not settled"));
  if (c.row !== undefined) {
    const cur = tables(s.getMergeableContent())[T]?.[0][c.row]?.[0][c.cell!], was = c.done.prev ?? "";
    stamp(s, Math.max(now, cur ? when(cur) + 1 : 0), [[c.row, c.cell!, was === "" ? null : was]]);
  }
  s.setCell(K, id, "rs", "");
}
/** Whether two stores hold the same: nothing new to send. */
export const equal = (a: MergeableStore, b: MergeableStore) => JSON.stringify(a.getMergeableContentHashes()) === JSON.stringify(b.getMergeableContentHashes());
/** The first start on this engine: the store is the old base, stamped as old as can be, so every edit since wins over it on every device. */
export function seed(base: Json) {
  const s = load();
  fill(s, base);
  if (flatten(base).size) Object.assign(boxes.get(s)!, { since: OLD, base: s.getMergeableContent() }); // its cells are as of the last sync, so a floor from other devices applies to them like any older cell
  return s;
}
