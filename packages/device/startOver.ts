import { library, whoAmI } from "@utopia/device/device";
import { backupText, makeBackup, notIn, parseBackup, type Backup } from "@utopia/device/backup";
import { plan, targetName } from "@utopia/device/backups";
import { mayMoveLocks } from "@utopia/sync/applock";
import { apply, approveDevice, askList, codeMark, info, learnCode, rooms, SORT, turnOn, validRecovery } from "@utopia/sync/devicesync";
import { endPasskeys, googleFile } from "@utopia/sync/google";
import { fetchBlob } from "@utopia/sync/blobs";
import { readFile } from "@utopia/sync/folder";
import { homeStore } from "@utopia/sync/sealed";
import { openFolder } from "@utopia/sync/store";
import { blobHome, kept, named } from "./mediaStore";
import { keepBack } from "@utopia/sync/hold";
import { load, take, type Unsent } from "@utopia/runtime/session/crdt";
import { openDelta } from "@utopia/runtime/session/deltas";
import { newCode, open, openFor, space2, type Io } from "@utopia/runtime/session/sync";
import { canon, tryParse } from "@utopia/util/json";
import { UserError } from "@utopia/util/say";
import { ls } from "@utopia/util/store";

/**
 * Starting over under a new sync code (ADR 0168): somebody else may have had a device open, so removing it isn't enough. Each kept device first keeps a checked copy of its library, then takes the
 * new code; the first one makes it and, with device keys on, lets the others in and prints a new recovery key. It is one way for a relay, Nostr, a Google account and a folder. Nothing is deleted on the way: every device carries its own library over, unsent changes included.
 */
type Kept = { id: string; name: string; as?: string; here?: true; out?: true }; // `as`: its id on the new list; `here`: the person says it is over (no list says so); `out`: they go on without it
/** What is saved. `from` marks the code that is left (it opens nothing); `moved`: when this device took the new one, which is kept only where the sync code always is. */
export type Over = { v: 1; since: number; first: boolean; /** device keys were on: they are again, else the person approves nobody and ticks devices off */ keys?: boolean; from: string; copy: boolean; moved: number; /** files this device couldn't fetch before the new code, by app */ lacks?: Lacks; push?: number; devices: Kept[] }; // `push`: how many addresses for notifications were dropped
export type OverStep = "copy" | "code" | "folder" | "join" | "devices" | "paper" | "sync" | "done";
type Now = { at: string; folder: boolean; keys: boolean; /** on a list, and not let in yet */ waits: boolean; listed: { id: string; seen: number }[]; paper: boolean; synced: number };

/** Which step is next and which devices are still missing. Only calculates. */
export function overStep(o: Over, now: Now): { step: OverStep; missing: { id: string; name: string }[] } {
  const came = (d: Kept) => !!d.out || !!d.here || now.listed.some((x) => x.id === d.as && x.seen > 0), missing = o.first ? o.devices.filter((d) => !came(d)).map(({ id, name }) => ({ id, name })) : [];
  const keyed = o.first ? !!o.keys : now.keys || now.waits, fresh = now.synced > o.moved;
  const bare = (): OverStep => (!fresh ? (now.folder ? "folder" : "sync") : missing.length ? "devices" : "done"); // the new place first: the others start from it
  const next = (): OverStep => {
    if (!o.copy) return "copy";
    if (now.at === o.from || (o.first && keyed && !now.keys)) return "code";
    if (!keyed) return bare();
    if (!now.keys) return "join";
    if (missing.length) return "devices";
    return o.first && !now.paper ? "paper" : !fresh ? "sync" : "done";
  };
  return { step: next(), missing };
}

const KEY = "utopia:startOver", COPY = "utopia:startOverCopy", OWN = "utopia:startOverOwn";
/** Where this library meets the person's other devices; `relay` is empty for a folder. */
const cfg = () => library.syncConfig() ?? (library.folderAt() ? { relay: "", code: library.vaultCode() } : null);
/** It has met other devices under its code, so somebody with a lost one may have written into it. */
export const hasSynced = () => library.syncedAt() > 0 || library.folderAt() > 0 || !!ls().getItem("utopia:nearAt");
/** Whether a single device can be removed here. Without a list there is none to take it off: losing one leads straight to `startOver`. */
export const canRemove = () => info(cfg()).status !== "off";
const saved = () => tryParse<Over | null>(ls().getItem(KEY), null), save = (o: Over) => ls().setItem(KEY, JSON.stringify(o));
const now = (): Now => { const i = info(cfg()); return { at: codeMark(library.vaultCode()), folder: !cfg()?.relay, waits: i.status === "waiting", keys: i.status !== "off" && i.status !== "waiting", listed: i.devices, paper: i.recovery && validRecovery(), synced: cfg()?.relay ? library.syncedAt() : library.folderAt() }; };
const near = async () => void (await import("@utopia/sync/nearbyHere")).startNearby(); // its tag comes from the code

/** What is typed from here on counts as an edit: the store has everything up to now. */
const takeCode = (to: { relay: string; code: string }) => { const now = JSON.stringify(library.snapshot()); library.setSync(to); ls().setItem("utopia:syncBase", now); }; // read before: under the new code the app locks are wrapped anew, and that has to go out

/** Where a starting-over stands, for as long as it isn't finished; null when there is none. */
export const startingOver = () => { const o = saved(); return o && { first: o.first, since: o.since, lacks: o.lacks ?? [], ...overStep(o, now()) }; };
/** The library as it was before, readable on this device until `finishOver`: for the restore screen. */
export const overCopy = (): Backup | null => { const t = ls().getItem(COPY); return t ? parseBackup(t) : null; };

/** Keeps the copy, reads it back, opens it and compares it with the library; throws and changes nothing else when it isn't the same. Returns what it leaves out (backup.ts `notIn`). */
function keepCopy(o: Over) {
  const was = makeBackup(), text = backupText(true, 0);
  ls().setItem(COPY, text);
  const back = overCopy(), data = { ...back?.data, ...Object.fromEntries((back?.left ?? []).map((l) => [l.id, l.data])) };
  if (ls().getItem(COPY) !== text || canon(data) !== canon(was.data)) throw new UserError("Couldn't keep a copy on this device");
  save({ ...o, copy: true });
  return notIn(was);
}
const fresh = (first: boolean, devices: Kept[]): Over => ({ v: 1, since: Date.now(), first, keys: info(cfg()).status !== "off", from: codeMark(library.vaultCode()), copy: false, moved: 0, devices });

type Names = Record<string, [{ n?: [unknown] }]>;
/** Without a list: the names of the devices that ever wrote into this library, the lost one's too, to choose from. A device that never wrote isn't there. */
export const devicesKnown = () => { const d = (library.nearWire() as { crdt: [[{ d?: [Names] }]] }).crdt[0][0].d?.[0] ?? {}; return [...new Set(Object.values(d).map((x) => String(x[0].n?.[0] ?? "").slice(0, 60)))].filter((n) => n && n !== whoAmI()); };
/** Begins, on the device in hand, with the devices the person keeps (ids from `info(c).devices`; without a list, their names); called again it goes on with the copy. Call it before the removal, so that it stays named if the app is closed in between. */
export function startOver(keep: string[]) {
  const c = cfg();
  if (!c) throw nowhere();
  const had = saved();
  if (had?.first && had.copy && startingOver()?.step !== "done") return notIn(overCopy()!); // the copy from before stays the one
  const all = info(c).status === "off" ? keep.map((name) => ({ id: name, name, me: false })) : info(c).devices, o = had?.first && !had.copy ? had : fresh(true, all.filter((d) => !d.me && keep.includes(d.id)).map(({ id, name }) => ({ id, name })));
  save(o);
  return keepCopy(o);
}
type Lacks = { app: string; n: number }[];
/** How many of these files each app has, by its name. Only calculates. */
const byApp = (files: string[], name: (id: string) => string): Lacks => [...new Set(files.map((f) => f.slice(2, f.lastIndexOf("-"))))].map((id) => ({ app: name(id), n: files.filter((f) => f.slice(2, f.lastIndexOf("-")) === id).length }));
/**
 * Pictures, recordings and files this device lacks come here first, from the storage and the folder: the lost device may still get in there and delete them, and a new folder is filled from this device.
 * Returns the ones the apps name and that couldn't be fetched. What only History names may be gone already, so it is fetched where it still is and not missed.
 */
async function fetchFiles(code: string): Promise<string[]> {
  const away: string[] = [], lacks: string[] = [], none = () => null;
  for (const n of named(true)) if (!(await kept.get(n))) away.push(n);
  if (!away.length) return [];
  const home = await blobHome(true).catch(none), s = await openFolder(true).then((f) => homeStore(f, code)).catch(none);
  for (const n of away) {
    let b: Uint8Array | null = null;
    if (home) for (const k of library.mediaKeys()) b ??= await fetchBlob(home, k, n).catch(none);
    if (s) b ??= await readFile(s, n).catch(none);
    if (!b || !(await kept.put(n, b, "").then(() => kept.get(n), none))) lacks.push(n);
  }
  const now = named(false);
  return lacks.filter((n) => now.has(n));
}
/** The new code, device keys if they were on, and this device as the first on a new list. Throws, with nothing changed, while files can't be fetched; `startingOver().lacks` counts them, and `without` goes on. False: the person refused the device check for the app locks. Cut short, it is done again with another code, as nobody has this one yet. */
export async function takeNewCode(without = false): Promise<boolean> {
  const c = cfg();
  let o = saved();
  if (!o || !c || startingOver()?.step !== "code") throw new UserError("Nothing is waiting for a choice");
  if (!(await mayMoveLocks(library.ids()))) return false;
  const lacks = byApp(await fetchFiles(c.code), (id) => library.get(id)?.name ?? id);
  save((o = { ...o, lacks: lacks.length ? lacks : undefined }));
  if (lacks.length && !without) throw new UserError("These files couldn't be fetched to this device: {what}. They lie in your storage, where a lost device may delete them, or only on another of your devices. Connect this device and try again, or go on without them", { what: lacks.map((x) => `${x.app} (${x.n})`).join(", ") });
  const push = o.push || library.push.tokens().length;
  library.push.tokens().forEach(library.push.forget); // the lost phone's is among them, and nothing says which
  learnCode(c.code);
  takeCode({ relay: c.relay, code: newCode() });
  save({ ...o, moved: Date.now(), push });
  void near();
  if (o.keys) await turnOn(cfg(), whoAmI(), () => library.sync());
  else if (c.relay) await library.sync(true); // a folder waits for a new, empty one
  if (c.relay === "google") await endPasskeys(); // the new file was read back by then
  return true;
}
/** The way in for every code that comes from another device. Has this one synced before: its own copy first, then the code; then it waits for approval where there is a list, for the new folder, or starts from the new place at once. The code it left is the way back. False: the device check was refused. */
export async function comeOver(to: { relay: string; code: string }): Promise<boolean> {
  const had = saved(), o = { ...(had ?? fresh(false, [])), first: false, devices: [] }, was = cfg();
  if (had?.moved && to.code === library.vaultCode()) return library.setSync(to), true; // the code it already took, entered again or synced with: the first device stays the first
  if (codeMark(to.code) === o.from) return library.setSync(to), giveUpOver(); // the code it has, or had: nothing starts over
  if (!had && !hasSynced()) return library.setSync(to), true; // a new device, or one that was always alone: all it has is its own
  if (!o.copy) keepCopy(o);
  if (!(await mayMoveLocks(library.ids()))) return false;
  if (was) learnCode(was.code);
  ls().setItem(SORT, codeMark(to.code)); // first, so that nothing goes out unsorted
  takeCode(to);
  save({ ...o, copy: true, moved: Date.now() });
  void near();
  await bringOver().catch((e) => { if (to.relay && info(cfg()).status !== "waiting") throw e; }); // a folder: the new one is chosen next
  return true;
}
type Own = Record<string, [Record<string, [unknown, string]>]>;
type Cells = Record<string, [Record<string, [Record<string, [unknown, string]>]>]>;
const nowhere = () => new UserError("Not synced: none of your devices or relays could be reached");
/** What lies at the new place: the library as the person's other devices have it. A folder that is still the old one doesn't open under this code, and says so. */
async function there(c: { relay: string; code: string }) {
  const out = load(), put = (x: unknown) => { if (x) take(out, x as never, undefined, { mirror: true }); };
  if (c.relay) await fromRelay(c, put);
  else put(tryParse<object | null>((await (await homeStore(await openFolder(true), c.code))?.read("utopia.crdt.json")) ?? null, null));
  if (!out.hasTables()) throw nowhere();
  return out;
}
async function fromRelay(c: { relay: string; code: string }, put: (x: unknown) => void) {
  const s = space2(c.code), io: Io | null = c.relay === "google" ? await googleFile(true, c.code) : rooms(c.relay, true)!(s);
  if (!io) throw nowhere();
  const log = await io.pull?.(0), one = log?.deltas ? undefined : await io.get();
  if (log?.deltas) for (const x of [log.snap && open(s.key, log.snap.blob, s.id, log.snap.rev), ...log.deltas.map((d) => ({ crdt: openDelta(s.key, d.blob, s.id, d.rev) }))]) put(x);
  if (one?.blob) put(openFor(s, one.blob, one.rev));
}
/**
 * The first round of a device that came over; every later one is an ordinary sync. Under the old code the lost device may have written into what this one took in, so the library starts from the
 * new place. What was typed here and never sent comes in by itself: this device noted it, cell by cell. Everything else the others lack waits in Devices until the person takes or drops it (hold.ts).
 */
export async function bringOver(): Promise<boolean> {
  const c = cfg();
  if (!c || ls().getItem(SORT) !== codeMark(c.code)) return library.sync();
  await askList(c, whoAmI());
  const status = info(c).status;
  if (status === "on" ? !apply(c.code) : status !== "off") return library.sync(); // no key yet, or a question: it says what it waits for
  const theirs = await there(c), all = (library.nearWire() as { crdt: [[Cells]] }).crdt, typed = tryParse<{ cells?: Unsent[] }>(ls().getItem("utopia:unsent"), {}).cells ?? [];
  const had = tryParse<{ at: string; mine: Own } | null>(ls().getItem(OWN), null), mine: Own = had?.at === codeMark(c.code) ? had.mine : {}; // from a try the app was closed in: the library no longer has them, or not all
  for (const [r, k, , stamp] of typed) { const x = all[0][0].j?.[0][r]?.[0][k]; if (x?.[1] === stamp) (mine[r] ??= [{}])[0][k] = x; }
  ls().setItem(OWN, JSON.stringify({ at: codeMark(c.code), mine }));
  keepBack(theirs, all, undefined, undefined, "came"); // everything first, mine too: if the app stops here, nothing is gone
  ls().setItem("utopia:crdt", JSON.stringify(theirs.getMergeableContent()));
  ls().setItem("utopia:syncBase", JSON.stringify(library.snapshot())); // so that what this device shows isn't taken for an edit
  library.nearTake({ crdt: [[{ j: [mine] }], [{}], 1] });
  ls().removeItem(SORT);
  ls().removeItem(OWN); // last: until then a second try needs them
  return library.sync();
}
/** Lets one of the kept devices in on the new list; `request` is its id in `asks(c)`. Returns the line with the number to compare. */
export async function letOver(id: string, request: string): Promise<string> {
  if (!saved()?.devices.some((d) => d.id === id)) throw new UserError("That device isn't on the list any more");
  const said = info(cfg()).devices.some((d) => d.id === request) ? "" : await approveDevice(cfg(), request), o = saved();
  if (o) save({ ...o, devices: o.devices.map((d) => (d.id === id ? { ...d, as: request } : d)) });
  return said;
}
/** Without a list nobody can report it: the person says this one has the new code. */
export function cameOver(id: string) { const o = saved(); if (o) save({ ...o, devices: o.devices.map((d) => (d.id === id ? { ...d, here: true } : d)) }); }
/** The person goes on without this one: what it hasn't sent stays on it alone. */
export function goWithout(id: string) { const o = saved(); if (o) save({ ...o, devices: o.devices.map((d) => (d.id === id ? { ...d, out: true } : d)) }); }
/** What a new sync code doesn't change, for the person to look after: apps shared with others, the folder and the backup place in use, the AI key, and phones that have to turn push on again. `google`: the lost device stays signed in to the account until Google ends that; it can't read the new file, but it can delete it. */
export const overElsewhere = () => ({ shares: Object.keys(library.shares()).map((id) => library.get(id)?.name ?? id), folder: ls().getItem("utopia:folderName") ?? "", backups: plan().to === "file" ? "" : targetName(plan().to), ai: !!library.key(), push: saved()?.push ?? 0, google: cfg()?.relay === "google" });
/** Gives it up; false once the new code is in use: from then on it only goes forward. */
export function giveUpOver(): boolean {
  const o = saved();
  if (o && codeMark(library.vaultCode()) !== o.from) return false;
  for (const k of [COPY, KEY, SORT, OWN]) ls().removeItem(k);
  return true;
}
/** Ends it and lets the copy go; only when every step is through. */
export function finishOver(): boolean {
  if (startingOver()?.step !== "done") return false;
  for (const k of [COPY, KEY, OWN]) ls().removeItem(k);
  return true;
}
