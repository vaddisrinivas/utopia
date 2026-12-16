// What a watch and its phone say to each other about an app, and how they join it (ADR 0074, ADR 0069). Pure and small: the same file runs in the watch's quickjs bundle
// (packages/runtime/watch.ts) and on the phone (packages/device/watchsync.ts), so both ends merge the same way. Three parts:
//  1. `mergeData`: a three-way merge down to the cell (a field of a row), so two devices that edited different fields of one row both keep their edit.
//  2. `outbox`: which apps have changes not yet sent; kept in the device's own store, so changes made while unpaired go out when pairing happens, none lost.
//  3. the letters: `sync` (an app's data) and `app` (an app's file in parts, each under a relay letter), and `assemble` to put the parts back.
type Json = unknown;
const isObj = (v: Json): v is Record<string, Json> => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: Json, b: Json) => JSON.stringify(a) === JSON.stringify(b);
const isRows = (v: Json): v is { id: string | number }[] => Array.isArray(v) && v.every((x) => isObj(x) && (typeof x.id === "string" || typeof x.id === "number"));

/** A cell both devices changed to different values: where (list, row id, field...), and each side's value. Both are kept; neither is dropped. */
export type Clash = { path: string[]; mine: Json; theirs: Json };
export type Merged = { data: Record<string, Json>; base: Record<string, Json>; clashes: Clash[] };

/**
 * `base` is what both last agreed on (the merged result of the last exchange, except where they clashed: no one has agreed there); `mine` and `theirs` are the two copies.
 * A cell only one side changed since `base` takes that side's value. Lists of records (each with an `id`) join by id, then cell by cell. A cell both changed
 * stands as `win` says ("mine" on the phone, "theirs" on the watch, so the two end up equal) and the other value is returned in `clashes` for both ends to keep.
 * Keys starting with `$` (a device's own notes, like `$conflicts`) are never joined. No `base` (a first exchange): every cell both have and differ is a clash.
 */
export function mergeData(base: Json, mine: Json, theirs: Json, win: "mine" | "theirs"): Merged {
  const clashes: Clash[] = [];
  const own = (o: Json) => (isObj(o) ? Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith("$"))) : {});
  const go = (b: Json, m: Json, t: Json, at: string[]): [Json, Json] => { // [the value now, what both now agree on]
    if (same(m, t)) return [m, m];
    if (m === undefined || (b !== undefined && same(m, b))) return [t, t]; // only they changed (or this side never had it)
    if (t === undefined && b === undefined) return [m, undefined]; // only mine, new: not agreed until they take it
    if (b !== undefined && same(t, b)) return [m, b]; // only mine changed: they have not seen it yet, so the agreement stays
    if (isObj(m) && isObj(t)) {
      const o: Record<string, Json> = {}, a: Record<string, Json> = {}, bo = isObj(b) ? b : {};
      for (const k of new Set([...Object.keys(m), ...Object.keys(t)])) { const [v, g] = go(bo[k], m[k], t[k], [...at, k]); if (v !== undefined) o[k] = v; if (g !== undefined) a[k] = g; }
      return [o, a];
    }
    if (isRows(m) && isRows(t)) {
      const ms = new Map(m.map((r) => [r.id, r])), ts = new Map(t.map((r) => [r.id, r])), bs = new Map((isRows(b) ? b : []).map((r) => [r.id, r]));
      const o: Json[] = [], a: Json[] = [];
      for (const id of new Set([...ms.keys(), ...ts.keys()])) { const [v, g] = go(bs.get(id), ms.get(id), ts.get(id), [...at, String(id)]); if (v !== undefined) o.push(v); if (g !== undefined) a.push(g); }
      return [o, a];
    }
    clashes.push({ path: at, mine: m, theirs: t });
    const v = win === "mine" ? m : t;
    return [v, v]; // agreed on the winner: both ends end up equal, and the other value waits in the conflicts to be picked
  };
  const [data, agreed] = go(own(base), own(mine), own(theirs), []);
  return { data: data as Record<string, Json>, base: agreed as Record<string, Json>, clashes };
}

type Kv = { get(k: string): string | null; set(k: string, v: string): void };
/** Apps with changes not yet sent, each with a count that grows on every change: `sent(app, n)` clears only the change it sent, a newer one stays. The data itself is not copied here. */
export function outbox(kv: Kv, key = "outbox") {
  const all = (): Record<string, number> => { try { return JSON.parse(kv.get(key) || "{}"); } catch { return {}; } };
  return {
    mark(app: string) { const o = all(); o[app] = (o[app] ?? 0) + 1; kv.set(key, JSON.stringify(o)); },
    pending: (): [string, number][] => Object.entries(all()),
    sent(app: string, n: number) { const o = all(); if (o[app] === n) { delete o[app]; kv.set(key, JSON.stringify(o)); } },
  };
}

/** What fits one relay letter: it is sealed as a JSON string (and a watch's ask is wrapped once more), under the relay's 16 KB of hex; so a letter's text, JSON-escaped, stays under this. */
export const LETTER = 7800, PART = 2500, MAXPARTS = 80;
const fits = (letter: string) => JSON.stringify(letter).length <= LETTER;
/** An app's data as a `sync` letter, or null if it will not fit one letter (it stays on this device; nothing is cut). Keys starting with `$` stay home. */
export function syncLetter(app: string, data: Json): string | null {
  const keep = isObj(data) ? Object.fromEntries(Object.entries(data).filter(([k]) => !k.startsWith("$"))) : {}, s = JSON.stringify({ v: 1, t: "sync", app, data: JSON.stringify(keep) });
  return fits(s) ? s : null;
}
/** A `sync` letter's app and data (a JSON text), or null. */
export function readSync(raw: string): { app: string; data: string } | null {
  try { const m = JSON.parse(raw); return m?.v === 1 && m.t === "sync" && typeof m.app === "string" && m.app.length <= 80 && typeof m.data === "string" ? { app: m.app, data: m.data } : null; } catch { return null; }
}
const sum = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
/** The version of an app file, to tell whether the watch has it. */
export const revOf = sum;
/** `text` as numbered parts of kind `t` ("app": an app file; "data": changes to an app's data), each fitting a letter. Null when it would take more than MAXPARTS. */
function chunk(t: string, id: string, text: string): string[] | null {
  const rev = sum(text), parts: string[] = [], letter = (i: number, part: string) => JSON.stringify({ v: 1, t, id, rev, i, n: MAXPARTS, part });
  for (let i = 0; i < text.length;) {
    let j = Math.min(text.length, i + PART);
    while (j - i > 1 && !fits(letter(parts.length, text.slice(i, j)))) j = i + Math.floor((j - i) * 0.8);
    parts.push(text.slice(i, j));
    i = j;
    if (parts.length > MAXPARTS) return null;
  }
  return parts.map((part, i) => JSON.stringify({ v: 1, t, id, rev, i, n: parts.length, part }));
}
/** An app file (compiled package JSON) as `app` letters; the watch puts them back with `assemble`. */
export const appLetters = (id: string, pkg: string) => chunk("app", id, pkg);

/** Keeps one part of kind `t`; when every part of that version is in (and sums right) returns it whole and clears the parts. Parts stay on this device between drops, so a sender that resends finishes it. */
function gather(kv: Kv, raw: string, t: string): { id: string; rev: string; text: string } | null {
  let m: { id?: unknown; rev?: unknown; i?: unknown; n?: unknown; part?: unknown; v?: unknown; t?: unknown };
  try { m = JSON.parse(raw); } catch { return null; }
  if (m.v !== 1 || m.t !== t || typeof m.id !== "string" || typeof m.rev !== "string" || typeof m.part !== "string" || !Number.isInteger(m.i) || !Number.isInteger(m.n) || (m.n as number) < 1 || (m.n as number) > MAXPARTS || (m.i as number) < 0 || (m.i as number) >= (m.n as number)) return null;
  const at = `part:${t}:${m.id}:${m.rev}:`;
  kv.set(at + m.i, m.part);
  const parts = Array.from({ length: m.n as number }, (_, i) => kv.get(at + i));
  if (parts.some((p) => !p)) return null;
  const text = parts.join("");
  for (let i = 0; i < (m.n as number); i++) kv.set(at + i, "");
  return sum(text) === m.rev ? { id: m.id, rev: m.rev, text } : null;
}
/** Takes in one `app` letter; when the last part comes, keeps the file as `pkg:<id>` and returns the id. */
export function assemble(kv: Kv, raw: string): string | null {
  const g = gather(kv, raw, "app");
  if (!g) return null;
  kv.set(`pkg:${g.id}`, g.text);
  return g.id;
}

// --- data too big for one letter: the changed cells only, in parts, acknowledged; resent until acknowledged ---
/** A value with keys sorted and rows ordered by id, so two devices that agree print the same text (the agreement's fingerprint). */
const canon = (v: Json): string => JSON.stringify(v, (_k, x) => (isRows(x) ? [...x].sort((a, b) => String(a.id).localeCompare(String(b.id))) : isObj(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
const strip = (o: Json) => (isObj(o) ? Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith("$"))) : {});
/** A change: the path (a key, a row's id, a field...) and the new value; no value means deleted. */
export type Patch = [string[], Json?][];
/** What `data` changed since `base`, cell by cell (lists of records by id). */
export function diff(base: Json, data: Json, at: string[] = [], out: Patch = []): Patch {
  if (same(base, data)) return out;
  if (isObj(base) && isObj(data)) for (const k of new Set([...Object.keys(base), ...Object.keys(data)])) diff(base[k], data[k], [...at, k], out);
  else if (isRows(base) && isRows(data)) {
    const b = new Map(base.map((r) => [String(r.id), r])), d = new Map(data.map((r) => [String(r.id), r]));
    for (const id of new Set([...b.keys(), ...d.keys()])) diff(b.get(id), d.get(id), [...at, id], out);
  } else out.push(data === undefined ? [at] : [at, data]);
  return out;
}
const put = (n: Json, path: string[], v: Json): Json => {
  if (!path.length) return v;
  const [k, ...rest] = path;
  if (Array.isArray(n)) {
    const i = n.findIndex((r) => isObj(r) && String(r.id) === k), next = put(i < 0 ? undefined : n[i], rest, v);
    return i < 0 ? (next === undefined ? n : [...n, next]) : next === undefined ? n.filter((_, j) => j !== i) : n.map((r, j) => (j === i ? next : r));
  }
  if (n === undefined && rest.length) return undefined; // a change inside what this side lacks cannot be placed (the fingerprint check stops this before)
  const o = isObj(n) ? n : {}, next = put(o[k], rest, v);
  return next === undefined ? Object.fromEntries(Object.entries(o).filter(([x]) => x !== k)) : { ...o, [k]: next };
};
/** `base` with the changes made. */
export const patched = (base: Json, patch: Patch): Json => patch.reduce((b, [path, v]) => put(b, path, v), base);

type Q = ReturnType<typeof outbox>;
/**
 * What to send for an app: one `sync` letter when its data fits, else the cells changed since `base` (what both agreed) as `data` parts, and a record that an answer is awaited.
 * `base` null, or a receiver that said its agreement differs (`full:<app>`), sends everything. `n` is the outbox count being sent: cleared only by the receiver's ack.
 */
export function outLetters(kv: Kv, app: string, data: Json, base: Json, n: number): string[] {
  const one = syncLetter(app, data);
  if (one) return [one];
  const keep = strip(data), full = base == null || kv.get(`full:${app}`) === "1";
  const text = JSON.stringify({ bh: full ? "" : sum(canon(strip(base))), patch: full ? [[[], keep]] : diff(strip(base), keep) });
  const parts = chunk("data", app, text);
  if (parts) kv.set(`await:${app}`, JSON.stringify({ rev: sum(text), n }));
  return parts ?? [];
}
/** The receiver's answer to those parts: all in and joined (`ok`), or its agreement differs, so send everything next time. */
export function acked(kv: Kv, q: Q, raw: string): boolean {
  let m: { v?: unknown; t?: unknown; id?: unknown; rev?: unknown; ok?: unknown };
  try { m = JSON.parse(raw); } catch { return false; }
  if (m.v !== 1 || m.t !== "ack" || typeof m.id !== "string") return false;
  const a = JSON.parse(kv.get(`await:${m.id}`) || "null") as { rev: string; n: number } | null;
  if (!a || a.rev !== m.rev) return true;
  kv.set(`await:${m.id}`, "");
  if (m.ok) { q.sent(m.id, a.n); kv.set(`full:${m.id}`, ""); } else kv.set(`full:${m.id}`, "1");
  return true;
}
/** One `data` part in. When the last arrives: the sender's data as this side's agreement plus their changes (`theirs`, null if already joined or the agreement differs), and the ack letter to send back. */
export function takeData(kv: Kv, raw: string, base: Json): { app: string; theirs: string | null; ack: string } | null {
  const g = gather(kv, raw, "data");
  if (!g) return null;
  const ack = (ok: boolean) => JSON.stringify({ v: 1, t: "ack", id: g.id, rev: g.rev, ok });
  if (kv.get(`applied:${g.id}`) === g.rev) return { app: g.id, theirs: null, ack: ack(true) }; // a resend of what is joined already
  const { bh, patch } = JSON.parse(g.text) as { bh: string; patch: Patch };
  if (bh && bh !== sum(canon(strip(base)))) return { app: g.id, theirs: null, ack: ack(false) };
  kv.set(`applied:${g.id}`, g.rev);
  return { app: g.id, theirs: JSON.stringify(patched(strip(base), patch)), ack: ack(true) };
}
/** Whether joining took a whole table away from what this side had (a list emptied, a key gone): the caller keeps a copy first, so it can be restored. */
export const wipes = (before: Json, after: Json) => Object.entries(strip(before)).some(([k, v]) => (Array.isArray(v) ? v.length > 0 : isObj(v) && Object.keys(v).length > 0) && (strip(after)[k] === undefined || (Array.isArray(strip(after)[k]) && (strip(after)[k] as unknown[]).length === 0)));
/** What to tell a person about an app's data: "" once everything is sent, else that parts are in flight or that it has not gone yet. */
export const syncStatus = (kv: Kv, q: Q, app: string) => (!q.pending().some(([a]) => a === app) ? "" : kv.get(`await:${app}`) ? "Syncing…" : "Not synced yet");
