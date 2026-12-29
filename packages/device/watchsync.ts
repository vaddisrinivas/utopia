// The phone's end of a watch's own data (ADR 0074, ADR 0069; the watch's is packages/runtime/watch.ts): the watch keeps its own copy of each app it carries and
// sends the whole app's data as a `sync` letter when it changes; the phone joins it into its own copy cell by cell (watchSync.ts: both devices' edits stay, a field both
// changed keeps the phone's value here and the watch's own is kept as an open conflict, so the library's conflict screen settles it) and sends its own copy back.
// Which apps a watch carries: the apps that say `targets.devices` has "watch", delivered once per version as `app` letters. Pure, with the device's store passed in.
import { acked, appLetters, heard, known, late, mergeData, numbered, outLetters, outbox, revOf, strip, takeData, wipes, type Clash } from "@utopia/runtime/watchSync";
import { noted, type Conflict } from "@utopia/runtime/session/crdt";
import { restoreDemo, withoutDemo } from "@utopia/runtime/demoData";
import { isObj } from "@utopia/util/obj";
import { tryParse } from "@utopia/util/json";

type Json = unknown;
type Obj = Record<string, Json>;
export type Io = {
  /** The app's data on this phone (undefined: none, or a locked app: nothing here reads a sealed app). */
  data(app: string): Obj | undefined;
  /** Whether the app is installed here; one with no data yet reads as undefined above, like one that is gone. */
  has?(app: string): boolean;
  /** False: this device couldn't store it. */
  save(app: string, data: Obj): boolean | void;
  /** The phone's own small store (localStorage). */
  get(k: string): string | null;
  set(k: string, v: string): void;
  /** Keeps a copy of the app before a whole table is taken away by the watch (library.keep: the app's history, restorable). */
  backup(app: string): void;
  /** Both versions of a cell the two devices changed (library.keepBoth): `found` are the open conflicts as the library lists them. */
  keep(found: Conflict[]): void;
};
const SCREEN = ["view", "ui", "draft", "stats"];
const baseKey = (app: string) => `utopia:watchBase:${app}`;
/** What the two last agreed on, sample rows out (one kept from before this rule would read as deleted). */
const baseOf = (io: Io, app: string) => { const b = JSON.parse(io.get(baseKey(app)) || "null") as Obj | null; return b && withoutDemo(b as never) as Obj; };

const readable = (io: Io, app: string) => { const d = io.data(app); return d?.$locked ? undefined : d; }; // a shut app reads as {$locked}: that is not its data

/** An app's data from the watch (the text of its `sync` letter), joined into the phone's. Returns whether the watch should hear the phone's copy back (the phone has something it lacks). */
export const fromWatch = (io: Io, app: string, text: string, now = Date.now()): boolean => join(io, app, text, now) === true;
/** The same; null when this phone couldn't store it. */
function join(io: Io, app: string, text: string, now = Date.now()): boolean | null {
  const all = readable(io, app), mine = all && withoutDemo(all as never) as Obj; // sample rows stay on the phone (ADR 0077): neither sent nor taken back
  let theirs: Json;
  try { theirs = JSON.parse(text); } catch { return false; }
  if (!all || !mine) return io.data(app) || io.has?.(app) ? null : false; // locked, or nothing in it yet: later; no longer on this phone: nothing to wait for
  if (!isObj(theirs) || late(io, app, theirs)) return false;
  theirs = withoutDemo(theirs as never) as Obj;
  const base = baseOf(io, app), r = mergeData(known(io, app, theirs, base), mine, theirs as Obj, "mine");
  if (wipes(mine, r.data)) io.backup(app);
  const next: Obj = { ...Object.fromEntries(Object.entries(mine).filter(([k]) => k.startsWith("$"))), ...r.data };
  if (JSON.stringify(next) !== JSON.stringify(mine) && io.save(app, restoreDemo(next as never, all as never) as Obj) === false) return null;
  const found = [...r.clashes, ...fromIts(io, app, (theirs as Obj).$conflicts, r.clashes)].filter((c) => !SCREEN.includes(c.path[0]!)); // the screen's own state is nobody's edit
  if (found.length) io.keep(found.flatMap((c) => conflict(app, c, now, next)));
  io.set(baseKey(app), JSON.stringify(r.base)); // agreed only once all of it is stored: a clash not kept is found again
  heard(io, app, theirs, base, r.base);
  return JSON.stringify(r.data) !== JSON.stringify(strip(theirs));
}

/** The clashes only the watch saw (it heard the phone first), told from the phone's side; not one twice, nor one both sides found. */
function fromIts(io: Io, app: string, list: Json, here: Clash[]): Clash[] {
  const key = `utopia:watchClash:${app}`, kept = tryParse<unknown>(io.get(key), null), was = (k: string) => (isObj(kept) && Array.isArray(kept[k]) ? (kept[k] as string[]) : []), name = (c: Clash) => JSON.stringify([c.path, c.mine, c.theirs]);
  const its = (Array.isArray(list) ? list : []).filter((c): c is Clash => isObj(c) && Array.isArray(c.path)), told = its.map((c) => JSON.stringify(c)), own = [...was("own"), ...here.map(name)];
  const out = its.filter((_, i) => !was("told").includes(told[i]!)).map((c): Clash => ({ path: c.path.map(String), mine: c.theirs, theirs: c.mine })).filter((c) => { const i = own.indexOf(name(c)); if (i >= 0) own.splice(i, 1); return i < 0; });
  if (told.length || here.length || was("own").length) io.set(key, JSON.stringify({ told, own: here.map(name).filter((n) => own.includes(n)) }));
  return out;
}
/** A clash as open conflicts: the phone's value stands (`keep`), the watch's is `other`, at the cell's path as the library names it (app/list/id/field), or at each cell of a record one side deleted. */
function conflict(app: string, c: Clash, now: number, data: Obj): Conflict[] {
  let x: Json = data;
  const at = ["data", app, ...c.path.map((k) => { const row = Array.isArray(x) ? (x.find((r) => isObj(r) && String(r.id) === k) as Obj | undefined) ?? { id: k } : undefined; x = row ?? (isObj(x) ? x[k] : undefined); return row ? [row.id] : k; })];
  return noted({ app, path: [app, ...c.path].join("/"), other: c.theirs, keep: c.mine, gone: c.theirs === undefined, ...(c.mine === undefined && { keepGone: true }), at: now }, at);
}

/** What to send the watch for an app (n: the outbox count being sent): null when there is no data, else the letters (one `sync` letter, or `data` parts when it is too big) and whether an ack must clear them. */
export function toWatch(io: Io, app: string, n: number): { big: boolean; letters: string[] } | null {
  const all = readable(io, app);
  if (!all) return null;
  const base = baseOf(io, app), letters = outLetters(io, app, numbered(io, app, withoutDemo(all as never), base), base, n);
  return { big: letters.length > 0 && !letters[0].includes('"t":"sync"'), letters };
}

/** A `data` part or an `ack` from the watch. A whole set of parts is joined like a `sync` letter; returns the ack to send back and whether the watch should hear the phone's copy. */
export function fromParts(io: Io, q: ReturnType<typeof outbox>, raw: string): { ack?: string; reply: boolean } | null {
  if (acked(io, q, raw)) return { reply: false };
  let id = "";
  try { id = String(JSON.parse(raw).id); } catch { return null; }
  if (io.data(id)?.$locked) return null; // not taken and not acknowledged: the watch sends it again
  let reply: boolean | null = false;
  const t = takeData(io, raw, JSON.parse(io.get(baseKey(id)) || "null"), (theirs) => (reply = join(io, id, theirs)) !== null);
  return t && { ack: t.ack, reply: !!reply };
}

/** The app files the watch has not got yet: `[id, rev, letters]`, for each app listed (its file as JSON) that fits a wrist (a few dozen letters). `sent` is what was delivered, by app. */
export function toDeliver(sent: Record<string, string>, apps: { id: string; file: string }[]): [string, string, string[]][] {
  return apps.filter((a) => sent[a.id] !== revOf(a.file)).flatMap((a) => { const l = appLetters(a.id, a.file); return l ? [[a.id, revOf(a.file), l] as [string, string, string[]]] : []; });
}
