import { newId } from "@utopia/util/id";
import { localDay } from "@utopia/util/date";
import { Platform } from "react-native";
import { setLibrary } from "@utopia/util/libraryPort";
import { parseJson, tryParse } from "@utopia/util/json";
import { emitRemoved } from "@utopia/util/removed";
import { makeRequests, Request } from "@utopia/sync/requests";
import { type Lock, dropParked, forgetLock, isLocked, isSealed, newLock, parkLock, sealWith, snapLocks, takeLocks, toStore, unlock, unparkLock, unseal, view } from "@utopia/sync/applock";
import type { JsonObject } from "@utopia/a2ui";
import type { Listing } from "@utopia/runtime/package";
import { asksAny, asksMore, catalogFile, extraAsks, parsePackage, type UtopiaMeta, type UtopiaPackage } from "@utopia/runtime/package";
import { forget, workspaces } from "@utopia/runtime/perms";
import { pinCreds } from "@utopia/runtime/connectors";
import { admit, follows, keyOf, learn, rev, ring, stolen, verify, type Ring, type Signed, type Signature } from "@utopia/spec/sign";
import { filesIn, homeFolders, putFiles, syncFolder, type Snapshot } from "@utopia/sync/folder";
import { openFolder } from "@utopia/sync/store";
import { homeStore } from "@utopia/sync/sealed";
import { log } from "@utopia/net/log";
import { onChanged, saveFailed } from "@utopia/sync/storage";
import * as status from "@utopia/sync/syncStatus";
import { secret, setSecret } from "@utopia/net/secrets";
import { client } from "@utopia/ai/ai";
import { newCode, space, space2, syncCrdt, type Io } from "@utopia/runtime/session/sync";
import { apply as applyKeys, follow, passRoots, passSigner } from "@utopia/sync/devicesync";
import { spend } from "@utopia/runtime/session/invite";
import * as crdt from "@utopia/runtime/session/crdt";
import { UserError, w } from "@utopia/util/say";
import type { Conflict } from "@utopia/runtime/session/crdt";
import type { MergeableStore } from "tinybase";
import { appAllowed, limit } from "@utopia/net/build";
import { routeList, type Route } from "@utopia/sync/routes";
import { climbRace as climb } from "@utopia/sync/net/race";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { isNostr, nostrIo } from "@utopia/sync/nostrRoute";
import { setNostrIo } from "@utopia/runtime/session/nostrPort";
import { googleIo } from "@utopia/sync/google";
import { blobKey, blobName, putBlobs } from "@utopia/sync/blobs";
import { BACKUP_KEY, confirmSynced } from "@utopia/spec/src/migrate";
import { deviceName } from "@utopia/runtime/descriptor";
import type { Members, Role } from "@utopia/runtime/session/session";
import { close, Closed, handOver, joinShare, newShare, passes, passOf, roleOf, sessionId, rotate, slice, syncShare, within, type Asks, type Share as LiveShare, type Slice } from "@utopia/runtime/session/shared";
import { alive, type Source } from "./attention";
import { z } from "zod";
import { tally } from "./tally";
import { sourceAllowed } from "@utopia/net/egress";
import { inLog } from "@utopia/sync/transparency";
import { parseText } from "@utopia/blocks/yaml";

import { blobHome, kept, named, sweep } from "./mediaStore";
import { netFetch } from "@utopia/net/fetch";
import * as tokens from "@utopia/spec/tokens";
import { ls } from "@utopia/util/store";
const fetch = netFetch("shell");
/** Everything device-side: the local library (localStorage on every platform; on the web big keys sit in IndexedDB behind it, see storage.ts), files, links, native ops. */
/** Settings that sync with the library: the language and its digit style (strings/index.ts LANG_KEY, DIGITS_KEY: literals here, this data layer doesn't import the shell). */
const PREFS = ["utopia:lang", "utopia:digits", "utopia:calendar", "utopia:look", "utopia:config"]; // the language and the look follow you to every device
export const read = <T,>(k: string, fallback: T): T => {
  let raw: string | null = null;
  try { raw = ls().getItem(k); } catch { return fallback; } // no storage (a worker, a test): the default
  if (raw == null) return fallback; // a missing key is the common case; JSON.parse("") would throw, and building 2000 errors at start-up cost 1.5 s (PERF1)
  try {
    return JSON.parse(raw) as T;
  } catch {
    quarantine(k, raw);
    return fallback;
  }
};
const BAD = "utopia:bad:";
/** A key that no longer parses: its raw text is kept under utopia:bad:<key> (the next save of the key would overwrite it) so it can be exported or put back; the app opens on the default meanwhile. Never overwrites an earlier copy. */
const quarantine = (k: string, raw: string) => {
  if (k.startsWith(BAD)) return;
  try { if (ls().getItem(BAD + k) == null) ls().setItem(BAD + k, raw); } catch { /* a full store: the original is still there untouched */ }
};
/** The quarantined keys and their raw text, for an export. */
export const quarantined = (): Record<string, string> => {
  const s = ls(), out: Record<string, string> = {};
  for (let i = 0; i < s.length; i++) { const k = s.key(i) ?? ""; if (k.startsWith(BAD)) out[k.slice(BAD.length)] = s.getItem(k) ?? ""; }
  return out;
};
/** Puts a quarantined key's raw text back where it was (the owner fixed it or wants it as it was) and drops the copy; false if it still doesn't parse. */
export const restoreQuarantined = (k: string): boolean => {
  const raw = ls().getItem(BAD + k);
  if (raw == null) return false;
  try { parseJson(raw); } catch { return false; }
  ls().setItem(k, raw);
  ls().removeItem(BAD + k);
  return true;
};
export const write = (k: string, v: unknown) => {
  try {
    const text = JSON.stringify(v), cap = limit("storageMB");
    if (cap && k.startsWith("utopia:data:") && text.length > cap * 1048576) throw new UserError("This build keeps an app's data under {cap} MB, so that save was refused (what you had is kept)", { cap }); // build.ts
    ls().setItem(k, text);
    const d = /^utopia:data:(.+)/.exec(k)?.[1];
    if (d) ls().setItem("utopia:wat", JSON.stringify({ ...read("utopia:wat", {}), [d]: Date.now() })); // when the user edited it: sync stamps the change with that, not with the time of the sync
  } catch (e) {
    saveFailed(e); // a full disk: the banner says so, rather than an error nobody catches
  }
};

/** A write that must last: stored, read back and compared, else it throws. For recovery copies and the steps before something is destroyed (`write` only tells the banner). */
const commit = (k: string, v: unknown) => {
  const text = JSON.stringify(v);
  try { ls().setItem(k, text); if (ls().getItem(k) === text) return; } catch { /* said below */ }
  throw new UserError("This device couldn't save a copy to keep, so nothing was changed");
};
/** An app's data as stored: a locked app's sealed (applock.ts). */
export const raw = (id: string) => read<JsonObject | undefined>(`utopia:data:${id}`, undefined);
// what this device learned about publisher keys (moves, stolen keys) lives with the library
ring.read = () => read<Ring>("utopia:keys", {});
ring.write = (r) => write("utopia:keys", r);

const keys: Record<string, ReturnType<typeof space>> = {};
const syncSecret = (): { relay: string; code: string } | null => { return tryParse(secret("sync"), null); };
const synced = new Set<() => void>();
const dials: { near?: () => Promise<boolean>; peers?: (addrs: string[]) => Promise<boolean> } = {}; // how to reach devices nearby and at known addresses (nearbyHere.ts)
onChanged(() => synced.forEach((f) => f())); // another tab saved (web): reload like after a sync
const saved = new Set<(id: string, before: JsonObject | undefined, after: JsonObject) => void>();
/** An inbox note. `src` says where it came from (attention.ts), `key` names what it is about (a reminder: "app/id") so it can be dropped when that is done, `expires` when it stops being news, `info` that it needs nothing from you (listed, never counted in the badge). */
export type Note = { app: string; title: string; body: string; at: number; src?: Source; key?: string; expires?: number; info?: boolean };
/** ADR 0093: an app that `replaces` an installed one takes over its data, history, grants, flows and opens (only where it has none yet); the old file stays in History and the old id becomes an alias. A locked old app stays as it is (its data is sealed to its own id). Never adds a permission: a grant carries over only when this app asks for nothing more. Only when `vouched` (this build ships the file, or the person said yes) or both are pinned to one publisher: any other file naming your app takes nothing. */
function migrate(old: string, pkg: UtopiaPackage, vouched: boolean) {
  const id = pkg.utopia.id, was = library.get(old);
  if (old === id || !was || isLocked(old) || !(vouched || samePublisher(old, id))) return;
  library.keep(old, `Replaced by ${id}`);
  for (const k of ["data", "history", "flows", "opens"]) { const v = ls().getItem(`utopia:${k}:${old}`); if (v != null && ls().getItem(`utopia:${k}:${id}`) == null) ls().setItem(`utopia:${k}:${id}`, v); }
  if (!library.granted(id) && library.granted(old) && !asksMore(was.utopia, pkg.utopia)) library.grant(id);
  library.remove(old);
  write("utopia:alias", { ...read<Record<string, string>>("utopia:alias", {}), [old]: id });
}
/** Both pinned, and `next` to the key `old` is pinned to (or one its publisher moved to). */
export const samePublisher = (old: string, next: string) => { const a = library.signer(old), b = library.signer(next); return !!a && !!b && follows(a, b); };
/** An app with that id is here: a share of it is joined only after the person chooses (sys/open.ts). */
export class SameApp extends UserError {
  constructor(readonly invite: string, readonly app: string, readonly title: string) { super("You already have {name}: open the invite link to choose what happens to yours", { name: title }); }
}
/** Keeps the app here as its own copy (`<id>-2`, with its data and History) and takes it off `id`, so a share can land there without reading or writing yours. Returns the way back. */
function setAside(id: string) {
  const pkg = library.get(id)!;
  if (isLocked(id)) throw new UserError("{name} is locked: unlock it and turn its lock off first", { name: pkg.name });
  let n = 2;
  while (library.get(`${id}-${n}`)) n++;
  const copy = `${id}-${n}`, { signature: _, ...rest } = pkg as Signed, data = library.data(id), history = library.history(id), granted = library.granted(id); // the signature covered the old id
  library.install({ ...rest, name: `${pkg.name} ${n}`, utopia: { ...pkg.utopia, id: copy, replaces: undefined } } as UtopiaPackage);
  if (data) library.save(copy, data);
  if (history.length) write(`utopia:history:${copy}`, history);
  if (granted) library.grant(copy);
  library.remove(id);
  return () => { library.untrash(library.trash().find((t) => t.id === id)!.at); library.remove(copy); };
}
/** An app removed from this device, kept for 30 days (`library.trash`). */
/** The parts of an app file that ask the person for something: what an update is compared with. */
const ASKS = ["permissions", "hosts", "connectors", "uses", "reads", "writes", "subscribes"] as const;
export type Trashed = { id: string; at: number; pkg: UtopiaPackage; data?: JsonObject; history: Kept[]; granted: boolean; lock?: Lock };
/** History keeps the last 5 versions, and besides those the 3 newest taken before an app update or a data migration: later saves never push out the way back from an update. */
const retain = (all: Kept[]) => {
  let safe = 0, plain = 0;
  return all.filter((k) => (/^Before (an update|a data update)$/.test(k.why) && safe++ < 3) || plain++ < 5);
};
/** An app file and its data as they were before something replaced them (History). */
export type Kept = { at: number; why: string; pkg: UtopiaPackage; data?: JsonObject };
let soon: ReturnType<typeof setTimeout> | undefined, heldRaw: string | null | undefined, heldList: Conflict[] = [];

/** The name the people you share an app with see by default: this device's name. */
export const whoAmI = deviceName;

/**
 * Sync state (crdt.ts): `utopia:crdt` is this device's CRDT store, `utopia:syncBase` what the library looked like after the last round.
 * The store is created from the base on the first round (the old snapshot is read, never changed or removed). This device's edits since the base go in,
 * each stamped with when it was made (`utopia:wat`, written by `write`). A round commits by merging its result into whatever is stored now,
 * so a nearby round that landed meanwhile isn't lost; rounds run one at a time. The one place the store is kept.
 */
const stored = () => read<crdt.Content | undefined>("utopia:crdt", undefined);
/** This device's stable stamp id (random, made once) and name: conflicts say which device made which version. */
const identify = () => {
  const k = "utopia:deviceId";
  let id = ls().getItem(k);
  if (!id) ls().setItem(k, (id = newId(12)));
  crdt.identify(id, whoAmI());
};
/** When the user last edited each app's data (`write` notes it): sync stamps a change with that, not with the time of the sync. */
const watOf = () => { const wat = read<Record<string, number>>("utopia:wat", {}); return (p: unknown[]) => (p[0] === "data" ? wat[p[1] as string] : undefined); };
const began = new WeakMap<object, unknown>(); // the library as a round started: what was saved after is an edit made during the round
const crdtStore = () => {
  identify();
  const base = read<unknown>("utopia:syncBase", {}), state = stored(), s = state ? crdt.load(state) : crdt.seed(base), snap = library.snapshot();
  crdt.edit(s, base, snap, watOf());
  began.set(s, snap);
  crdt.record(s, legacyConflicts()); // the list older builds kept on this device alone moves into the store (and so to every device)
  return s;
};
/** Content stamped well ahead of this clock was held back (crdt.ts): one of your devices' date or time is off. Said once a day, in the inbox. */
crdt.onSkew((ms) => {
  status.note({ held: true });
  const title = w("Your devices' clocks disagree");
  if (library.inbox().some((n) => n.app === "utopia" && n.title === title && Date.now() - n.at < 864e5)) return;
  library.note({ app: "utopia", title, body: w("An edit from another device is stamped about {n} h ahead of this device's clock, so sync holds it back for now. Check the date and time on your devices.", { n: Math.max(1, Math.ceil(ms / 36e5)) }) });
});
const legacyConflicts = () => read<Conflict[]>("utopia:conflicts", []);
const crdtCommit = (s: MergeableStore) => {
  identify();
  const m = crdt.load(stored()), had = new Set(crdt.open(m).map((c) => c.id));
  crdt.take(m, crdt.wire(s));
  crdt.record(m, legacyConflicts());
  if (began.has(s)) crdt.edit(m, began.get(s), library.snapshot(), watOf()); // what was saved while the round was away goes in, so applying the merge can't undo it
  const merged = crdt.snapshot(m) as Snapshot, lost = crdt.open(m).filter((c) => !had.has(c.id)); // clashes this round found (crdt.ts), and the ones other devices sent
  crdt.foldEdits(m, merged);
  crdt.compact(m);
  write("utopia:crdt", m.getMergeableContent()); // the store first: if applying stops half way, the next round finds the library behind the store, not the store behind the library
  ls().removeItem("utopia:conflicts"); // (now in the store)
  write("utopia:syncBase", library.apply(merged));
  library.lose(lost);
};
let lane: Promise<unknown> = Promise.resolve();
const crdtRound = (f: (s: MergeableStore) => Promise<unknown>) =>
  (lane = lane.catch(() => undefined).then(async () => {
    const t0 = Date.now(), s = crdtStore(), seen = library.snapshot();
    await f(s);
    crdt.edit(s, seen, library.snapshot()); // what changed on this device while the round waited on the network (an app installed, an item added) goes in too: applying the merge would drop it
    crdtCommit(s);
    ls().setItem("utopia:wat", JSON.stringify(Object.fromEntries(Object.entries(read<Record<string, number>>("utopia:wat", {})).filter(([, at]) => at > t0)))); // what this round took in
  }));


/** The key to sign guests' passes with: this device's ring key once its public half is listed among the roots, else the share's own (its owner key is a root too). */
const ringSigner = () => { const k = passSigner(); return k && passRoots().includes(keyOf(k)) ? k : null; };
const heard: (() => void)[] = [];
/** Told after an app is installed, updated or removed (tools fetch or free what the apps use: packages/native/toolUses.ts). */
export const onLibrary = (f: () => void) => void heard.push(f);
const pkgParsed = new Map<string, { raw: string; p: UtopiaPackage | null }>();
export const library = {
  ids: () => { const l = read<unknown>("utopia:apps", []); return Array.isArray(l) ? l.filter((i): i is string => typeof i === "string") : []; }, // a damaged list is no list
  /** An app saved before bundled spec 2 files were compiled on install is still the raw file (its computed values and functions never reach the runtime): compile it once from that same file, keeping its data. */
  get: (id: string): UtopiaPackage | null => {
    // Home's widgets ask for the same 180 KB package ~500 times while they link to each other (channel.ts): parse a stored string once, until the stored string changes (PERF1: 1.4 s of start-up)
    const key = `utopia:pkg:${id}`, raw = (() => { try { return ls().getItem(key); } catch { return null; } })(), hit = pkgParsed.get(key);
    if (raw != null && hit?.raw === raw) return hit.p;
    const p = read<UtopiaPackage | null>(key, null);
    if (!p || (p as { spec?: unknown }).spec !== "2") { if (raw != null) pkgParsed.set(key, { raw, p }); return p; }
    try { const { app, rev: hash } = catalogFile(p); app.utopia.rev = hash; write(key, app); return app; } catch { return p; } // a file that won't compile stays as it was
  },
  all: () => library.ids().map(library.get).filter((p): p is UtopiaPackage => !!p),
  /** Installs or updates. Refuses tampered packages, and updates not signed by the key this device first saw for the app. A changed file keeps the old one and its data in History first (`why` names it; "" when the caller kept already). */
  install(pkg: UtopiaPackage, why = "Before an update", vouched = false) {
    if (!appAllowed(pkg.utopia.id) && !library.get(pkg.utopia.id)) throw new UserError("{name} can't be installed: this build allows only the apps it lists", { name: pkg.name });
    if (!library.get(pkg.utopia.id) && library.ids().length >= (limit("maxApps") ?? Infinity)) throw new UserError("This build holds at most {n} apps: remove one first", { n: limit("maxApps") });
    const had = library.get(pkg.utopia.id), signer = admit(pkg as Signed, library.signer(pkg.utopia.id));
    if (had && why && rev(had) !== rev(pkg)) library.keep(pkg.utopia.id, why);
    if (had) pinCreds(pkg.utopia.id, had.utopia.connectors); // a stored sign-in stays bound to where it was made
    write(`utopia:pkg:${pkg.utopia.id}`, pkg);
    if (JSON.stringify(library.get(pkg.utopia.id)) !== JSON.stringify(pkg)) throw new UserError(had ? "{name} wasn't updated: this device couldn't save it, so the version you have is kept" : "{name} wasn't installed: this device couldn't save it", { name: pkg.name }); // atomic: the file is stored whole before anything else changes
    if (signer) ls().setItem(`utopia:signer:${pkg.utopia.id}`, signer);
    if (had && asksMore(had.utopia, pkg.utopia)) { // asks for more than you allowed: ask again, for just the new things
      const id = pkg.utopia.id, approved = library.granted(id) ? ASKS.reduce<Record<string, unknown>>((o, k) => (had.utopia[k] === undefined ? o : { ...o, [k]: had.utopia[k] }), {}) : read<unknown>(`utopia:had:${id}`, null); // an update before this one's answer keeps the first approval
      library.revoke(id);
      if (approved) write(`utopia:had:${id}`, approved);
    }
    (pkg.utopia.replaces ?? []).forEach((old) => migrate(old, pkg, vouched)); // ADR 0093: folded duplicates bring their data along
    if (!library.ids().includes(pkg.utopia.id)) write("utopia:apps", [pkg.utopia.id, ...library.ids()]); // an update keeps its place
    if (!had) tally("create.done");
    heard.forEach((f) => f());
  },
  /** Where a replaced app's id now lives (deep links, widget ids and shares to an old id resolve through this). */
  alias: (id: string): string => read<Record<string, string>>("utopia:alias", {})[id] ?? id,
  signer: (id: string) => ls().getItem(`utopia:signer:${id}`) ?? "",
  /** Its publisher reported the key this app is pinned to stolen: the app stays, with a warning, until a re-signed copy arrives. */
  stolen: (id: string) => stolen(library.signer(id)),
  /** Apps removed in the last 30 days, newest first (this device only): the file, its data as stored (a locked app's stays sealed), History and consent. A removal outlives its few seconds of Undo. */
  trash: () => read<Trashed[]>("utopia:trash", []).filter((t) => t.at > Date.now() - 30 * 864e5),
  /** Puts a removed app back with its data, History and place at the front of the home screen. */
  untrash(at: number) {
    const t = library.trash().find((x) => x.at === at);
    if (!t) throw new UserError("That app isn't kept any more");
    if (library.get(t.id)) throw new UserError("An app with that id is installed already");
    library.install(t.pkg, "");
    try { // stored and read back before the entry, the only other copy, is dropped
      if (t.data !== undefined) commit(`utopia:data:${t.id}`, t.data);
      if (t.history.length) commit(`utopia:history:${t.id}`, t.history);
    } catch (e) {
      ["pkg", "data", "signer", "history"].forEach((k) => ls().removeItem(`utopia:${k}:${t.id}`));
      write("utopia:apps", library.ids().filter((i) => i !== t.id));
      throw e;
    }
    if (t.lock) unparkLock(t.id, `trash.${t.at}`, t.lock); // its key comes back with it: unlocking works again
    if (t.granted) library.grant(t.id);
    write("utopia:trash", library.trash().filter((x) => x.at !== at));
    synced.forEach((f) => f());
    library.syncSoon();
  },
  /** Deletes what was kept (the person chose to): it is gone for good. */
  emptyTrash() {
    const gone = library.trash(), media = filesIn(gone.flatMap((t) => [t.data, t.history]));
    ls().removeItem("utopia:trash");
    gone.forEach((t) => dropParked(`trash.${t.at}`));
    if (media.size) void sweep(media).catch(() => undefined);
  },
  remove(id: string, since?: number) {
    const was = library.get(id), all = read<Trashed[]>("utopia:trash", []), keep = library.trash();
    if (was) pinCreds(id, was.utopia.connectors); // another file on this id must not inherit the sign-in
    if (was) { // the recovery copy first, with its key, stored and read back: if that fails nothing is removed
      const at = Math.max(Date.now(), (keep[0]?.at ?? 0) + 1), lock = parkLock(id, `trash.${at}`);
      try { commit("utopia:trash", [{ id, at, pkg: was, data: raw(id), history: library.history(id), granted: library.granted(id), ...(lock && { lock }) }, ...keep].filter((t, i) => i < 5 || (since !== undefined && t.at >= since))); } catch (e) { dropParked(`trash.${at}`); throw e; }
    }
    const left = new Set(library.trash().map((t) => t.at)), media = filesIn(all.filter((t) => !left.has(t.at)).flatMap((t) => [t.data, t.history])); // what fell out of the trash (too old, or the sixth)
    ["pkg", "data", "grant", "had", "signer", "history", "opens"].forEach((k) => ls().removeItem(`utopia:${k}:${id}`));
    forget(id); // its permission switches and use log
    emitRemoved(id); // reminders end with their app (native/reminders.ts registers here)
    forgetLock(id); // its key, and its wrap in the next snapshot
    write("utopia:apps", library.ids().filter((i) => i !== id));
    all.filter((t) => !left.has(t.at)).forEach((t) => dropParked(`trash.${t.at}`));
    if (media.size) void sweep(media).catch(() => undefined); // its media files on this device, unless another app names them
    heard.forEach((f) => f());
  },
  /** Puts an installed app's place (and `data` as stored, `lock` with it) back through apply, as a sync does: no save listeners, so workflows don't take its items for new ones. */
  place(id: string, at: number, data?: JsonObject, lock?: unknown) {
    if (data) ls().removeItem(`utopia:data:${id}`); // so apply doesn't keep what is there (a reset's {}) in History
    const s = library.snapshot(), order = s.order.filter((x) => x !== id);
    order.splice(Math.max(0, at), 0, id);
    library.apply({ ...s, order, data: data ? { ...s.data, [id]: data } : s.data, ...(lock ? { locks: { ...s.locks, [id]: lock as never } } : {}) });
  },
  /** Empties an app's data, kept in History first; returns it as it was stored (a locked app's sealed), for Undo. */
  reset(id: string): JsonObject | undefined {
    const data = raw(id);
    library.keep(id, "Before Reset data");
    if (data) library.save(id, {}); // stays stored as {} (read as no data): an absent entry would not reach the other devices
    return data;
  },
  /** A locked app's data while it's open; while it's shut, `{$locked: true}` (applock.ts), never its data. */
  data: (id: string): JsonObject | undefined => {
    const v = view(id, raw(id)) as JsonObject | undefined;
    return v && !Object.keys(v).length ? undefined : v; // {}: the data was reset
  },
  /** Refuses a locked app that isn't open (`… is locked`); seals a locked app's data. */
  save(id: string, data: JsonObject) {
    const before = library.data(id);
    if (before && JSON.stringify(before) === JSON.stringify(data)) return; // nothing changed: no write, no rules, no sync (a sync's reload saves the same data back)
    const stored = toStore(id, data, library.get(id)?.name);
    if (before && before.$version !== data.$version) library.keep(id, "Before a data update"); // its migrations (runtime.ts) reshaped it
    write(`utopia:data:${id}`, stored);
    saved.forEach((f) => f(id, before, data));
    tally("record.save");
    library.syncSoon();
  },
  // --- history: the last 5 versions of each app and its data, on this device only (never in a snapshot) ---
  history: (id: string) => read<Kept[]>(`utopia:history:${id}`, []),
  /** Keeps the app file and its data as they are now, before something replaces them. */
  keep(id: string, why: string) {
    const pkg = library.get(id), data = raw(id), list = library.history(id); // a locked app's data stays sealed here too
    if (!pkg || (list[0] && JSON.stringify([list[0].pkg, list[0].data]) === JSON.stringify([pkg, data]))) return; // nothing to keep, or kept just now
    commit(`utopia:history:${id}`, retain([{ at: Math.max(Date.now(), (list[0]?.at ?? 0) + 1), why, pkg, data }, ...list])); // stored and read back, else the change that follows doesn't happen. `at` names an entry, so never twice
  },
  /** Puts a kept version back: its data, or with `app` its file too (through install, so the publisher pin still applies). What it replaces is kept first, so a restore can be undone. */
  restore(id: string, at: number, app = false) {
    const k = library.history(id).find((h) => h.at === at);
    if (!k) throw new UserError("That version isn't kept any more");
    if (app) admit(k.pkg as Signed, library.signer(id)); // refused before anything changes
    const data = unseal(id, k.data, library.get(id)?.name) as JsonObject | undefined; // kept sealed: opens only while the app is
    library.keep(id, "Before a restore");
    if (app) library.install(k.pkg, "");
    library.save(id, data ?? {});
  },
  /** Listeners on every save (the workflow engine). */
  onSave: (f: (id: string, before: JsonObject | undefined, after: JsonObject) => void) => (saved.add(f), () => void saved.delete(f)),
  // --- home: what you use, what you pinned, and one inbox for every app's notifications ---
  usage: () => read<Record<string, { n: number; at: number }>>("utopia:usage", {}),
  opened(id: string, now = Date.now()) {
    tally("app.open");
    write("utopia:usage", { ...library.usage(), [id]: { n: (library.usage()[id]?.n ?? 0) + 1, at: now } });
    const day = localDay(now), keep = localDay(now - 90 * 864e5);
    write(`utopia:opens:${id}`, Object.fromEntries(Object.entries({ ...library.opens(id), [day]: (library.opens(id)[day] ?? 0) + 1 }).filter(([d]) => d >= keep)));
  },
  /** On-device usage (L8): how many times an app was opened each day, the last 90 days. Per device, never in a snapshot, a backup or sync; no telemetry, nothing leaves. */
  opens: (id: string) => read<Record<string, number>>(`utopia:opens:${id}`, {}),
  /** Opens and distinct days with an open, over the last `days` days. */
  opensIn(id: string, days: number, now = Date.now()) {
    const from = localDay(now - (days - 1) * 864e5), mine = Object.entries(library.opens(id)).filter(([d]) => d >= from);
    return { opens: mine.reduce((n, [, c]) => n + c, 0), days: mine.length };
  },
  pinned: () => read<string[]>("utopia:pinned", []),
  pin: (id: string) => write("utopia:pinned", library.pinned().includes(id) ? library.pinned().filter((x) => x !== id) : [id, ...library.pinned()]),
  inbox: () => read<Note[]>("utopia:inbox", []).filter((n) => alive(n)),
  /** Drops the notes about one thing (a reminder's key "app/id") that is done or gone. */
  dropNotes: (key: string) => write("utopia:inbox", library.inbox().filter((n) => n.key !== key)),
  /** `at`: when it happened (a reminder missed while Utopia was closed keeps its own time); newest first. */
  note: (n: Omit<Note, "at">, at = Date.now()) => write("utopia:inbox", [{ ...n, at }, ...library.inbox()].sort((x, y) => y.at - x.at).slice(0, 200)),
  clearInbox: () => write("utopia:inbox", []),
  /** Per-app opt-in: may workflows read this app's new items and add items to it? Off until you say so. */
  flows: (id: string) => read<boolean>(`utopia:flows:${id}`, false),
  setFlows: (id: string, on: boolean) => (on ? write(`utopia:flows:${id}`, true) : ls().removeItem(`utopia:flows:${id}`)),
  granted: (id: string) => read<boolean>(`utopia:grant:${id}`, false),
  grant: (id: string) => (ls().removeItem(`utopia:had:${id}`), write(`utopia:grant:${id}`, true)),
  revoke: (id: string) => (ls().removeItem(`utopia:grant:${id}`), ls().removeItem(`utopia:had:${id}`)),
  /** What an update asks for that you hadn't allowed (permissions, hosts, other apps' data), or null when it asks for everything anew. */
  addedAsks: (id: string) => {
    const was = read<Partial<UtopiaMeta> | null>(`utopia:had:${id}`, null), now = library.get(id);
    const more = was && now ? extraAsks(was, now.utopia) : null;
    return more && Object.values(more).some((l) => l.length) ? more : null;
  },
  /**
   * Locks an app's data behind this device's own check (applock.ts): a new key seals its data and History. Off: after the check,
   * both are opened for good and the key goes. Lost keys can't be helped: say so before turning it on.
   */
  async setLock(id: string, on: boolean): Promise<boolean> {
    const name = library.get(id)?.name ?? id, hist = library.history(id), d = raw(id);
    if (on) {
      if (isLocked(id)) return true;
      const k = await newLock(id, name);
      try {
        if (d) commit(`utopia:data:${id}`, sealWith(id, k, d));
        if (hist.length) commit(`utopia:history:${id}`, hist.map((h) => (h.data ? { ...h, data: sealWith(id, k, h.data) } : h)));
      } catch (e) { // not sealed whole: put the plain copies back and drop the key; if even that fails, the key stays so what is sealed still opens
        try { if (d) commit(`utopia:data:${id}`, d); if (hist.length) commit(`utopia:history:${id}`, hist); forgetLock(id); } catch { /* keep the key */ }
        throw e;
      }
    } else {
      if (!isLocked(id)) return true;
      if (!(await unlock(id, name))) return false;
      const data = unseal(id, d, name), kept = hist.map((h) => ({ ...h, data: unseal(id, h.data, name) as JsonObject | undefined }));
      try { // plain data written and read back first: only then does the key go
        if (data) commit(`utopia:data:${id}`, data);
        if (hist.length) commit(`utopia:history:${id}`, kept);
      } catch {
        if (d) try { commit(`utopia:data:${id}`, d); } catch { /* still plain: nothing lost, the lock stays on */ }
        try { commit(`utopia:history:${id}`, hist); } catch { /* same */ }
        throw new UserError("{name} wasn't unlocked: this device couldn't save its data, so the lock stays on", { name });
      }
      forgetLock(id);
    }
    library.syncSoon();
    return true;
  },
  key: () => secret("key"),
  setKey: (k: string) => setSecret("key", k.trim()),
  model: () => ls().getItem("utopia:model") ?? "",
  setModel: (m: string) => ls().setItem("utopia:model", m.trim()),
  /** A server address for AI (OpenRouter, LiteLLM, Ollama…), or `device` for the browser's own model. */
  aiUrl: () => ls().getItem("utopia:ai-url") ?? "",
  setAiUrl: (u: string) => ls().setItem("utopia:ai-url", u.trim()),
  /** The assistant's "One tool" mode (freehand.ts): one sandboxed script tool instead of one per action. Off by default. */
  lean: () => ls().getItem("utopia:lean") === "1",
  setLean: (on: boolean) => ls().setItem("utopia:lean", on ? "1" : ""),
  /** Your AI as set in Settings, or null. */
  ai: () => client(library.key(), library.model(), library.aiUrl()),
  // --- sync: the whole library as one snapshot, merged with your other devices through an encrypted relay ---
  /** Never holds a secret (the secrets decision (ADR 0108)): keys and tokens stay on this device, in secret storage. */
  snapshot: (): Snapshot => ({
    order: library.ids(),
    apps: Object.fromEntries(library.all().map((p) => [p.utopia.id, p])),
    data: Object.fromEntries(library.ids().flatMap((id) => { const d = raw(id); return d ? [[id, d] as const] : []; })), // a locked app's sealed, as stored
    grants: Object.fromEntries(library.ids().filter(library.granted).map((id) => [id, true])),
    signers: Object.fromEntries(library.ids().flatMap((id) => (library.signer(id) ? [[id, library.signer(id)]] : []))),
    folders: homeFolders(read("utopia:folders", [])), // home folders (home.ts), always present: [] says they were all deleted
    ...(() => { const locks = snapLocks(library.ids()); return locks && { locks }; })(),
    ...(() => { const push = library.push.reg(); return Object.keys(push).length ? { push } : {}; })(), // N7: device push tokens (prune the stale on the way out)
    ...(() => { const revoked = tokens.revoked.list(); return Object.keys(revoked).length ? { revoked } : {}; })(), // ADR 0047: withdrawn passes
    ...(() => { const ws = workspaces.all(); return Object.keys(ws).length ? { workspaces: ws } : {}; })(),
    prefs: Object.fromEntries(PREFS.flatMap((k) => { const v = ls().getItem(k); return v ? [[k, v]] : []; })), // always present: {} says "match the device" on every device
  }),
  /**
   * Takes in a merged snapshot. A changed app passes the link gate (check, signature, the pin here, else the one that came with it);
   * a refused one is skipped and named in the inbox. Consent comes along only for apps that ask for nothing. Returns what this
   * device now holds, the next merge's base: what it declined is neither taken in nor deleted on the other devices.
   */
  apply(s: Snapshot): Snapshot {
    const ids = [...new Set([...(s.order ?? []), ...Object.keys(s.apps ?? {})])].filter((id) => s.apps?.[id]);
    const since = Date.now(); library.ids().filter((id) => !ids.includes(id)).forEach((id) => library.remove(id, since)); // kept: removed on another device, so remove() puts every one in Recently removed (not just the last 5)
    const took = ids.filter((id) => {
      const pkg = s.apps[id], had = library.get(id), d = raw(id), pinned = library.signer(id);
      let same = false;
      try {
        if (pkg?.utopia?.id !== id) throw new UserError("it came under another app's id");
        same = !!had && rev(had) === rev(pkg);
        if (!same) admit(parsePackage(pkg, false, true) as Signed, pinned || s.signers?.[id] || ""); // throws: broken, tampered, or another publisher
      } catch (e) {
        const name = typeof pkg?.name === "string" ? pkg.name : id, title = `Sync skipped ${name}`, body = (e as Error).message.split("\n")[0].slice(0, 300);
        if (!library.inbox().some((n) => n.app === id && n.title === title && n.body === body)) library.note({ app: id, title, body }); // once, not every sync
        return !!had; // yours stays as it was, data too
      }
      if (had && ((d && s.data?.[id] && JSON.stringify(d) !== JSON.stringify(s.data[id])) || !same)) library.keep(id, "Before a sync"); // another device changed it
      if (!same) library.install(pkg, ""); // pins its signer; asks again if it asks for more
      if (had && !same && !pinned) library.revoke(id); // unpinned: maybe another app, like a Replace
      const now = library.get(id)!;
      if (s.data?.[id]) write(`utopia:data:${id}`, s.data[id]);
      if (s.grants?.[id] && !now.utopia.permissions?.length && !asksAny(now.utopia)) library.grant(id); // an app that asks for something asks on each device
      return true;
    });
    write("utopia:apps", took);
    takeLocks(s.locks, (id) => s.data?.[id] ?? raw(id), took);
    if (Array.isArray(s.folders) && ls().getItem("utopia:homeFrozen") !== "1") write("utopia:folders", homeFolders(s.folders)); // a frozen Home (home.ts) keeps its layout; // a snapshot from an older Utopia has none: keep yours
    tokens.revoked.take(s.revoked);
    library.push.take(s.push); // N7: every device's push tokens, as merged (empty snapshots from an older Utopia leave ours)
    workspaces.take(s.workspaces);
    if (s.prefs && typeof s.prefs === "object") for (const k of PREFS) { const v = s.prefs[k]; if (typeof v === "string" && v) ls().setItem(k, v); else ls().removeItem(k); } // the language you picked on another device (screens follow: library.onSynced)
    return library.snapshot();
  },
  // --- push from outside (N7): each device's Expo push token, kept in the synced snapshot so the always-on runner (packages/runner/*)
  //     learns every token and can reach a closed phone. End-to-end encrypted like the rest; the relay never sees a token. ---
  push: {
    /** The registry, stale tokens (90 days unseen) pruned, so an old phone's token stops being pushed to and eventually syncs away. */
    reg: (): Record<string, { platform: string; at: number }> => {
      const all = read<Record<string, { platform: string; at: number }>>("utopia:push", {}), cut = Date.now() - 90 * 864e5;
      return Object.fromEntries(Object.entries(all).filter(([, v]) => v && typeof v.at === "number" && v.at >= cut));
    },
    /** Every registered token (what the runner pushes to). */
    tokens: () => Object.keys(library.push.reg()),
    /** This device's Expo push token, registered or refreshed; `at` lets the oldest prune. Syncs to the other devices and the runner. */
    remember: (token: string, platform: string) => {
      if (!token) return;
      write("utopia:push", { ...library.push.reg(), [token]: { platform, at: Date.now() } });
      library.syncSoon();
    },
    /** Drops a token (Expo said it's gone, or this device turned push off): the next sync forgets it on the other devices too. */
    forget: (token: string) => {
      const reg = library.push.reg();
      if (!(token in reg)) return;
      delete reg[token];
      write("utopia:push", reg);
      library.syncSoon();
    },
    /** Takes in the merged registry from a sync (pruned); an older snapshot without one leaves ours untouched. */
    take: (reg: Record<string, { platform: string; at: number }> | undefined) => {
      if (!reg) return;
      const cut = Date.now() - 90 * 864e5;
      write("utopia:push", Object.fromEntries(Object.entries(reg).filter(([, v]) => v && typeof v.at === "number" && v.at >= cut)));
    },
  },
  /** Values that lost a sync clash (newest first), kept 90 days. */
  /** Sync on: where to (a relay URL, "nostr" for the public Nostr relays, "google" for your Google account) and your code. Null while off; the code stays (vaultCode). */
  syncConfig: (): { relay: string; code: string } | null => { const c = syncSecret(); return c?.relay && c.code ? c : null; },
  /** Off (null) keeps your code: it is who you are on every device (docs/design/everywhere.md). A new code starts a fresh merge. */
  setSync: (c: { relay: string; code: string } | null) => {
    if (!c || c.code !== syncSecret()?.code) ls().removeItem("utopia:syncBase");
    setSecret("sync", JSON.stringify(c ?? { relay: "", code: library.vaultCode() }));
  },
  /** Your sync code, made on first use: the key your secrets travel under, whether sync is on or not. */
  vaultCode: (): string => { const c = syncSecret(); if (c?.code) return c.code; const code = newCode(); setSecret("sync", JSON.stringify({ relay: "", code })); return code; },
  syncedAt: () => read<number>("utopia:syncAt", 0),
  /**
   * Where this data is (syncStatus.ts): saved on this device, uploaded, waiting, or conflicted; for one app, or for all of them (the apps and their data:
   * settings and secrets travel too but aren't counted). `pending` is how many cells a sync would still send.
   */
  dataState(id?: string, at: { snap: Snapshot; base: Snapshot; found: Conflict[] } = { snap: library.snapshot(), base: read<Snapshot>("utopia:syncBase", {} as Snapshot), found: library.conflicts() }) {
    const part = (s: Snapshot) => (id ? status.only(s, id) : { apps: s.apps, data: s.data });
    const pending = status.changes(part(at.snap), part(at.base)), conflicts = at.found.filter((c) => !id || c.app === id).length;
    return { ...status.stateOf({ on: !!library.syncConfig() || !!library.folderAt(), pending, conflicts, diag: status.diag() }), pending, conflicts };
  },
  /** `syncState` for every app and overall, reading the library once. */
  dataStates() {
    const at = { snap: library.snapshot(), base: read<Snapshot>("utopia:syncBase", {} as Snapshot), found: library.conflicts() };
    return { all: library.dataState(undefined, at), apps: Object.fromEntries(library.ids().map((id) => [id, library.dataState(id, at)])) };
  },
  /** Can the relay be reached at all (its /health), apart from whether a sync worked? Null when this sync has no relay address (Nostr, Google, a folder). */
  async probe(): Promise<{ up: boolean; ms: number } | null> {
    const c = library.syncConfig();
    if (!c || !/^https?:\/\//.test(c.relay)) return null;
    const t0 = Date.now(), up = await fetch(`${c.relay.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false), r = { up, ms: Date.now() - t0 };
    status.note({ probe: r });
    return r;
  },
  /** How much of the relay's per-write limit the synced data takes (set by the last relay round), if the relay said. */
  relayFill: () => read<{ used: number; limit: number } | null>("utopia:syncSize", null),
  folderAt: () => read<number>("utopia:folderAt", 0),
  /** The order sync tries its routes (routes.ts): nearby, a known address, your relay, Nostr, your folder. A setting; the first that works ends the round. */
  routes: (): Route[] => { const r = routeList(read<unknown>("utopia:syncRoutes", null)); return library.syncConfig()?.relay === "nostr" && !r.includes("nostr") ? [...r, "nostr"] : r; }, // chosen Nostr relay: its route is on
  /** Saves the order ("" back to the default). Nostr as a fallback to your own relay needs it named here: it is public. */
  setRoutes: (v: string) => (v.trim() ? write("utopia:syncRoutes", routeList(v)) : ls().removeItem("utopia:syncRoutes")),
  /** Which route last carried a sync, for Storage's status. */
  syncedVia: () => read<string>("utopia:syncVia", ""),
  /** The last address each of your devices was reached at (LAN or Tailscale), for the "peers" route; `manual` ones you typed. This device only: an address means nothing on another. */
  peers: {
    addrs: () => read<Record<string, { addr: string; at: number }>>("utopia:peerAddrs", {}),
    remember: (peer: string, addr: string) => {
      if (!addr || library.peers.addrs()[peer]?.addr === addr) return;
      const all = { ...library.peers.addrs(), [peer]: { addr, at: Date.now() } };
      write("utopia:peerAddrs", Object.fromEntries(Object.entries(all).sort(([, a], [, b]) => b.at - a.at).slice(0, 20)));
    },
    manual: () => read<string[]>("utopia:peerManual", []),
    setManual: (list: string[]) => write("utopia:peerManual", list.map((x) => x.trim()).filter((x) => /^[\w.[\]:-]+$/.test(x)).slice(0, 10)),
    /** Every address to try: the ones you typed, then the last seen, newest first. */
    all: () => [...new Set([...library.peers.manual(), ...Object.values(library.peers.addrs()).sort((a, b) => b.at - a.at).map((x) => x.addr)])],
  },
  /** nearbyHere.ts says how to reach devices on this Wi-Fi, and at known addresses, while it runs. */
  setDials: (d: { near?: () => Promise<boolean>; peers?: (addrs: string[]) => Promise<boolean> }) => void ((dials.near = d.near), (dials.peers = d.peers)),
  /** Every route in the order you set, until one works (routes.ts); the three-way merge is the same on each. */
  async sync(ask = false): Promise<boolean> {
    try {
      const c = library.syncConfig(), explicit = ls().getItem("utopia:syncRoutes") !== null, lap = <T,>(f: () => Promise<T>) => Promise.race([f(), new Promise<T>((_, no) => setTimeout(() => no(new Error("took too long")), 20_000))]);
      const { via, error } = await climb(library.routes(), {
        nearby: () => (dials.near && c ? lap(dials.near) : undefined),
        peers: () => (dials.peers && c && library.peers.all().length ? lap(() => dials.peers!(library.peers.all())) : undefined),
        relay: () => (c && c.relay !== "nostr" ? library.syncRelay(ask) : undefined),
        nostr: () => (c && (c.relay === "nostr" || explicit) ? library.syncRelay(ask, "nostr") : undefined),
        folder: () => library.syncFolder(ask),
      }, (r, e) => log("", "sync", `${r}: ${e instanceof Error ? e.message : "failed"}`));
      for (const id of Object.keys(library.shares())) await library.syncShared(id).catch((e) => log(id, "sync", (e as Error).message)); // one share failing doesn't stop the rest
      if (via) { write("utopia:syncVia", via); status.note({ ok: { via } }); synced.forEach((f) => f()); }
      if (!via && error) throw error;
      return !!via;
    } catch (e) {
      log("", "sync", e instanceof Error ? e.message : "sync failed");
      status.note({ err: e });
      throw e;
    }
  },
  async syncFolder(ask = false): Promise<boolean> {
    const s = await homeStore(await openFolder(ask), library.vaultCode());
    if (!s) return false;
    // media files first, then the data naming them; never a download here (playable fetches on first use)
    const stuck = await putFiles(s, named(false), kept.get);
    if (stuck.length) log("", "sync", `${stuck.length} media file(s) didn't reach the folder. Trying again next sync`);
    await crdtRound((store) => syncFolder(s, store, read("utopia:syncBase", null)));
    // a media file named at the last round and by no data now (its item or app removed, here or on another device) leaves the folder
    write("utopia:files", await sweep(read<string[]>("utopia:files", []), (n) => s.remove(n)));
    write("utopia:folderAt", Date.now());
    return true;
  },
  /** `via`: another route's address for this round (the public Nostr relays as a fallback), with the same code. */
  async syncRelay(ask = false, via?: string): Promise<boolean> {
    const c0 = library.syncConfig(), c = c0 && via ? { ...c0, relay: via } : c0, io = c?.relay === "google" ? await googleIo(ask) : c && isNostr(c.relay) ? nostrIo(c.relay, space2(c.code)) : c?.relay;
    if (!c || !io) return false; // your Google account without a token yet: a tap signs in again
    const legacy = isNostr(c.relay) ? nostrIo(c.relay, space(c.code)) : undefined; // the v1 space has its own Nostr address (sync.ts space2)
    keys[c.code] ??= space(c.code);
    await follow(c, whoAmI()); // device keys (devicekeys.ts): a no-op until this group turns them on
    // media files first, sealed, to the storage you picked (blobs.ts); the relay carries only the data naming them
    const home = await blobHome(ask), bk = blobKey(keys[c.code].key);
    if (home) {
      const { stuck, big } = await putBlobs(home, bk, named(false), kept.get);
      if (stuck.length) log("", "sync", `${stuck.length} file(s) didn't reach ${home.name}. Trying again next sync`);
      if (big.length) log("", "sync", `${big.length} file(s) are over 2 GB and stay on this device`);
    }
    const s2 = space2(c.code), seen = `utopia:syncRev:${s2.id}@${c.relay}`; // per relay: moving to a new relay starts its count afresh
    const moved = `utopia:syncMoved:${s2.id}@${c.relay}`, v2 = `utopia:syncV2:${s2.id}`; // per space: once a tagged blob is seen, an untagged one is a downgrade
    await crdtRound((store) => syncCrdt(io, s2, store, {
      get: () => read<number>(seen, 0), set: (n) => write(seen, Math.max(n, read<number>(seen, 0))), // highest revision seen: never accept lower
      tagged: () => read<boolean>(v2, false), tag: () => write(v2, true),
      size: (used, limit) => write("utopia:syncSize", { used, limit }), // the relay's own count, for Settings › Storage's warning before a write would be refused
      moved: () => read<boolean>(moved, false), move: () => write(moved, true), // the v1 space's upgrade marker is confirmed
    }, undefined, legacy));
    if (home) write("utopia:blobs", await sweep(read<string[]>("utopia:blobs", []), (n) => home.remove(blobName(bk, n))));
    write("utopia:syncAt", Date.now());
    library.ids().forEach((id) => { const d = library.data(id); if (d && BACKUP_KEY in d) library.save(id, confirmSynced(d as never) as JsonObject); }); // ADR 0066: a finished sync ends the kept copy of data from before a migration
    return true;
  },
  // --- your devices nearby (nearbyHere.ts): straight to each other over the local network, no relay ---
  /** Find my devices nearby: on by default on phones, off elsewhere until switched on. */
  nearbyOn: () => read<boolean>("utopia:nearby", Platform.OS !== "web"),
  setNearby: (on: boolean) => write("utopia:nearby", on),
  /** This device's id for its nearby devices: random, only ever sent sealed. */
  nearId: () => read<string>("utopia:nearId", "") || (write("utopia:nearId", bytesToHex(randomBytes(8))), read<string>("utopia:nearId", "")),
  nearSpace: () => { const c = library.syncConfig(); return c ? (applyKeys(c.code) ? space2(c.code) : (keys[c.code] ??= space(c.code))) : null; }, // with device keys the nearby devices share the content space too
  /** One round with another of your devices over the local network. Its own base per device, so the relay's base stays as it was. */
  async syncNear(io: Io, _peer: string): Promise<void> {
    const s = library.nearSpace();
    if (!library.syncConfig() || !s) return;
    await crdtRound((store) => syncCrdt(io, s, store));
    write("utopia:nearAt", Date.now());
    synced.forEach((f) => f());
  },
  /** This device's content for a device that connected to it, and what that device sent back (merged in, applied, kept). */
  nearWire: () => crdt.wire(crdtStore()),
  nearTake(theirs: unknown) {
    const s = crdtStore();
    crdt.take(s, theirs);
    crdtCommit(s);
    write("utopia:nearAt", Date.now());
    synced.forEach((f) => f());
  },
  /** Changes two devices made to the same thing (the newer one stands, the other is kept here with it until someone settles it; a locked app's versions stay sealed). It lives in the synced store: every device lists the same. */
  conflicts: (): Conflict[] => {
    const raw = ls().getItem("utopia:crdt"); // read on every home render: worked out again only when the store changed
    if (raw !== heldRaw) [heldRaw, heldList] = [raw, crdt.conflicts(crdt.load(stored()))];
    return [...heldList, ...legacyConflicts()];
  },
  /** Versions that were set aside rather than merged (a backup's, at cells you also have): kept as open conflicts, like any other. */
  keepBoth(found: Conflict[]) {
    if (!found.length) return;
    const s = crdtStore();
    crdt.record(s, found);
    crdtCommit(s);
    library.lose(found);
  },
  /** Settles a conflict (conflicts.ts says how a person picks), a synced edit like any other; `unresolve` takes it back. */
  settle(id: string, how: "keep" | "other" | "merge" | "undo", merged?: unknown) {
    const s = crdtStore();
    if (how === "undo") crdt.unresolve(s, id);
    else crdt.resolve(s, id, how, merged);
    crdtCommit(s);
    synced.forEach((f) => f());
    library.syncSoon();
  },
  /** Tells the inbox about changes two devices made to the same thing (`crdtCommit` has put both versions in the store): where, never what for a locked app. */
  lose(fresh: Conflict[]) {
    for (const app of new Set(fresh.map((c) => c.app))) {
      const these = fresh.filter((c) => c.app === app), shut = these.some((c) => isSealed(c.other) || isSealed(c.keep)), name = library.get(app)?.name ?? app;
      const where = these.map((c) => c.path).slice(0, 5).join(" · ");
      library.note({ app, title: w("Two devices changed {name}", { name }), body: (shut ? w("It's locked, so both versions stay sealed until you unlock it. Changed: {where}", { where }) : w("Both versions are kept. Open Conflicts to choose. Changed: {where}", { where })).slice(0, 300) });
    }
  },
  nearAt: () => read<number>("utopia:nearAt", 0),
  // --- shared apps (shared.ts): one app's data on its own share code, merged with the people you share it with ---
  shares: (): Record<string, LiveShare> => { try { return JSON.parse(secret("share")) ?? {}; } catch { return {}; } },
  shareOf: (id: string): LiveShare | null => library.shares()[id] ?? null,
  setShare(id: string, c: LiveShare | null) {
    const { [id]: _, ...rest } = library.shares(), all = c ? { ...rest, [id]: c } : rest;
    setSecret("share", Object.keys(all).length ? JSON.stringify(all) : "");
    if (!c) ["shareBase", "shareAsks"].forEach((k) => ls().removeItem(`utopia:${k}:${id}`));
  },
  sharedBase: (id: string) => read<Slice>(`utopia:shareBase:${id}`, {}),
  /** Devices asking the owner to add them (owner's device only). */
  shareAsks: (id: string) => read<Asks>(`utopia:shareAsks:${id}`, {}),
  /** Starts sharing an app on a relay: you own it. Returns the share; its link goes to the people you choose. */
  async share(id: string, relay: string, name = whoAmI()): Promise<LiveShare> {
    if (isLocked(id)) throw new UserError("A locked app's data is sealed to this device: unlock it to share it");
    const c = { ...newShare(relay, id), name: name.trim() || whoAmI() };
    library.setShare(id, c);
    await library.syncShared(id);
    return c;
  },
  /** Joins from a share link; brings the app if this device hasn't got it. When it has, `mine` says what happens to yours: kept as a copy ("aside"), or merged into the share ("merge": the games' own score and room files). Without it, `SameApp`. */
  async join(text: string, name = whoAmI(), mine?: "aside" | "merge"): Promise<LiveShare> {
    const c = { ...joinShare(text), name: name.trim() || whoAmI() };
    if (library.shareOf(c.app)) throw new UserError("You already share this app: leave first to join another share of it");
    const have = library.get(c.app);
    if (have && !mine) throw new SameApp(text, c.app, have.name);
    const back = have && mine === "aside" ? setAside(c.app) : undefined;
    library.setShare(c.app, c);
    await library.syncShared(c.app)
      .then(() => { if (back && !library.get(c.app)) throw new UserError("That share has nothing in it yet: ask its owner to open the app, then try again"); })
      .catch((e) => { library.setShare(c.app, null); back?.(); throw e; });
    return c;
  },
  /**
   * One round for a shared app (on its own: an open shared app polls it); `leave` asks the owner to take you out. `members` (owner)
   * is the new roster to sign. A closed share (or your removal) ends it here, your copy stays; a move to a new code is followed.
   */
  async syncShared(id: string, leave = false, members?: Members): Promise<boolean> {
    const c = library.shareOf(id), name = library.get(id)?.name ?? id;
    if (!c) return false;
    if (isLocked(id)) throw new UserError("{name} is locked, so it isn't shared any more until you unlock it", { name });
    const s = (keys[c.code] ??= space(c.code)), seen = `utopia:syncRev:${s.id}@${c.relay}`;
    let part: Slice, sent: Slice;
    const roster = c.role === "owner" ? passes(c, members ?? library.sharedBase(id).members ?? {}, ringSigner() ?? c.key) : members; // each guest's pass is made or renewed with the roster (ADR 0047)
    try {
      part = await syncShare(c, library.sharedBase(id), { ...(sent = slice(library.snapshot(), id)), ...(roster && Object.keys(roster).length && { members: roster }) }, s, { get: () => read<number>(seen, 0), set: (n) => write(seen, Math.max(n, read<number>(seen, 0))) }, leave);
    } catch (e) {
      if (!(e instanceof Closed)) throw e;
      library.setShare(id, null);
      library.note({ app: id, title: `${name} isn't shared any more`, body: "Its owner closed the share or removed you. Your copy stays on this device." });
      return false;
    }
    const before = JSON.stringify([library.get(id), raw(id)]), mine = slice(library.snapshot(), id);
    // edited while the round was on the network: those edits go on top of what came, or applying it would drop them
    const edited = !!part.apps?.[id] && JSON.stringify(mine) !== JSON.stringify(sent!);
    let take = part;
    if (edited) {
      const store = crdt.seed(slice(part, id));
      crdt.edit(store, sent!, mine);
      take = { ...part, ...(crdt.snapshot(store) as Slice) };
    }
    const now = library.apply(within(library.snapshot(), id, take));
    const held = new Set(library.conflicts().map((x) => x.id));
    library.keepBoth((part.conflicts ?? []).filter((x) => !held.has(x.id))); // two people edited one field: the other version is kept, as everywhere else (ADR 0022)
    write(`utopia:shareBase:${id}`, { ...slice(now, id), ...(edited && { data: slice(part, id).data }), members: part.members, roster: part.roster }); // data: what the space holds, so the next round sends what was edited meanwhile
    if (c.role === "owner") {
      write(`utopia:shareAsks:${id}`, part.asks ?? {});
      const reqs = makeRequests(ls()); // recipients' requests (WR6): listed once by id, never decided here
      for (const r of Object.values(part.requests ?? {})) { const p = Request.safeParse(r); if (p.success && p.data.app === id) reqs.add(p.data); }
    }
    const was = JSON.stringify(library.shareOf(id));
    c.role = roleOf(part, c) ?? "viewer";
    if (JSON.stringify(c) !== was) library.setShare(id, c); // moved to a new code, or the owner changed your role
    if (JSON.stringify([library.get(id), raw(id)]) !== before) synced.forEach((f) => f()); // someone changed it: open screens reload
    return true;
  },
  /** A guest's way into `run`: who it is, the pass the owner made for it, and the session it is for (null until let in). */
  guest(id: string) {
    const c = library.shareOf(id), token = c && passOf(library.sharedBase(id), c);
    return c && token ? { caller: { kind: "guest" as const, id: keyOf(c.key) }, token, session: sessionId(c) } : null;
  },
  /** Leaves a shared app; its data stays here. The owner leaving closes the share for everyone. */
  async leave(id: string) {
    const c = library.shareOf(id);
    if (!c) return;
    if (c.role === "owner") await close(c);
    else await library.syncShared(id, true);
    library.setShare(id, null);
  },
  /** Owner: adds a device that asked (or changes a member's role); it can change the data once it's an editor. */
  async admit(id: string, who: string, role: Exclude<Role, "owner">) {
    const was = library.sharedBase(id).members?.[who] ?? library.shareAsks(id)[who], key = was?.key, name = was?.name;
    if (!key) throw new UserError("That device hasn't asked to join");
    const inv = library.sharedBase(id).members?.[who] ? undefined : library.shareAsks(id)[who]?.inv;
    if (inv) spend(inv); // an invite that was made for one person lets one person in
    await library.syncShared(id, false, { ...library.sharedBase(id).members, [who]: { role, key, ...(name && { name }) } });
  },
  /** Removes people by moving the share to a new code; the others follow on their own, the removed can't read or change it any more. */
  async removeMember(id: string, members: string[]): Promise<LiveShare> {
    const c = library.shareOf(id);
    if (!c) throw new UserError("This app isn't shared");
    const { share, base } = await rotate(c, { ...slice(library.snapshot(), id), members: library.sharedBase(id).members }, members);
    library.setShare(id, share);
    write(`utopia:shareBase:${id}`, base);
    return share;
  },
  /** Owner: gives an app's share to another member (by member id); this device stays on as an editor and the others follow to the new code. */
  async handOver(id: string, to: string): Promise<LiveShare> {
    const c = library.shareOf(id);
    if (!c) throw new UserError("This app isn't shared");
    const share = await handOver(c, { ...slice(library.snapshot(), id), members: library.sharedBase(id).members }, to);
    library.setShare(id, share);
    return share;
  },
  /** Sync soon after a change (debounced); quiet on failure: next change or focus tries again. */
  syncSoon: () => (clearTimeout(soon), (soon = setTimeout(() => void library.sync().catch(() => undefined), 1500))),
  onSynced: (f: () => void) => (synced.add(f), () => void synced.delete(f)),
  /** App sources: URLs of a JSON list of packages, or an index of listings ({name, description, utopia, url}) fetched on Get. Last fetch is kept for offline. */
  sources: () => read<string[]>("utopia:sources", []).filter(sourceAllowed), // a build or an administrator can pin catalogs (build.ts, policy.ts)
  setSources: (s: string[]) => write("utopia:sources", s),
  repo: () => read<Listing[]>("utopia:repo", []),
  /** What the last refresh refused: a source whose index changed its signature, lost it, or went back to an older one. */
  sourceWarnings: () => read<string[]>("utopia:sourceWarn", []),
  /**
   * A signed index pins its source to its key (or a key its publisher moved to) and its `at` (no going back to an older index).
   * A pinned source that fails that keeps its last listings. Unsigned sources never pinned work as before.
   */
  async refresh() {
    const before = library.repo(), warn: string[] = [];
    const got = await Promise.all(library.sources().filter(sourceAllowed).map((u) => fetch(u).then((r) => r.json()).then(async (j) => {
      const by = sourceKey(u, j);
      if (by) { // a signed index with a transparency log beside it must be in that log, and the log unbroken (H088); no log: nothing to check
        const log = await fetch(new URL("transparency.log", u)).then((r) => (r.ok ? r.text() : "")).catch(() => "");
        const seen = log && inLog(log, j);
        if (seen && seen !== "ok") warn.push(seen === "broken" ? `App source ${u}'s transparency log was rewritten` : `App source ${u} gave an index its transparency log doesn't list`);
      }
      if (by === false) return warn.push(`App source ${u} changed its signature, so it wasn't updated`), before.filter((p) => p.url?.startsWith(new URL(".", u).href));
      return ((Array.isArray(j) ? j : j.apps) as Listing[]).map((p) => (typeof p?.url === "string" ? { ...p, url: new URL(p.url, u).href, by: by || undefined } : p));
    }).catch(() => [])));
    const ok: Listing[] = got.flat().flatMap((p) => { if (p?.url) return LISTING.safeParse(p).success ? [p] : []; try { return [parsePackage(p)]; } catch { return []; } });
    for (const p of ok) { // the same app re-signed after its key was stolen: trust it again, no prompt
      const have = p.by && library.get(p.utopia.id);
      if (have && library.stolen(p.utopia.id) && p.utopia.rev === rev(have) && follows(library.signer(p.utopia.id), p.by!)) ls().setItem(`utopia:signer:${p.utopia.id}`, p.by!);
    }
    for (const id of library.ids().filter(library.stolen)) // warn only, once: the app and its data stay
      if (!library.inbox().some((n) => n.app === id && n.body === STOLEN)) library.note({ app: id, title: `${library.get(id)?.name ?? id}: publisher key stolen`, body: STOLEN });
    write("utopia:repo", ok);
    write("utopia:sourceWarn", warn);
    return ok;
  },
  /** The full package behind a listing: index entries are downloaded on demand. */
  fetchApp: async (p: Listing): Promise<UtopiaPackage> => {
    if (!p.url) { // a phone ships the spec 2 files in its binary: compile one the way a download is, or its computed values and functions never reach the runtime
      if ((p as { spec?: unknown }).spec !== "2") return p;
      const { app, rev: hash } = catalogFile(p);
      app.utopia.rev = hash;
      return app;
    }
    // the signature and rev are checked on the file exactly as published (spec 1 or 2), then it is compiled; revOf ignores a claimed rev,
    // so a swapped file can't just claim the listed one. The installed copy keeps that rev, so it matches its listing after a reload.
    const { app: got, signer, rev: hash } = catalogFile(parseText(await (await fetch(p.url, { cache: "no-cache" })).text()), p.by); // JSON or YAML
    if (got.utopia.id !== p.utopia.id || (p.utopia.rev && hash !== p.utopia.rev)) throw new UserError("This download doesn't match its listing");
    got.utopia.rev = hash;
    if (p.by && !(signer && (follows(p.by, signer) || follows(signer, p.by)))) throw new UserError("This download doesn't match its listing"); // a signed index's apps are its signer's
    return got;
  },
};
setLibrary(library); // the lower packages reach the library through the port (ADR 0097)
setNostrIo(nostrIo); // so does the Nostr transport (runtime cannot import packages/sync)
declare module "@utopia/util/libraryPort" { interface LibraryPort extends Lib {} }
type Lib = typeof library;
/** Passes (ADR 0047) start from this person's devices (the ring) and from the shares this device owns; nothing else. */
tokens.trust.roots = () => [...passRoots(), ...Object.values(library.shares()).filter((c) => c.role === "owner").map((c) => c.owner)];

/** An app in Discover: a full package, or an index entry whose `url` holds it; `by` is the key that signed its index. */
export type { Listing };
/** A listing that points at its file (`url`) is shown before that file is checked: its card fields must at least be what they claim. */
export const LISTING = z.looseObject({
  url: z.string().url(), name: z.string().min(1).max(200), description: z.string().max(4000).optional(),
  utopia: z.looseObject({ id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/), icon: z.string().max(32).optional(), color: z.string().max(32).optional(), category: z.string().max(40).optional(), permissions: z.array(z.string()).optional() }),
});
export const STOLEN = "Its publisher reported the key that signed it stolen. It still works; update to the re-signed copy from its source.";
/** A source index's signer ("" unsigned and never pinned), or false: tampered, unsigned or re-signed after it was pinned, a stolen key, or older than the last. */
function sourceKey(u: string, j: { at?: unknown; signature?: Signature }): string | false {
  const pin = read<{ key: string; at: number } | null>(`utopia:source:${u}`, null), key = Array.isArray(j) ? null : verify(j), at = typeof j.at === "number" ? j.at : 0;
  if (key === false || (!key && pin)) return false;
  if (!key) return "";
  learn(j.signature?.keys);
  if (stolen(key) || (pin && (!follows(pin.key, key) || at < pin.at))) return false;
  write(`utopia:source:${u}`, { key, at });
  return key;
}

export * from "./nativeExports"; // the one device -> native edge, kept in its own file (scripts/pkg-graph.mjs BLOCKED)
export * from "./sharing"; // the sharing seam (links, files, incoming, receive) moved out; same names from here
