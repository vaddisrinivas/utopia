import { isObj } from "@utopia/util/obj";
import { newId } from "@utopia/util/id";
import { same, tryParse } from "@utopia/util/json";
import { djb2xor, x31 } from "@utopia/util/strhash";
import { plain } from "./session/counted";
import { byId, diff, patched, type Patch } from "@utopia/util/oplog";
// What a watch and its phone say to each other about an app, and how they join it (ADR 0074, ADR 0069). Pure and small: the same file runs in the watch's quickjs bundle
// (packages/runtime/watch.ts) and on the phone (packages/device/watchsync.ts), so both ends merge the same way. Three parts:
//  1. `mergeData`: a three-way merge down to the cell (a field of a row), so two devices that edited different fields of one row both keep their edit.
//  2. `outbox`: which apps have changes not yet sent; kept in the device's own store, so changes made while unpaired go out when pairing happens, none lost.
//  3. the letters: `sync` (an app's data) and `app` (an app's file in parts, each under a relay letter), and `assemble` to put the parts back.
type Json = unknown;
/** An app's data without the device's own notes. */
export const strip = (o: Json, ...also: string[]): Record<string, Json> => (isObj(o) ? Object.fromEntries(Object.entries(plain(o)).filter(([k]) => !k.startsWith("$") || also.includes(k))) : {});
/** What goes to the other side: with the clashes only the watch saw (`$conflicts`), so the phone can show them, and its number (`$sent`). */
const sent = (o: Json) => strip(o, "$conflicts", "$sent");
const isRows = (v: Json): v is { id: string | number }[] => Array.isArray(v) && v.every((x) => isObj(x) && (typeof x.id === "string" || typeof x.id === "number"));

/** A cell both devices changed to different values: where (list, row id, field...), and each side's value. Both are kept; neither is dropped. */
export type Clash = { path: string[]; mine: Json; theirs: Json };
export type Merged = { data: Record<string, Json>; base: Record<string, Json>; clashes: Clash[] };

/**
 * `base` is what both last agreed on (the merged result of the last exchange, except where they clashed: no one has agreed there); `mine` and `theirs` are the two copies.
 * A cell only one side changed since `base` takes that side's value. Lists of records (each with its own `id`) join by id, then cell by cell. A cell both changed
 * stands as `win` says ("mine" on the phone, "theirs" on the watch, so the two end up equal) and the other value is returned in `clashes` for both ends to keep.
 * Keys starting with `$` (a device's own notes, like `$conflicts`) are never joined. No `base` (a first exchange): every cell both have and differ is a clash.
 */
export function mergeData(base: Json, mine: Json, theirs: Json, win: "mine" | "theirs"): Merged {
  const clashes: Clash[] = [];
  const go = (b: Json, m: Json, t: Json, at: string[]): [Json, Json] => { // [the value now, what both now agree on]
    if (same(m, t)) return [m, m];
    if (b !== undefined && (m === undefined) !== (t === undefined) && !same(m ?? t, b)) { // deleted on one end, edited on the other: the edit stays on both, the delete is returned
      clashes.push({ path: at, mine: m, theirs: t });
      return [m ?? t, b]; // not agreed until both hold it, or the deleter's next letter would read as a fresh delete
    }
    if (m === undefined && b !== undefined && same(t, b)) return [m, b]; // deleted here, untouched there: it stays deleted, and they have not seen it yet
    if (m === undefined || (b !== undefined && same(m, b))) return [t, t]; // only they changed (or this side never had it)
    if (t === undefined && b === undefined) return [m, undefined]; // only mine, new: not agreed until they take it
    if (b !== undefined && same(t, b)) return [m, b]; // only mine changed: they have not seen it yet, so the agreement stays
    if (isObj(m) && isObj(t)) {
      const o: Record<string, Json> = {}, a: Record<string, Json> = {}, bo = isObj(b) ? b : {};
      for (const k of new Set([...Object.keys(m), ...Object.keys(t)])) { const [v, g] = go(bo[k], m[k], t[k], [...at, k]); if (v !== undefined) o[k] = v; if (g !== undefined) a[k] = g; }
      return [o, a];
    }
    if (isRows(m) && isRows(t) && byId(m) && byId(t) && (!isRows(b) || byId(b))) { // a list repeating an id is one value, as in oplog: joining by id would drop rows
      const ms = new Map(m.map((r) => [r.id, r])), ts = new Map(t.map((r) => [r.id, r])), bs = new Map((isRows(b) ? b : []).map((r) => [r.id, r]));
      const o: Json[] = [], a: Json[] = [];
      for (const id of new Set([...ms.keys(), ...ts.keys()])) { const [v, g] = go(bs.get(id), ms.get(id), ts.get(id), [...at, String(id)]); if (v !== undefined) o.push(v); if (g !== undefined) a.push(g); }
      return [o, a];
    }
    clashes.push({ path: at, mine: m, theirs: t });
    const v = win === "mine" ? m : t;
    return [v, v]; // agreed on the winner: both ends end up equal, and the other value waits in the conflicts to be picked
  };
  const [data, agreed] = go(strip(base), strip(mine), strip(theirs), []);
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

// Every letter goes over the link and through the relay, and no order is promised between the two; letters also cross. So each says who wrote it, its number, and the last number
// it has taken of each other side (`$sent`), inside the data, where the native sides look at nothing.
type Seen = Record<string, number>;
type Sent = [who: string, n: number, seen: Seen];
const sentOf = (o: Json) => (isObj(o) && Array.isArray(o.$sent) && typeof o.$sent[0] === "string" && typeof o.$sent[1] === "number" ? (o.$sent as Sent) : undefined);
const note = <T,>(kv: Kv, key: string, none: T) => tryParse<T | null>(kv.get(key), null) ?? none;
const seenBy = (kv: Kv, app: string) => note<Seen>(kv, `heard:${app}`, {});
/** What each letter on its way says that both had not agreed on: [its number, the cells]. */
type Way = [n: number, cells: Patch][];
const way = (kv: Kv, app: string) => note<Way>(kv, `way:${app}`, []);
/** This side's name in its letters about an app. */
const me = (kv: Kv, app: string) => note<[Sent] | null>(kv, `stamp:${app}`, null)?.[0][0] ?? "";
/** The data with its number: a new one when it changed since the last letter, the same for a resend (or its parts would never add up). Never under the clock, so a store put back from a copy goes on. */
export function numbered(kv: Kv, app: string, data: Json, base: Json): Record<string, Json> {
  const text = JSON.stringify(sent(data)), what = `${sum(text)} ${x31(text)}`, was = note<[Sent, string] | null>(kv, `stamp:${app}`, null);
  const its: Sent = was?.[1] === what ? was[0] : [was?.[0][0] ?? newId(6), Math.max((was?.[0][1] ?? 0) + 1, Date.now()), seenBy(kv, app)];
  if (its !== was?.[0]) {
    kv.set(`stamp:${app}`, JSON.stringify([its, what]));
    if (base != null) kv.set(`way:${app}`, JSON.stringify([...way(kv, app), [its[1], diff(strip(base), strip(data))]].slice(-20)));
  }
  return { ...(data as Record<string, Json>), $sent: its };
}
/** Whether this side has taken this letter, or a newer one of the same sender: all of the data is in each, so there is nothing in it to take. One without a number (an older version) is never late. */
export function late(kv: Kv, app: string, its: Json): boolean { const s = sentOf(its); return !!s && s[1] <= (seenBy(kv, app)[s[0]] ?? 0); }
/** What both agreed on, with what the sender of this letter had taken of this side by then: a value they still have from here is no change of theirs. */
export function known(kv: Kv, app: string, its: Json, base: Json): Json {
  const n = sentOf(its)?.[2]?.[me(kv, app)], cells = way(kv, app).find((w) => w[0] === n)?.[1];
  return base != null && cells ? patched(strip(base), cells) : base;
}
/** Notes a letter as taken, only once what it brought is stored: both agreed on `base` before it and agree on `now`. What a letter on its way says of a cell settled since is over. */
export function heard(kv: Kv, app: string, its: Json, base: Json, now: Json) {
  const s = sentOf(its);
  if (!s) return;
  const n = s[2]?.[me(kv, app)] ?? 0, was = strip(known(kv, app, its, base)), moved = diff(was, strip(now)).map(([p]) => p);
  const overMoved = (p: string[]) => moved.some((m) => m.every((k, i) => i >= p.length || k === p[i]));
  const left = way(kv, app).filter((w) => w[0] > n).map(([k, cells]) => [k, diff(was, strip(patched(strip(base), cells))).filter(([p]) => !overMoved(p))]);
  kv.set(`heard:${app}`, JSON.stringify({ ...seenBy(kv, app), [s[0]]: s[1] }));
  kv.set(`way:${app}`, JSON.stringify(left));
}
/** Of two letters that wait, the one to keep: the last to come, but for an older one of the same sender. */
export function newer(was: string | null, now: string): string { const a = sentOf(tryParse<Json>(was, null)), b = sentOf(tryParse<Json>(now, null)); return a && b && a[0] === b[0] && a[1] > b[1] ? was! : now; }

/** What fits one relay letter: it is sealed as a JSON string (and a watch's ask is wrapped once more), under the relay's 16 KB of hex; so a letter's text, JSON-escaped, stays under this. */
export const LETTER = 7800, PART = 2500, MAXPARTS = 80;
const fits = (letter: string) => JSON.stringify(letter).length <= LETTER;
/** An app's data as a `sync` letter, or null if it will not fit one letter (it stays on this device; nothing is cut). Keys starting with `$` stay home, but for a watch's clashes. */
export function syncLetter(app: string, data: Json): string | null {
  const keep = sent(data), s = JSON.stringify({ v: 1, t: "sync", app, data: JSON.stringify(keep) });
  return fits(s) ? s : null;
}
/** A `sync` letter's app and data (a JSON text), or null. */
export function readSync(raw: string): { app: string; data: string } | null {
  try { const m = JSON.parse(raw); return m?.v === 1 && m.t === "sync" && typeof m.app === "string" && m.app.length <= 80 && typeof m.data === "string" ? { app: m.app, data: m.data } : null; } catch { return null; }
}
const sum = djb2xor;
/** The version of an app file, to tell whether the watch has it. */
export const revOf = sum;
/** `text` as numbered parts of kind `t` ("app": an app file; "data": changes to an app's data), each fitting a letter. Null when it would take more than MAXPARTS. */
function chunk(t: string, id: string, text: string): string[] | null {
  const rev = sum(text), parts: string[] = [], letter = (i: number, part: string) => JSON.stringify({ v: 1, t, id, rev, i, n: MAXPARTS, part });
  for (let i = 0; i < text.length;) {
    let j = Math.min(text.length, i + PART);
    while (j - i > 1 && !fits(letter(parts.length, text.slice(i, j)))) j = i + Math.floor((j - i) * 0.8);
    if (j - i > 1 && j < text.length && /[\uD800-\uDBFF]/.test(text[j - 1])) j--; // never between the halves of an emoji: a store that keeps UTF-8 loses them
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
const canonRows = (v: Json): string => JSON.stringify(v, (_k, x) => (isRows(x) ? [...x].sort((a, b) => String(a.id).localeCompare(String(b.id))) : isObj(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
export { diff, patched, type Patch };

type Q = ReturnType<typeof outbox>;
/**
 * What to send for an app: one `sync` letter when its data fits, else the cells changed since `base` (what both agreed) as `data` parts, and a record that an answer is awaited.
 * `base` null, or a receiver that said its agreement differs (`full:<app>`), sends everything. `n` is the outbox count being sent: cleared only by the receiver's ack.
 */
export function outLetters(kv: Kv, app: string, data: Json, base: Json, n: number): string[] {
  const one = syncLetter(app, data);
  if (one) return [one];
  const keep = sent(data), full = base == null || kv.get(`full:${app}`) === "1";
  const text = JSON.stringify({ bh: full ? "" : sum(canonRows(strip(base))), patch: full ? [[[], keep]] : diff(strip(base), keep) });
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
/** One `data` part in. When the last arrives: the sender's data as this side's agreement plus their changes (`theirs`, null if already joined or the agreement differs), and the ack letter to send back.
 *  `store` puts it away: only then is it noted as joined and acknowledged. When it can't (false) nothing is returned, and the sender sends it again. */
export function takeData(kv: Kv, raw: string, base: Json, store: (theirs: string) => boolean = () => true): { app: string; theirs: string | null; ack: string } | null {
  const g = gather(kv, raw, "data");
  if (!g) return null;
  const ack = (ok: boolean) => JSON.stringify({ v: 1, t: "ack", id: g.id, rev: g.rev, ok });
  if (kv.get(`applied:${g.id}`) === g.rev) return { app: g.id, theirs: null, ack: ack(true) }; // a resend of what is joined already
  const { bh, patch } = JSON.parse(g.text) as { bh: string; patch: Patch };
  if (bh && bh !== sum(canonRows(strip(base)))) return { app: g.id, theirs: null, ack: ack(false) };
  const theirs = JSON.stringify(patched(strip(base), patch));
  if (!store(theirs)) return null;
  kv.set(`applied:${g.id}`, g.rev);
  return { app: g.id, theirs, ack: ack(true) };
}
/** Whether joining took a whole table away from what this side had (a list emptied, a key gone): the caller keeps a copy first, so it can be restored. */
export const wipes = (before: Json, after: Json) => Object.entries(strip(before)).some(([k, v]) => (Array.isArray(v) ? v.length > 0 : isObj(v) && Object.keys(v).length > 0) && (strip(after)[k] === undefined || (Array.isArray(strip(after)[k]) && (strip(after)[k] as unknown[]).length === 0)));
/** What to tell a person about an app's data: "" once everything is sent, else that parts are in flight or that it has not gone yet. */
export const syncStatus = (kv: Kv, q: Q, app: string) => (!q.pending().some(([a]) => a === app) ? "" : kv.get(`await:${app}`) ? "Syncing…" : "Not synced yet");
