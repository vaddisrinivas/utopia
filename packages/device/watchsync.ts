// The phone's end of a watch's own data (ADR 0074, ADR 0069; the watch's is packages/runtime/watch.ts): the watch keeps its own copy of each app it carries and
// sends the whole app's data as a `sync` letter when it changes; the phone joins it into its own copy cell by cell (watchSync.ts: both devices' edits stay, a field both
// changed keeps the phone's value here and the watch's own is kept as an open conflict, so the library's conflict screen settles it) and sends its own copy back.
// Which apps a watch carries: the apps that say `targets.devices` has "watch", delivered once per version as `app` letters. Pure, with the device's store passed in.
import { acked, appLetters, mergeData, outLetters, outbox, revOf, takeData, wipes, type Clash } from "@utopia/runtime/watchSync";
import type { Conflict } from "@utopia/runtime/session/crdt";

type Json = unknown;
type Obj = Record<string, Json>;
const isObj = (v: Json): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
export type Io = {
  /** The app's data on this phone (undefined: none, or a locked app: nothing here reads a sealed app). */
  data(app: string): Obj | undefined;
  save(app: string, data: Obj): void;
  /** The phone's own small store (localStorage). */
  get(k: string): string | null;
  set(k: string, v: string): void;
  /** Keeps a copy of the app before a whole table is taken away by the watch (library.keep: the app's history, restorable). */
  backup(app: string): void;
  /** Both versions of a cell the two devices changed (library.keepBoth): `found` are the open conflicts as the library lists them. */
  keep(found: Conflict[]): void;
};
const baseKey = (app: string) => `utopia:watchBase:${app}`;
const own = (o: Obj) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith("$")));

/** An app's data from the watch (the text of its `sync` letter), joined into the phone's. Returns whether the watch should hear the phone's copy back (the phone has something it lacks). */
export function fromWatch(io: Io, app: string, text: string, now = Date.now()): boolean {
  const mine = io.data(app);
  let theirs: Json;
  try { theirs = JSON.parse(text); } catch { return false; }
  if (!mine || !isObj(theirs)) return false;
  const r = mergeData(JSON.parse(io.get(baseKey(app)) || "null"), mine, theirs, "mine");
  io.set(baseKey(app), JSON.stringify(r.base));
  if (wipes(mine, r.data)) io.backup(app);
  const next: Obj = { ...Object.fromEntries(Object.entries(mine).filter(([k]) => k.startsWith("$"))), ...r.data };
  if (JSON.stringify(next) !== JSON.stringify(mine)) io.save(app, next);
  if (r.clashes.length) io.keep(r.clashes.map((c) => conflict(app, c, now)));
  return JSON.stringify(r.data) !== JSON.stringify(own(theirs));
}

/** A clash as an open conflict: the phone's value stands (`keep`), the watch's is `other`, at the cell's path as the library names it (app/list/id/field). */
const conflict = (app: string, c: Clash, now: number): Conflict => ({ app, path: [app, ...c.path].join("/"), other: c.theirs, keep: c.mine, gone: c.theirs === undefined, at: now });

/** What to send the watch for an app (n: the outbox count being sent): null when there is no data, else the letters (one `sync` letter, or `data` parts when it is too big) and whether an ack must clear them. */
export function toWatch(io: Io, app: string, n: number): { big: boolean; letters: string[] } | null {
  const d = io.data(app);
  if (!d) return null;
  const letters = outLetters(io, app, d, JSON.parse(io.get(baseKey(app)) || "null"), n);
  return { big: letters.length > 0 && !letters[0].includes('"t":"sync"'), letters };
}

/** A `data` part or an `ack` from the watch. A whole set of parts is joined like a `sync` letter; returns the ack to send back and whether the watch should hear the phone's copy. */
export function fromParts(io: Io, q: ReturnType<typeof outbox>, raw: string): { ack?: string; reply: boolean } | null {
  if (acked(io, q, raw)) return { reply: false };
  let id = "";
  try { id = String(JSON.parse(raw).id); } catch { return null; }
  const t = takeData(io, raw, JSON.parse(io.get(baseKey(id)) || "null"));
  if (!t) return null;
  return { ack: t.ack, reply: t.theirs ? fromWatch(io, t.app, t.theirs) : false };
}

/** The app files the watch has not got yet: `[id, rev, letters]`, for each app listed (its file as JSON) that fits a wrist (a few dozen letters). `sent` is what was delivered, by app. */
export function toDeliver(sent: Record<string, string>, apps: { id: string; file: string }[]): [string, string, string[]][] {
  return apps.filter((a) => sent[a.id] !== revOf(a.file)).flatMap((a) => { const l = appLetters(a.id, a.file); return l ? [[a.id, revOf(a.file), l] as [string, string, string[]]] : []; });
}
