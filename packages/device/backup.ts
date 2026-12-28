import { AppState } from "react-native";
import { UserError, w } from "@utopia/util/say";
import { parseJson, tryParse } from "@utopia/util/json";
import { localDay } from "@utopia/util/date";
import type { JsonObject } from "@utopia/a2ui";
import { comesShut, isHeldBack, isSealed, isShut, opensWith, unfinished, wouldLockOut } from "@utopia/sync/applock";
import { library } from "@utopia/util/libraryPort"; import { onSaveFailed } from "@utopia/net/failed";
import { counts, dropData, keepOpen, notStored, putData, raw, whichNewer } from "@utopia/device/device";
import { filesIn, homeFolders, Unopened, type Snapshot } from "@utopia/sync/folder";
import type { HomeFolder } from "@utopia/util/homeFolder";
import { only, type FieldsIn } from "@utopia/util/snapshot";
import { HOMES } from "@utopia/device/home";
import { leftOut } from "@utopia/device/mediaStore";
import { dataVersionOf, parsePackage, type UtopiaPackage } from "@utopia/runtime/package"; import { AppRuntime } from "@utopia/runtime/runtime"; import { confirmSynced } from "@utopia/spec/src/migrate";
import { startersNow } from "@utopia/runtime/startersLoad";
import { v1to2, v2to1 } from "@utopia/spec/src/v1to2";
import { admit, type Signed } from "@utopia/spec/sign";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { differ, union } from "@utopia/runtime/session/crdt";
import { plain } from "@utopia/runtime/session/counted";
import { open, seal } from "@utopia/runtime/session/sync";
import { fileSpaces, noteFor, takeNote } from "@utopia/sync/devicesync";
import { sendFile } from "@utopia/sync/files";
import { isObj } from "@utopia/util/obj";
import { managedApps, managedIds, withoutManaged } from "@utopia/net/manage";
import { ls } from "@utopia/util/store";

/**
 * Everything on this device in one file: every app and its data, the order, grants, pins, home folders and the home layout.
 * Never the sync code, History or a secret (AI key, logins, tokens): those stay on the device (the secrets decision (ADR 0108)). A `vault` an older file carries is ignored. A locked app's data stays sealed, with its key wrapped by the sync key (`locks`): restoring it needs that sync code.
 * Consent is per device: as with sync, importing allows only apps that need no permissions; the rest ask on first open.
 */
export type Backup = Pick<Snapshot, FieldsIn<"backup">> & { utopia: "backup"; v: 1; at: number; pinned: string[]; folders: HomeFolder[]; home?: string; left?: LeftOut[]; workspace?: number; unsealed?: string[]; past?: true }; // `workspace`: apps of a managed workspace that are not in it; `past`: a point in History, never in a file; older files have no folders or locks; `left` is never in a file: what reading it set apart
/** An app today's check refuses: never opened or granted, its file and data kept as they came. */
export type LeftOut = { id: string; name: string; pkg: unknown; data?: unknown; lock?: unknown; ring?: object };


/** Apps as a backup file holds them (spec 2): the library and the sync store hold them as they run, which parseBackup leaves out as an old format. */
export const fileApps = (apps: object) => Object.fromEntries(Object.entries(apps).map(([id, p]) => [id, v1to2(p as never) as never]));
/** What a backup holds only by name (files an app keeps) or not at all (a managed workspace's apps), counted so the screen can say it. */
const KINDS = [["pictures", /\.(jpe?g|png|gif|webp|heic|avif)$/], ["recordings", /\.(m4a|mp3|aac|wav|ogg|opus|flac|webm|mp4|m4v|mov)$/], ["models", /\.(glb|gltf)$/], ["files", /./]] as const;
export function notIn(b: { data: unknown; workspace?: number }) {
  const n = { pictures: 0, recordings: 0, models: 0, files: 0, workspace: b.workspace ?? 0 };
  for (const f of filesIn(b.data)) n[KINDS.find(([, ext]) => ext.test(f))![0]]++;
  return n;
}
export function makeBackup(): Backup {
  const all = library.snapshot(), s = only(withoutManaged(all), "backup"), theirs = managedApps();
  const workspace = Object.keys(all.apps).filter((id) => theirs.has(id)).length, unsealed = Object.keys(s.apps).filter(unfinished), out = <T,>(m?: Record<string, T>) => Object.fromEntries(Object.entries(m ?? {}).filter(([r]) => !unsealed.includes(r.split("#")[0])));
  for (const id of Object.keys(s.apps).filter(isHeldBack)) { s.data = { ...s.data, [id]: library.data(id) as never }; delete s.locks?.[id]; } // held from sync (431): a backup has it as it is here
  return { utopia: "backup", v: 1, at: Date.now(), ...s, folders: s.folders ?? [], apps: fileApps(s.apps), pinned: library.pinned().filter((id) => !theirs.has(id)), home: ls().getItem("utopia:home") ?? undefined, ...(workspace && { workspace }), ...(unsealed.length && { unsealed, data: out(s.data), locks: out(s.locks) }) };
}

/** The locked apps a backup can't give back: no key in it, wrapped by a sync code that is here, opens them (row 431). */
export const shutIn = (b: Pick<Backup, "apps" | "data" | "locks">) => Object.keys(b.apps).filter((id) => (isSealed(b.data[id]) || b.locks?.[id]) && !opensWith(id, b.data[id], b.locks, new Map()));
/** Said before a backup is saved, by app name; "" when there are none. */
export function shutText(b: Pick<Backup, "apps" | "data" | "locks">): string {
  const names = shutIn(b).map((id) => library.get(id)?.name ?? id).join(", ");
  return names && w("A backup can't open these locked apps: {names}. Set up a sync code, or turn their lock off, before you back up.", { names });
}

/** Said before a restore: the apps that will arrive locked and stay shut here, so the old device is kept (row 431). */
export function comesShutText(b: Pick<Backup, "apps" | "data" | "locks">): string {
  const names = Object.keys(b.apps).filter((id) => comesShut(id, b.data[id], b.locks)).map((id) => (b.apps[id] as { name?: string }).name ?? id).join(", ");
  return names && w("These apps are locked and can't be opened here: {names}. Use the old sync code here if you had one, or turn the lock off on the old device and back up again.", { names });
}

export const backupName = (d = new Date()) => `utopia-backup-${localDay(d.getTime())}.json`;

/**
 * "Encrypt with my sync code": a key of its own from your sync code (not the relay's or the vault's), so any device of yours opens it.
 * Argon2id then labelled HKDF (sync.ts `space2`), marked `k: 2`. A sealed file without it is from an older version: it is left as it is and said so (ADR 0199).
 */
const backupKeys = () => fileSpaces(library.vaultCode()).map((k) => hkdf(sha256, k, undefined, utf8ToBytes("utopia/backup/v2"), 32));
/** The file's text: the backup as is, or `sealed` (its `at` still readable, for the date). Indented for a person; `indent` 0 for the copy the device keeps. */
export const backupText = (sealed = false, indent = 1, b = makeBackup()) => JSON.stringify(sealed ? sealBackup(b.at, b) : b, null, indent);
/** `recovery`: the earlier and current keys for the recovery key alone, so that this one file opens with it (ADR 0168). */
const sealBackup = (at: unknown, b: unknown) => ({ utopia: "backup", v: 1, k: 2, at, sealed: seal(backupKeys()[0], b), recovery: noteFor(library.vaultCode())?.note });
/** A stored backup with its inner seal under today's key; the same text when it has none, has it already, or is from an older version. Throws when no key here opens it. */
export function renewSeal(text: string): string {
  const b = tryParse<unknown>(text, null);
  if (!isObj(b) || typeof b.sealed !== "string" || b.k !== 2) return text;
  if (b.recovery) try { open(backupKeys()[0], b.sealed); return text; } catch { /* an earlier key */ }
  return JSON.stringify(sealBackup(b.at, unseal(b.sealed, b.k)), null, 1);
}
function unseal(sealed: string, k: unknown): unknown {
  if (k !== 2) throw new UserError("This backup was made by an older Utopia, and this one can't open it. The file stays as it is");
  try {
    for (const key of backupKeys()) try { return open(key, sealed); } catch { /* sealed before the key changed */ }
  } catch { /* no sync code here: no key to try */ }
  throw new Unopened("This backup is encrypted with another sync code. Join your other devices with that code (Settings → Storage), then try again.", sealed);
}
/** The last backup no key here opened, when the recovery key could: the note beside it, and how to try again. */
let shut: { note: string; again: () => Backup | Promise<Backup> } | undefined;
export const needsKey = () => !!shut;
export const waitForKey = (note: unknown, again: () => Backup | Promise<Backup>) => void (shut = typeof note === "string" && note ? { note, again } : undefined);
export async function openWithKey(text: string): Promise<Backup> {
  if (!shut || !takeNote(text, shut.note)) throw new UserError("That recovery key doesn't open this backup");
  const b = await shut.again();
  shut = undefined;
  return b;
}

/** Reads a backup file; every app must be a valid package with an intact signature (a backup file is untrusted input). */
const asMade = ({ workspace: n, unsealed: u }: Record<string, unknown>) => ({ ...(Number(n) > 0 && { workspace: Number(n) }), ...(Array.isArray(u) && { unsealed: u as string[] }) }); const emptied = (b: Backup, id: string) => !b.data[id] && !b.unsealed?.includes(id); // emptied: false for entries the file could not hold: what is here stays
export function parseBackup(text: string): Backup { const r = reading(text); for (;;) { const x = r.next(); if (x.done) return x.value; } }
/** The same, only to look (backupProve.ts): the screen gets its turn before each app, and no recovery key is asked for. */
export async function look(text: string): Promise<Backup> { const r = reading(text, true); for (;;) { const x = r.next(); if (x.done) return x.value; await rest(); } }
/** The screen's turn. In the background there is none to draw, and Android stops timers there. */
export const rest = async () => { if (AppState.currentState !== "background") await new Promise<void>((ok) => setTimeout(ok, 0)); };
/** A locked app's earlier keys (`<id>#<key id>`). */
export const ringOf = (locks: unknown, id: string) => Object.fromEntries(Object.entries(isObj(locks) ? locks : {}).filter(([r]) => r.startsWith(`${id}#`)));
/** The file's own fields, unsealed; throws when it isn't a backup this Utopia reads. */
function fieldsOf(text: string, only: boolean) {
  let b: unknown;
  try {
    b = JSON.parse(text);
  } catch {
    throw new UserError(text.trimStart().startsWith("{") ? "This backup file is damaged or cut short" : "That isn't a Utopia backup");
  }
  if (isObj(b) && b.utopia === "backup" && typeof b.sealed === "string") {
    try { b = unseal(b.sealed, b.k); } catch (e) { if (!only) waitForKey((b as { recovery?: unknown }).recovery, () => parseBackup(text)); throw e; }
  }
  b = plain(b);
  if (isObj(b) && b.utopia === "backup" && Number(b.v) > 1) throw new UserError("This backup was made by a newer Utopia. Update Utopia, then restore it");
  if (!isObj(b) || b.utopia !== "backup" || b.v !== 1 || !isObj(b.apps)) throw new UserError("That isn't a Utopia backup");
  return b;
}
/** An app today's check refuses must not stop the others; a wrong id or a broken signature still refuses the whole file. */
function refused(id: string, p: unknown, e: unknown, b: Record<string, unknown>): LeftOut {
  let made: Signed & { utopia?: { id?: string } }; const held = (x: unknown) => (isObj(x) ? x[id] : undefined);
  try { made = (isObj(p) && p.spec ? v2to1(p) : p) as typeof made; } catch { throw e; }
  if (made?.utopia?.id !== id) throw e;
  admit(made, "");
  return { id, name: typeof made.name === "string" ? made.name : id, pkg: p, data: held(b.data), lock: held(b.locks), ring: ringOf(b.locks, id) };
}
function* reading(text: string, only = false): Generator<void, Backup> {
  const b = fieldsOf(text, only), apps: Backup["apps"] = {}, left: LeftOut[] = [];
  for (const [id, p] of Object.entries(b.apps as object)) {
    let pkg; yield;
    try { pkg = parsePackage(p); } catch (e) { left.push(refused(id, p, e, b)); continue; }
    if (pkg.utopia.id !== id) throw new UserError("{name} is filed under the wrong id", { name: pkg.name });
    admit(pkg as Signed, "");
    apps[id] = pkg;
  }
  const mapOf = (x: unknown, ok: (v: unknown) => boolean, of = (id: string) => id) => Object.fromEntries(Object.entries(isObj(x) ? x : {}).filter(([id, v]) => apps[of(id)] && ok(v)));
  const strings = (x: unknown) => (Array.isArray(x) ? x.filter((i): i is string => typeof i === "string") : []);
  const read: { [K in FieldsIn<"backup">]-?: NonNullable<Snapshot[K]> } = { // each field the table puts in a backup is checked here, or this does not compile
    apps, // checked above
    order: [...new Set([...strings(b.order), ...Object.keys(apps)])].filter((id) => apps[id]),
    data: mapOf(b.data, isObj) as Backup["data"], grants: mapOf(b.grants, (g) => g === true) as Backup["grants"],
    folders: homeFolders(b.folders).map((f) => ({ ...f, apps: f.apps.filter((id) => apps[id]) })),
    // with each app's earlier keys (`<id>#<key id>`): entries not saved since the key moved on open with one of those
    locks: mapOf(b.locks, (l) => isObj(l) && Object.values(l).every((x) => typeof x === "string"), (r) => r.split("#")[0]) as NonNullable<Backup["locks"]>,
  };
  return { utopia: "backup", v: 1, at: Number(b.at) || 0, ...read, ...asMade(b), ...(left.length && { left }), pinned: strings(b.pinned).filter((id) => apps[id]), home: typeof b.home === "string" && b.home in HOMES ? b.home : undefined };
}

/** What importing would bring in: how many apps (and how many are new here) and list items. */
export const preview = (b: Backup) => ({
  apps: Object.keys(b.apps).length,
  fresh: Object.keys(b.apps).filter((id) => !library.get(id)).length,
  items: Object.values(b.data).reduce((n, d) => n + counts(d).reduce((m, [, k]) => m + k, 0), 0),
});

/**
 * Merge: your apps and their clashing values win, the backup adds what you lack (merge3 with an empty base; folders you lack, each app staying in yours). Replace: the library becomes the backup.
 * Every app that is touched is kept in History first (Y5), so either can be rolled back.
 */
/** Keeps each app the file holds but today's check refuses, with its data, under `utopia:bad:` (as other unreadable data is), and says so. Throws if it can't be stored, before anything changes. */
export function setAside(b: Backup) {
  for (const l of b.left ?? []) {
    const text = JSON.stringify({ pkg: l.pkg, data: l.data, lock: l.lock, ...(l.lock !== undefined && { ring: l.ring }) }), first = `utopia:bad:backup:${l.id}`, had = ls().getItem(first);
    const key = had === null || had === text ? first : `${first}#${bytesToHex(sha256(utf8ToBytes(text))).slice(0, 8)}`;
    ls().setItem(key, text);
    const title = w("{name} was left out of the restore", { name: l.name });
    if (!library.inbox().some((n) => n.title === title)) library.note({ app: "utopia", title, body: w("It doesn't pass today's checks, so it wasn't opened; its file and data are kept on this device.") });
  }
}

/** The file without the locked copies that would shut an app that is readable here: that app's data stays, no lock comes, and the person is told (row 431). */
function notLockingOut(b: Backup): Backup {
  for (const id of Object.keys(b.apps).filter(isHeldBack)) { // apply leaves a held app's copy as it is: said
    const name = library.get(id)?.name ?? id;
    library.note({ app: id, title: w("{name} stays as it is here", { name }), body: w("{name} isn't syncing here", { name }) });
  }
  const out = Object.keys(b.apps).filter((id) => wouldLockOut(id, b.data[id], b.locks));
  if (!out.length) return b;
  const here = library.snapshot().data, data = { ...b.data };
  for (const id of out) {
    if (here[id]) data[id] = here[id]; else delete data[id];
    library.note({ app: id, title: w("{name} stays as it is here", { name: library.get(id)?.name ?? id }), body: w("The copy that came in is locked, and this device doesn't have its key, so it was not taken. Your entries here stay readable.") });
  }
  return { ...b, data, locks: Object.fromEntries(Object.entries(b.locks ?? {}).filter(([r]) => !out.includes(r.split("#")[0]))) };
}

/** A backup made before a lock would take the lock and the data with it, with no check that it is you: unlock first. And, as `setLock`, not while two versions wait for an answer. */
function mayTakeLocks(b: Backup, ids: string[]) {
  const plain = ids.filter((id) => !isSealed(b.data[id])), shut = plain.find(isShut);
  if (shut) throw new UserError("{name} is locked: unlock it first", { name: library.get(shut)?.name ?? shut });
  if (plain.some((id) => b.apps[id] && whichNewer(id).length)) throw new UserError("Both versions are kept. Open Conflicts to choose.");
}

/** A merge puts the backup's entries beside updated ones, where no update step would reach them again: those steps run on the backup's first. */
const form = (d: unknown) => Number((d as JsonObject | undefined)?.$version) || 0, broughtUp = (old: JsonObject, mine: unknown, app?: UtopiaPackage) => (app && !isSealed(old) && form(mine) === dataVersionOf(app) && form(old) < dataVersionOf(app) ? (confirmSynced(new AppRuntime(app, undefined, {}, true).migrate(old)) as JsonObject) : old);
const yours = (old: JsonObject, mine: unknown) => { const own = new Set<unknown>(); JSON.stringify(mine ?? {}, (_, v) => (v?.id && !v.$demo && own.add(v.id), v)); const copy = parseJson<JsonObject>(JSON.stringify(old)); JSON.stringify(copy, (_, v) => (v?.$demo && own.has(v.id) && delete v.$demo, v)); return copy; }, // an example edited here is no example, whatever the backup says
  upToDate = (b: Backup, how: string, here = library.snapshot()): Backup => (how === "merge" ? { ...b, data: Object.fromEntries(Object.entries(b.data).map(([id, old]) => [id, yours(broughtUp(old, here.data[id], here.apps[id]), here.data[id])])) } : b);

export function restoreBackup(b: Backup, how: "merge" | "replace") {
  let no: unknown; const off = onSaveFailed((e) => (no = e)); no = undefined; setAside(b); // a write the device refuses is only told to the banner: heard here, and thrown at the end
  b = notLockingOut(upToDate(b, how)); // Merge and Replace; the file keeps its copy
  const mine = library.snapshot(), ids = library.ids(), replace = how === "replace";
  const here = replace ? [...(b.left ?? []).map((l) => l.id), ...managedIds()].filter((id) => mine.apps[id]) : []; // a copy already on this device stays as it is, and so do a managed workspace's apps (never in a backup)
  const kept = <T,>(x: Record<string, T> | undefined) => Object.fromEntries(here.flatMap((id) => (x?.[id] === undefined ? [] : [[id, x[id]]]))) as Record<string, T>;
  if (here.length) b = { ...b, apps: { ...b.apps, ...kept(mine.apps) }, order: [...b.order, ...here], data: { ...b.data, ...kept(mine.data) }, grants: { ...b.grants, ...kept(mine.grants) }, locks: { ...b.locks, ...kept(mine.locks) }, pinned: [...b.pinned, ...library.pinned().filter((id) => here.includes(id))] };
  if (replace) for (const id of ids) if (b.apps[id]) admit(b.apps[id] as Signed, library.signer(id)); // a backup can't move an app to another publisher; checked before anything changes
  if (replace) mayTakeLocks(b, ids);
  ids.filter((id) => replace || b.apps[id]).forEach((id) => library.keep(id, "Before an import"));
  const stash = ids.filter((id) => replace && !b.apps[id]).map((id) => [id, library.history(id)] as const); // remove() would take the history of an app the backup lacks
  const apps = replace ? b.apps : { ...b.apps, ...mine.apps }, order = replace ? b.order : [...new Set([...mine.order, ...b.order])];
  const folders = replace ? b.folders : [...(mine.folders ?? []), ...b.folders.filter((f) => !mine.folders?.some((x) => x.id === f.id))]; // apply keeps an app in the first folder that has it
  const synced = parseJson<{ data?: object }>(ls().getItem("utopia:syncBase") ?? "{}").data ?? {};
  for (const id of order) { // pin each new app's publisher, as an install would
    if (mine.apps[id] && !replace) continue;
    const signer = admit(apps[id] as Signed, "");
    if (signer) ls().setItem(`utopia:signer:${id}`, signer);
  }
  const data = keepOpen(replace ? b.data : union(mine.data, b.data) as Record<string, JsonObject>, mine.data) as Record<string, JsonObject>;
  if (!replace) for (const id of Object.keys(data).filter((x) => isSealed(mine.data[x]) || isSealed(b.data[x]))) data[id] = mine.data[id] ?? b.data[id]; // sealed: whole, yours first, never a mix
  const set = replace ? [] : differ({ data: mine.data }, { data: b.data }); // your values stay where both have one; the backup's are kept beside them
  library.apply({ order, apps, data, grants: replace ? b.grants : { ...b.grants, ...mine.grants }, folders, locks: replace ? b.locks : { ...b.locks, ...mine.locks } });
  if (replace && !no) for (const id of ids) { // apply only adds: clear what the backup doesn't have, and only once it is all stored
    if (emptied(b, id)) { if (id in synced && raw(id)) putData(id, {}); else dropData(id); } // synced: as Reset data, an absent entry would not reach the other devices
    if (!b.grants[id]) library.revoke(id);
  }
  startersNow().filter((p) => replace && ids.includes(p.utopia.id)).forEach((p) => library.opensOff(p.utopia.id));
  for (const [id, h] of stash) if (h.length) ls().setItem(`utopia:history:${id}`, JSON.stringify(h));
  const pins = library.pinned(), pinned = (replace ? b.pinned : [...pins, ...b.pinned.filter((id) => !pins.includes(id))]).filter((id) => apps[id]);
  ls().setItem("utopia:pinned", JSON.stringify(pinned));
  if (b.home && (replace || !ls().getItem("utopia:home"))) ls().setItem("utopia:home", b.home);
  else if (replace) ls().removeItem("utopia:home");
  library.keepBoth(set);
  leftOut(filesIn(b.data));
  library.syncSoon(); off(); if (no) throw no; // never "merged" or "replaced" over a refused write
}

/** One app from a backup, as it was at that time: its data (and its file when it is gone from here). What it replaces goes to History first, so it can be undone. */
export function restoreApp(b: Backup, id: string) {
  const pkg = b.apps[id], data = b.data[id], out = b.left?.find((l) => l.id === id);
  if (out) { setAside(b); throw new UserError("{name} doesn't pass today's checks, so it wasn't brought back; it is kept on this device", { name: out.name }); }
  if (!pkg || b.unsealed?.includes(id)) throw new UserError("That app isn't in this backup"); // unsealed: its lock was half done then, so the file has none of its data
  if (isSealed(data)) throw new UserError("That app is locked: restore the whole backup to bring its data back");
  library.keep(id, "Before a restore");
  if (!library.get(id)) library.install(pkg, "", false, true);
  if ((data || emptied(b, id)) && library.save(id, keepOpen({ [id]: data ?? {} }, { [id]: library.data(id) })[id]) === false) throw notStored(id); // never "restored" over a refused write
  if (!b.past) leftOut(filesIn(data));
  library.syncSoon();
}

/** The file goes out the way a shared app does: a download on the web, the Share sheet on a phone. */
export const exportBackup = (sealed = false, text = backupText(sealed)) => sendFile(backupName(), text, "application/json", "Utopia backup");
