import { getHash, getHlcFunctions } from "tinybase";
import { canon, parseJson } from "@utopia/util/json";
import { FORM } from "@utopia/util/keys";
import { isObj } from "@utopia/util/obj";
import { type Clear, type Conflict, clash, conflicts, flatten, HORIZON, load, onMyScreen, rehash, resolve, RUNNING, seed, snapshot, take, touched, unresolve, where } from "./crdt";

/**
 * A locked app syncs as one sealed cell, so the engine can't merge what is in it. Each version carries, inside the seal, when and by which device each field was
 * changed (`t`, deletes too) and the newest change of every device it contains (`seen`): two versions, once opened, are merged by the engine's own rules (`take`).
 * Nothing here opens, saves or asks: what comes in is opened already, and times come in as values.
 */
type Json = unknown;
/** `rows`: in place of data, some fields only (crdt.ts `Clear`). `t`: row → cell → stamp; a field with none is as old as can be. `seen`: who changed something → the newest stamp of theirs in here, and the device they are. `old`: its lock was turned on by a Utopia that sealed no times. */
export type Version = { data: Json; t: Record<string, Record<string, string>>; seen: Record<string, [stamp: string, device: string]>; rows?: [string, Record<string, string>][]; rest?: Clear["rest"]; old?: 1 };
export type Who = { at: number; writer: string; device: string };
const [, , encode, decode] = getHlcFunctions();
const OLD = encode(1, 0, "0000000");
export const timeOf = (stamp: string) => decode(stamp)[0];
const rowsOf = (app: string, data: Json) => flatten({ [app]: data ?? {} }, ["data"]);
const rowsIn = (app: string, v: Version) => (v.rows ? new Map(v.rows) : rowsOf(app, v.data));
export const bare = (data: Json): Version => ({ data, t: {}, seen: {} });
const oldOf = (...all: Version[]): Pick<Version, "old"> => (all.some((v) => v.old) ? { old: 1 } : {});

const RUNS = 20;
/** Both, the later of each; of one device only its newest `RUNS` writers. The older ones count as seen (`older`). */
function newest(a: Version["seen"], b: Version["seen"]): Version["seen"] {
  const all = { ...a, ...Object.fromEntries(Object.entries(b).filter(([w, x]) => !(a[w]?.[0] >= x[0]))) }, n: Record<string, number> = {};
  return Object.fromEntries(Object.entries(all).sort(([v, x], [w, y]) => (x[0] === y[0] ? (v < w ? 1 : -1) : x[0] < y[0] ? 1 : -1)).filter(([, [, device]]) => (n[device] = (n[device] ?? 0) + 1) <= RUNS));
}
/** `was` after a save of `now`: what differs has this time, always later than anything `was` contains, so an edit never loses to what it replaced. */
export function noted(app: string, was: Version, now: Json, by: Who): Version {
  const stamp = encode(Math.max(by.at, ...Object.values(was.seen).map(([s]) => timeOf(s) + 1)), 0, by.writer), t = { ...was.t };
  let any = false;
  touched(app, was.data, now, (r, c) => { any = true; t[r] = { ...t[r], [c]: stamp }; });
  return any ? { ...oldOf(was), data: now, t, seen: newest(was.seen, { [decode(stamp)[2]]: [stamp, by.device] }) } : { ...was, data: now };
}

/** Whether a save changes only what is on this device's screen (which tab, something half typed), as `keepScreens` has it: a running timer is a fact. */
export function screenOnly(app: string, was: Json, now: Json): boolean {
  let only = true;
  touched(app, was, now, (r, c) => { if (r === '["data"]' && isObj(was) && isObj(now)) return; const p = parseJson<unknown[]>(r), top = String(p[2] ?? c); only &&= FORM.has(top) && !(top === "ui" && RUNNING.has(String(p[3] ?? c))); });
  return only;
}

type Cells = Record<string, [string | number | null, string, number]>;
/**
 * The engine drops what is stamped in the future, and a device's clock can be ahead. So the throw-away stores run in the past: every stamp is moved by the same
 * `off`, and back afterwards. It comes from the versions, not from a clock, so every device works out the same.
 */
const PAST = 1_600_000_000_000;
const moved = (stamp: string, off: number) => (timeOf(stamp) > 1 ? encode(Math.max(2, timeOf(stamp) + off), decode(stamp)[1], "").slice(0, 11) + stamp.slice(11) : stamp);
const offOf = (...all: Pick<Version, "t" | "seen">[]) => PAST - all.flatMap((v) => [...Object.values(v.t).flatMap((c) => Object.values(c)), ...Object.values(v.seen).map((x) => x[0])]).map(timeOf).reduce((a, b) => Math.max(a, b), PAST);
/** A version with its data as the engine's rows: a list's order, too, is as `untimed` left it (made again from the data it would name only its own entries). */
type Level = Omit<Version, "rows"> & { rows: ReturnType<typeof flatten> };
/** A version as the engine's content. */
function content(v: Level, off: number) {
  const cell = (x: string | null, stamp: string): Cells[string] => [x, stamp, getHash(`${x}:${stamp}`)], rows: Record<string, [Cells, string, number]> = {}, who: typeof rows = {};
  const put = (r: string, c: string, x: string | null, stamp: string) => { (rows[r] ??= [{}, "", 0])[0][c] = cell(x, stamp); };
  for (const [r, cells] of v.rows) for (const [c, x] of Object.entries(cells)) put(r, c, x, moved(v.t[r]?.[c] ?? OLD, off));
  for (const [r, cells] of Object.entries(v.t)) for (const [c, stamp] of Object.entries(cells)) if (!rows[r]?.[0][c]) put(r, c, null, moved(stamp, off));
  for (const [writer, [at, device]] of Object.entries(v.seen)) for (const stamp of [moved(at, off)]) who[writer] = [{ n: cell(device, stamp), t: cell(stamp, stamp) }, "", 0];
  return rehash([[{ j: [rows, "", 0], ...(Object.keys(who).length && { d: [who, "", 0] }) }, "", 0], [{}, "", 0]]);
}
/** A field both have, with no time on either side and not the same: neither is newer. The same one stands on every device, and it is asked. */
function untimed(app: string, a: Version, b: Version): { a: Level; b: Level; asks: Conflict[] } {
  const A = rowsIn(app, a), B = rowsIn(app, b), asks: Conflict[] = [], same: Record<string, Record<string, string>> = {};
  for (const [r, cells] of A) for (const [c, x] of Object.entries(cells)) {
    const y = B.get(r)?.[c];
    if (y === undefined || y === x || a.t[r]?.[c] || b.t[r]?.[c]) continue;
    const [lose, win] = x < y ? [x, y] : [y, x];
    (same[r] ??= {})[c] = win;
    if (where(r, c)) asks.push({ ...clash(r, c, { v: lose, at: 1, by: "" }, { v: win, at: 1, by: "" }), ids: `untimed:${getHash(lose)}:${getHash(win)}` });
  }
  const level = (rows: typeof A): typeof A => new Map([...rows].map(([r, cells]) => [r, { ...cells, ...same[r] }]));
  return { a: { ...a, rows: level(A) }, b: { ...b, rows: level(B) }, asks };
}

/** `v`, which no longer names every writer of a device, has seen what one of them did before the oldest it still names: the person's own earlier edits are no question. */
const older = (v: Level, other: Pick<Version, "seen">): Level => {
  const kept = (device: string) => Object.values(v.seen).filter((x) => x[1] === device).map((x) => x[0]).sort();
  const more = Object.entries(other.seen).filter(([w, [stamp, device]]) => { const mine = kept(device); return !v.seen[w] && mine.length >= RUNS && stamp < mine[0]; });
  return more.length ? { ...v, seen: { ...v.seen, ...Object.fromEntries(more) } } : v;
};
/** A question with its own times, named by them and by what the two versions say: the same on every device that finds it. */
const named = (c: Conflict, off: number) => { const at = c.at - off, keepAt = (c.keepAt ?? 0) - off; return Object.assign(c, { at, keepAt, ids: `${at}:${getHash(canon([c.gone, c.other]))}|${keepAt}:${getHash(canon([c.keepGone, c.keep]))}` }); };
/** `b` with the `rest` of its entries (crdt.ts `Clear`) where `a` hasn't got them: an entry deleted there comes back whole or not at all. */
function whole(app: string, a: Version, b: Version): Version {
  if (!b.rest) return b;
  const A = rowsIn(app, a), rows = new Map(rowsIn(app, b));
  for (const [r, cells] of b.rest) rows.set(r, { ...Object.fromEntries(Object.entries(cells).filter(([k]) => A.get(r)?.[k] === undefined)), ...rows.get(r) });
  return { ...b, rows: [...rows] };
}
/** `v` without the entries `other` had, deleted so long ago that it no longer says so: every field of one is that old, and its writer's edits up to then are in `other`. One edited since stays whole. So does one stamped without the lock (by the device itself, not by a writer of the lock's): with a clock set back such a stamp can be older than one made before it. */
function forgotten(app: string, v: Version, other: Version, now: number): Version {
  if (v.rows || other.rows || v.old || other.old) return v;
  const paths = (r: string) => { const p = parseJson<unknown[]>(r); return p.flatMap((x, i) => (Array.isArray(x) ? [JSON.stringify(p.slice(0, i + 1))] : [])); };
  const there = new Set([...rowsOf(app, other.data).keys(), ...Object.keys(other.t)].flatMap(paths)), rows = rowsOf(app, v.data), root = (r: string) => paths(r).find((p) => !there.has(p));
  const known = (stamp = OLD, [last, device] = other.seen[decode(stamp)[2]] ?? ["", ""]) => stamp > OLD && timeOf(stamp) < now - HORIZON && last >= stamp && !!device && device !== decode(stamp)[2];
  const kept = new Set([...rows].flatMap(([r, cells]) => (Object.keys(cells).every((c) => known(v.t[r]?.[c])) ? [] : [root(r)])));
  const left = [...rows].filter(([r]) => { const e = root(r); return !e || kept.has(e); });
  return left.length < rows.size ? { ...v, rows: left } : v;
}
/** What both together have seen. Of some fields only (`rows`) it is those: what else their device knew isn't in there, and who has them hasn't seen it. */
const within = (v: Version): Version["seen"] => (!v.rows ? v.seen : Object.fromEntries(Object.entries(v.seen).flatMap(([w, [, device]]) => { const last = Object.values(v.t).flatMap((c) => Object.values(c)).filter((x) => decode(x)[2] === w).sort().at(-1); return last ? [[w, [last, device]]] : []; })));
/** Two versions of an app's data as one, the same whichever way round, and what a person still has to choose. The screen's own state stays `a`'s. */
export function merged(app: string, a0: Version, b0: Version, now: number): { version: Version; asks: Conflict[] } {
  const { a, b, asks } = untimed(app, forgotten(app, a0, b0, now), whole(app, a0, forgotten(app, b0, a0, now))), off = offOf(a, b), s = load(content(older(a, b), off) as never);
  take(s, { crdt: content(older(b, a), off) }, PAST, { own: true });
  const [[all]] = s.getMergeableContent() as unknown as [[Record<string, [Record<string, [Cells]>]>]], t: Version["t"] = {};
  for (const [r, [cells]] of Object.entries(all.j?.[0] ?? {})) for (const [c, [x, was]] of Object.entries(cells)) for (const stamp of [moved(was, -off)]) if (timeOf(stamp) > 1 && (x != null || timeOf(stamp) > now - HORIZON)) (t[r] ??= {})[c] = stamp;
  const data = (snapshot(s) as { data?: Record<string, Json> }).data?.[app] ?? {}, mine = a0.data;
  const kept = isObj(data) && isObj(mine) ? onMyScreen(data, mine, FORM) : data;
  return { version: { ...oldOf(a0, b0), data: kept, t, seen: newest(within(a0), within(b0)) }, asks: [...asks, ...conflicts(s).map((c) => named(c, off))] };
}
/** Where `b` has a field of `v` otherwise and nothing says which is newer, as the lock of `v` sealed no times: `b` as it wins at every such field; undefined when there is none. */
export function unsure(app: string, v: Version, b: Version): Version | undefined {
  if (!v.old) return undefined;
  const A = rowsOf(app, v.data), B = rowsIn(app, b), t = { ...b.t };
  const open = (r: string, k: string) => { const x = A.get(r)?.[k]; return x !== undefined && x !== B.get(r)?.[k] && !v.t[r]?.[k] && !!where(r, k) && (!!b.rows || !b.t[r]?.[k]); }; // what was edited under the lock since has a time, and is newer
  const all = [...B, ...Object.entries(b.t)].flatMap(([r, cells]) => Object.keys(cells).filter((k) => open(r, k)).map((k) => [r, k] as const));
  for (const [r, k] of all) if (!t[r]?.[k]) t[r] = { ...t[r], [k]: encode(2, 0, "-----") };
  return all.length ? { ...b, t } : undefined;
}
/** Whether `v` says all that `other` does, the screen's own state aside: then there is nothing to save. */
export function equal(app: string, v: Version, other: Version): boolean {
  const own = (r: string, c: string) => { const p = parseJson<unknown[]>(r); return FORM.has(String(p[2] ?? (p[1] === app ? c : ""))); };
  const plain = (x: Version) => canon([[...rowsOf(app, x.data)].map(([r, cells]) => [r, Object.entries(cells).filter(([c]) => !own(r, c)).sort()]).filter(([, l]) => l!.length).sort(), Object.entries(x.t).map(([r, cells]) => [r, Object.entries(cells).filter(([c]) => !own(r, c)).sort()]).filter(([, l]) => l!.length).sort(), Object.entries(x.seen).map(([w, [stamp]]) => [w, stamp]).sort()]);
  return plain(v) === plain(other);
}
type Rows = Record<string, Record<string, string | number>>;
/** A choice about a field of an opened app, made on its data (the sync store has it only sealed): the data with the choice in it, and the app's question rows as they then are. */
export function choose(app: string, data: Json, rows: Rows, id: string, how: "keep" | "other" | "merge" | "undo", to?: Json): { data: Json; rows: Rows } {
  const s = seed({ data: { [app]: data } });
  for (const [r, cells] of Object.entries(rows)) s.setRow("k", r, cells);
  if (how === "undo") unresolve(s, id); else resolve(s, id, how, to);
  return { data: (snapshot(s) as { data?: Record<string, Json> }).data?.[app] ?? {}, rows: s.getTable("k") as Rows };
}
