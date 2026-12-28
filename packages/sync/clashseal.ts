import { getRowHash, getTableHash, getTablesHash } from "tinybase";
import { isObj } from "@utopia/util/obj";
import { bytesToHex, randomBytes } from "@noble/ciphers/utils.js";
import { shaHex } from "@utopia/util/hash";
import { canon, tryParse } from "@utopia/util/json";

/**
 * A locked app's conflict rows as this device's file (`utopia:crdt`) keeps them: all of them in one row, sealed under the app's key (ADR 0143; before 2.8.8 each
 * was sealed in place, and is still read), and as the folder has them (ADR 0206). What a relay or a device nearby gets is unchanged; every read opens
 * the rows, and a row whose key is out of reach is set aside (`shut`): not sent, not lost, and put back into the file at the next write.
 */
type Cell = [string | number | null, string, number];
type Row = [Record<string, Cell>, string, number];
type Tables = Record<string, [Record<string, Row>, string, number]>;
export type Rows = Record<string, Row>;
/** `seal`: the text sealed for an app, undefined when it isn't locked, null when no key here seals it. `open`: the text again, undefined without the key. `stays`: the content leaves this device, so what no key here seals is left out of it, and this is told of the app. */
export type Keys = { seal: (app: string, text: string) => object | null | undefined; open: (app: string, box: object) => string | undefined; stays?: (app: string) => void };

const tables = (c: unknown): Tables => (c as { 0?: { 0?: Tables } } | undefined)?.[0]?.[0] ?? {};
export const boxOf = (v: unknown) => { const b = typeof v === "string" && v.startsWith('{"$clash":1,') ? tryParse<unknown>(v, null) : null; return isObj(b) && typeof b.$sealed === "string" ? b : null; };
/** The content with other conflict rows, its table hashes worked out again from the rows' own. */
function withRows(c: unknown, rows: Rows): unknown {
  const all = { ...tables(c) }, [top, rest] = c as [[Tables, string, number], unknown], hashes = (o: Record<string, [unknown, string, number]>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v[2]]));
  if (Object.keys(rows).length) all.k = [rows, all.k?.[1] ?? "", getTableHash(hashes(rows))];
  else delete all.k;
  return [[all, top[1], getTablesHash(hashes(all))], rest];
}
/** One row with `f` over each readable or sealed text in it; undefined as soon as `f` can't. */
function texts(row: Row, f: (v: string) => string | undefined): Row | undefined {
  const cells = { ...row[0] };
  for (const k of ["o", "w", "rs"]) {
    const v = cells[k]?.[0], rs = k === "rs" && typeof v === "string" ? tryParse<Record<string, unknown> | null>(v, null) : null, was = k === "rs" ? rs?.prev : v;
    if (typeof was !== "string" || !was) continue; // "" stands for a delete
    const now = f(was);
    if (now === undefined) return undefined;
    if (now !== was) cells[k] = [rs ? JSON.stringify({ ...rs, prev: now }) : now, cells[k][1], cells[k][2]];
  }
  return [cells, row[1], row[2]];
}
const appOf = (r: Row) => String(r[0].a?.[0] ?? "");

const BOX = "shut:";
const cellsHash = (cells: Row[0]) => getRowHash(Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, v[2]])));
/** Two copies of one row: the newer of each cell. */
const newer = (a: Row | undefined, b: Row): Row => {
  if (!a) return b;
  const cells = { ...a[0] };
  for (const [k, x] of Object.entries(b[0])) if (!(cells[k]?.[1] >= x[1])) cells[k] = x;
  return [cells, a[1], cellsHash(cells)];
};
const heldIn = (app: string, its: Rows) => `${app}\n${canon(its)}`;
/** The file's content as the engine takes it, and the rows no key here opens. `had`: the sealed rows by what they hold, for `sealRows` to write again as they are. */
export function openRows<C>(c: C, keys: Keys): { content: C; shut: Rows; had: Rows } {
  const shut: Rows = {}, out: Rows = {}, had: Rows = {};
  let changed = false;
  for (const [id, r] of Object.entries(tables(c).k?.[0] ?? {})) {
    const o = texts(r, (v) => { const b = boxOf(v); if (!b) return v; changed = true; return keys.open(appOf(r), b); });
    if (!o) { shut[id] = r; continue; }
    const its = id.startsWith(BOX) ? tryParse<Rows>(String(o[0].o?.[0]), {}) : { [id]: o };
    if (id.startsWith(BOX)) had[heldIn(appOf(r), its)] = r;
    for (const [n, x] of Object.entries(its)) out[n] = newer(out[n], x);
  }
  return { content: changed ? (withRows(c, out) as C) : c, shut, had };
}
/** What two tabs have set aside, all of it. */
export const bothShut = (a: Rows, b: Rows): Rows => {
  const out = { ...a };
  for (const [id, r] of Object.entries(b)) {
    if (!id.startsWith(BOX)) out[id] = newer(out[id], r);
    else if (JSON.stringify(out[id]) !== JSON.stringify(r)) out[free(out, id)] = r;
  }
  return out;
};
const free = (rows: Rows, id: string): string => (rows[id] ? free(rows, `${id}+`) : id);
/** What a sealed row holds, for a round without its key: a mark of each row it holds, which only somebody who has that very row can tell, and made-up ones up to 16, 32, 64…, so how many isn't told. */
function marks(rows: Rows): string {
  const salt = bytesToHex(randomBytes(8)), its = Object.entries(rows).map(([id, r]) => markOf(salt, id, r)), n = 2 ** Math.max(4, Math.ceil(Math.log2(its.length)));
  return JSON.stringify([salt, ...[...its, ...Array.from({ length: n - its.length }, () => bytesToHex(randomBytes(8)))].sort()]);
}
const markOf = (salt: string, id: string, r: Row) => shaHex(`${salt}:${id}:${r[2]}`, 16);
/** The rows of `c` that a set-aside sealed row holds already, as they are: they came round again readable, and are neither new nor written beside it. */
export function heldShut(c: unknown, shut: Rows): Set<string> {
  const all = Object.values(shut).map((r) => tryParse<string[]>(String(r[0].n?.[0]), [])).filter((x) => x.length);
  return new Set(all.length ? Object.entries(tables(c).k?.[0] ?? {}).filter(([id, r]) => all.some(([salt, ...its]) => its.includes(markOf(salt, id, r)))).map(([id]) => id) : []);
}
function withShut(rows: Rows, shut: Rows): Rows {
  const out = { ...rows };
  for (const [id, r] of Object.entries(shut)) {
    const got = rows[id]?.[0], cells = { ...got, ...r[0] };
    if (got?.rs && !(r[0].rs?.[1] >= got.rs[1])) cells.rs = got.rs;
    out[id] = [cells, r[1], cellsHash(cells)];
  }
  return out;
}
/**
 * The content as the file keeps it: a locked app's rows are one sealed row, which shows neither what they are about nor how many. The ones set aside are put back
 * (a settlement that came in since is newer and stands).
 */
export function sealRows<C>(c: C, keys: Keys, shut: Rows = {}, had: Rows = {}): C {
  const out = withShut(tables(c).k?.[0] ?? {}, shut), by: Record<string, Rows> = {};
  for (const id of heldShut(c, shut)) delete out[id];
  for (const [id, r] of Object.entries(out)) if (!id.startsWith(BOX) && !["o", "w"].some((k) => boxOf(r[0][k]?.[0]))) (by[appOf(r)] ??= {})[id] = r;
  const changed = closeRows(out, by, keys, had);
  return changed || Object.keys(shut).length ? (withRows(c, out) as C) : c;
}
/** Puts one sealed row in `out` for the rows of each app in `by` that is locked. False: there was none. */
function closeRows(out: Rows, by: Record<string, Rows>, keys: Keys, had: Rows): boolean {
  let changed = false;
  for (const [app, its] of Object.entries(by)) {
    const b = keys.seal(app, JSON.stringify(its));
    if (!b && (b === undefined || !keys.stays)) continue;
    changed = true;
    for (const id of Object.keys(its)) delete out[id];
    if (b) out[free(out, BOX + app)] = boxRow(app, its, b, had[heldIn(app, its)]);
    else keys.stays!(app);
  }
  return changed;
}
/** The one row for an app's rows. `was`: the row that holds them already, and stays if today's key sealed it: sealed anew it would be another text, and the file would change at every round. */
function boxRow(app: string, its: Rows, b: { $k?: unknown }, was?: Row): Row {
  if (was && boxOf(was[0].o?.[0])?.$k === b.$k) return was;
  const cells: Row[0] = Object.fromEntries(Object.entries({ a: app, p: app, o: JSON.stringify({ $clash: 1, ...b }), n: marks(its), t: 1 }).map(([k, v]) => [k, [v, "", 0]]));
  return [cells, "", cellsHash(cells)];
}
