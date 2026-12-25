// An app's folder is its state machine (ADR 0119): the one definition of the journal line, the snapshot and the folder's file names (layout v1).
// Pure: no storage, no clock. Replay only applies values. Nothing in the app calls the journal yet; watch sync uses `diff` and `patched`.
import { canon, clone, parseJson, same } from "./json";
import { isObj } from "./obj";
import { djb2xor } from "./strhash";

type Json = unknown;
export const VERSION = 1;
/** A change: the path (a key, a row's id, a field...) and the new value; no value means deleted. */
export type Patch = [string[], Json?][];
/** A row's place: in the list at this path, this row follows that one (null: first). */
export type Move = [list: string[], id: string, after: string | null];
export type Change = { p: Patch; u: Patch; o: Move[]; uo: Move[] };
/** One journal line. `$sealed`/`$k` take the place of the values for a locked app: kept, never replayed here. */
export type Op = { v: number; id: string; d: string; by: string; mark?: string; of?: string; $sealed?: string; $k?: string } & Partial<Change>;
export type Snapshot = { v: number; id: string; at: number; upto: string; data: Json; hash: string };

// --- file names ---
export const APP_FILE = "app.utopia.json", DATA_FILE = "data.json";
export const snapFile = (opId: string) => `snap-${opId}.json`;
export const opsFile = (device: string) => `ops-${device}.jsonl`;
export const logFile = (device: string) => `log-${device}.jsonl`;
/** The app itself; every other name in the folder is the person's state. */
export const isApp = (name: string) => name === APP_FILE;
/** The only way share, publish and catalogue code take files from an app's folder. */
export const appPart = <T,>(dir: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(dir).filter(([name]) => isApp(name)));

/** Op ids are `<time in base36>-<random>`: they carry their own time and never collide between tabs. */
export const opId = (now: number, rand: string) => `${now.toString(36)}-${rand}`;
export const opTime = (id: string) => parseInt(id.split("-")[0]!, 36);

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

/** Positions of one longest increasing run: the rows that can stay put. */
const steady = (seq: number[]): Set<number> => {
  const tails: number[] = [], prev: number[] = [];
  seq.forEach((x, i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (seq[tails[mid]!]! < x) lo = mid + 1; else hi = mid; }
    prev[i] = lo ? tails[lo - 1]! : -1;
    tails[lo] = i;
  });
  const out = new Set<number>();
  for (let i = tails.length ? tails[tails.length - 1]! : -1; i >= 0; i = prev[i]!) out.add(i);
  return out;
};
/** The moves that turn the order rows land in by patching `from` (rows that stay, then new rows at the end) into the order of `to`. */
const moves = (list: string[], from: Map<string, Json>, to: Map<string, Json>, out: Move[]) => {
  const landed = new Map<string, number>();
  for (const id of from.keys()) if (to.has(id)) landed.set(id, landed.size);
  for (const id of to.keys()) if (!from.has(id)) landed.set(id, landed.size);
  const ids = [...to.keys()], stay = steady(ids.map((id) => landed.get(id)!));
  ids.forEach((id, i) => { if (!stay.has(i)) out.push([list, id, i ? ids[i - 1]! : null]); });
};
const entry = (at: string[], v: Json): [string[], Json?] => (v === undefined ? [at] : [at, v]);
const walk = (a: Json, b: Json, at: string[], out: Change): Change => {
  if (same(a, b)) return out;
  const rows = byId(a), next = rows && byId(b);
  if (isObj(a) && isObj(b)) for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk(own(a, k), own(b, k), [...at, k], out);
  else if (rows && next) {
    for (const id of new Set([...rows.keys(), ...next.keys()])) walk(rows.get(id), next.get(id), [...at, id], out);
    moves(at, rows, next, out.o);
    moves(at, next, rows, out.uo);
  } else { out.p.push(entry(at, b)); out.u.push(entry(at, a)); }
  return out;
};
/** What turns `before` into `after` and back, cell by cell (lists of records by id), row order included. */
export const change = (before: Json, after: Json): Change => walk(before, after, [], { p: [], u: [], o: [], uo: [] });
/** What `data` changed since `base`, without row order (what a watch and its phone send). */
export const diff = (base: Json, data: Json): Patch => change(base, data).p;

// --- applying ---
// A list being changed becomes a linked list with an id index, so add, delete and move cost the same at any length.
type Node = { id: string | null; v: Json; prev: Node; next: Node };
class Rows {
  head = { id: null, v: undefined } as Node;
  map = new Map<string, Node>();
  constructor(list: Json[]) {
    this.head.prev = this.head.next = this.head;
    for (const v of list) this.add(v, rowId(v));
  }
  /** Links a row in before `at` (default: the end). A repeated id keeps the row; the index points at the first. */
  add(v: Json, id: string | null, at: Node = this.head) {
    this.link({ id, v } as Node, at);
  }
  link(n: Node, at: Node) {
    n.next = at; n.prev = at.prev; at.prev.next = n; at.prev = n;
    if (n.id !== null && !this.map.has(n.id)) this.map.set(n.id, n);
  }
  drop(n: Node) {
    n.prev.next = n.next; n.next.prev = n.prev;
    if (this.map.get(n.id!) === n) this.map.delete(n.id!);
  }
  move(id: string, after: string | null) {
    const n = this.map.get(id), to = after === null ? this.head : this.map.get(after);
    if (!n || n === to) return;
    this.drop(n);
    this.link(n, to ? to.next : this.head);
  }
  list() {
    const out: Json[] = [];
    for (let n = this.head.next; n !== this.head; n = n.next) out.push(n.v);
    return out;
  }
}
const copy = (v: Json) => (v === undefined ? undefined : clone(v));
/** `base` with each step's values set and rows placed. `base` is not touched. A change inside something this side lacks is left out. */
const apply = (base: Json, steps: { p?: Patch; o?: Move[] }[]): Json => {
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
  for (const s of steps) {
    for (const [path, v] of s.p ?? []) {
      const ref = find(path);
      if (v === undefined) ref?.del(); else ref?.set(copy(v));
    }
    for (const [path, id, after] of s.o ?? []) find(path)?.open()?.move(id, after);
  }
  // inner lists were opened after the lists around them; one that was since replaced or deleted is not put back
  for (let i = open.length - 1; i >= 0; i--) { const { rows, in: o, key: k } = open[i]!; if (own(o as Row, k) === rows) set(o, k, rows.list()); }
  return root[""];
};
/** `base` with the changes made. */
export const patched = (base: Json, patch: Patch): Json => apply(base, [{ p: patch }]);

/** The data after `ops`, starting at a snapshot's data (those the snapshot already holds are skipped). Values only: no action, message or script runs. */
export function replay(snapshot: Snapshot, ops: Op[]): Json {
  const rest = ops.slice(ops.findIndex((o) => o.id === snapshot.upto) + 1);
  if (snapshot.v !== VERSION || rest.some((o) => o.v !== VERSION || !o.p)) throw new Error("oplog: this journal cannot be replayed here (newer or sealed)"); // error-ok: no screen or app code calls replay(); tests do
  return apply(snapshot.data, rest);
}
/** The change that undoes `op`, as a new op. */
export const inverse = (op: Op, id: string, d = op.d): Op => ({ v: VERSION, id, d, by: "undo", of: op.id, p: op.u ?? [], o: op.uo ?? [], u: op.p ?? [], uo: op.o ?? [] });

// --- reading and writing ---
const strings = (v: Json) => Array.isArray(v) && v.every((x) => typeof x === "string");
const isPatch = (v: Json) => Array.isArray(v) && v.every((e) => Array.isArray(e) && strings(e[0]));
const isMoves = (v: Json) => Array.isArray(v) && v.every((m) => Array.isArray(m) && strings(m[0]) && typeof m[1] === "string" && (m[2] === null || typeof m[2] === "string"));
const isOp = (o: Row) => typeof o.id === "string" && typeof o.d === "string" && typeof o.by === "string"
  && (typeof o.$sealed === "string" || (isPatch(o.p) && isPatch(o.u) && isMoves(o.o) && isMoves(o.uo)));
const parsed = (text: string): Row | null => { try { const v = parseJson(text); return isObj(v) ? v : null; } catch { return null; } };
const newer = (o: Row) => typeof o.v === "number" && o.v > VERSION;

export const writeOp = (op: Op) => `${JSON.stringify(op)}\n`;
/** `newer`: written by a later version, so it is not replayed, trimmed or deleted. `bad`: lines set aside (`after` good ones). `torn`: a half-written last line, dropped. */
export type Journal = { ops: Op[]; bad: { line: number; after: number; text: string }[]; torn: boolean; newer: boolean };
export function readJournal(text: string): Journal {
  const out: Journal = { ops: [], bad: [], torn: false, newer: false };
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    if (!line) return;
    const o = parsed(line);
    if (o && newer(o)) out.newer = true;
    else if (o && o.v === VERSION && isOp(o)) out.ops.push(o as Op);
    else if (i === lines.length - 1) out.torn = true;
    else out.bad.push({ line: i + 1, after: out.ops.length, text: line });
  });
  if (out.newer) out.ops = [];
  return out;
}
const hashOf = (data: Json) => djb2xor(canon(data));
export const snapshot = (data: Json, id: string, upto = ""): Snapshot => ({ v: VERSION, id, at: opTime(id), upto, data, hash: hashOf(data) });
/** A snapshot file's text: the snapshot, "newer" (leave it alone), or null when damaged. */
export function readSnapshot(text: string): Snapshot | "newer" | null {
  const o = parsed(text);
  if (!o) return null;
  if (newer(o)) return "newer";
  return o.v === VERSION && typeof o.id === "string" && typeof o.upto === "string" && typeof o.at === "number" && o.data !== undefined && o.hash === hashOf(o.data) ? (o as Snapshot) : null;
}

// --- trimming ---
export const LIMITS = { age: 30 * 86_400_000, ops: 1000, bytes: 2 * 2 ** 20 };
/** UTF-8 length. */
const size = (s: string) => { let n = 0; for (const c of s) { const x = c.codePointAt(0)!; n += x < 0x80 ? 1 : x < 0x800 ? 2 : x < 0x10000 ? 3 : 4; } return n; };
/** Drops the oldest changes past the limits into the snapshot, so what is left still replays to the same data. A journal that is newer, damaged or sealed is left as it is. */
export function trim(snap: Snapshot, journal: Journal, now: number, limits = LIMITS): { snapshot: Snapshot; ops: Op[] } {
  const all = journal.ops, keep = { snapshot: snap, ops: all };
  if (snap.v !== VERSION || journal.newer || journal.bad.length || all.some((o) => !o.p)) return keep;
  const held = all.findIndex((o) => o.id === snap.upto) + 1, ops = all.slice(held);
  let bytes = 0, n = 0;
  while (n < ops.length && n < limits.ops) {
    const op = ops[ops.length - 1 - n]!;
    bytes += size(writeOp(op));
    if (bytes > limits.bytes || now - opTime(op.id) > limits.age) break;
    n++;
  }
  const out = ops.slice(0, ops.length - n), last = out[out.length - 1];
  if (!last) return { snapshot: snap, ops };
  return { snapshot: snapshot(replay(snap, out), last.id, last.id), ops: ops.slice(out.length) };
}
