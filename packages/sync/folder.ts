import type { HomeFolder } from "@utopia/util/homeFolder";
import { UserError } from "@utopia/util/say";
import { shaHex } from "@utopia/util/hash";
import { canon, parseJson } from "@utopia/util/json";
import { only, type FieldName } from "@utopia/util/snapshot";
import { readList, writeJson } from "@utopia/util/store";
// Your library as a folder: every app and its data is a plain JSON file, merged both ways with whatever the folder holds.
// The folder can be anything that syncs: Google Drive, OneDrive, Dropbox or iCloud (via the system picker), a folder
// rclone/Syncthing keeps in sync, or a WebDAV address (`rclone serve webdav gdrive:Utopia`, Nextcloud, Koofr…).
import { utf8ToBytes } from "@noble/hashes/utils.js";
import type { JsonObject } from "@utopia/a2ui";
import type { Lock } from "./applock";
import { b64, basicAuth } from "@utopia/util/bytes";
import { callConnector, type Connector, type Cred } from "@utopia/runtime/connector";
import type { UtopiaPackage } from "@utopia/runtime/package";
import type { MergeableStore } from "tinybase";
import * as crdt from "@utopia/runtime/session/crdt";
import type { HomeStore } from "./sealed";
import { type Keys, openRows, type Rows, sealRows } from "./clashseal";
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("folder");

/** What is where, field by field: packages/util/snapshot.ts. signers are publisher pins (app id → key); folders group apps on the home screen; locks carry locked apps' keys wrapped by the sync key (applock.ts), their data sealed; older snapshots lack them. */
export type Snapshot = {
  order: string[]; apps: Record<string, UtopiaPackage>; data: Record<string, JsonObject>; grants: Record<string, boolean>;
  signers?: Record<string, string>; folders?: HomeFolder[]; locks?: Record<string, Lock>;
  /** Push from outside (N7): each device's Expo push token → its platform and when it last registered, so the always-on runner can reach a closed phone. Merges like any field; stale ones are pruned on read. */
  push?: Record<string, { platform: string; at: number }>;
  revoked?: Record<string, number>; // ADR 0047: withdrawn capability tokens (nonce: when the token would have ended); only grows
  /** Settings that follow you to every device: the language and digit style (device.ts PREFS). A key left out means "match the device". Absent in a snapshot from an older Utopia: keep yours. */
  prefs?: Record<string, string>;
  /** What one's own devices tell each other about shares, each entry signed by its device (device/ownNotes.ts, ADR 0167). Absent: keep yours. */
  notes?: Record<string, { by: string; at: number; sig: string; body: Record<string, unknown> }>;
  /** Workspace records (ADR 0062, ADR 0069): people, groups and devices, so every device checks the same rules. Absent in a snapshot from an older Utopia: keep yours. */
  workspaces?: Record<string, { id: string; owner: string; groups: Record<string, string[]>; people: Record<string, string[]>; devices: Record<string, { person: string; only?: string[] }>; used?: string[] }>;
};
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const complete: Same<keyof Snapshot, FieldName> = true; // a field of the snapshot without a line in the table (or the other way round) does not compile
/** A folder of apps on the home screen. Its name is your text: synced as data, never part of a file name. */
/** Folders as they arrive (another device, a backup, a hand-edited index): well-formed, ids once, each app in one folder at most (the first). */
export const homeFolders = (x: unknown): HomeFolder[] => {
  const ids = new Set<string>(), seen = new Set<string>();
  return (Array.isArray(x) ? x : []).flatMap((f: Partial<HomeFolder> | null) => {
    if (!f || typeof f !== "object" || typeof f.id !== "string" || !f.id || ids.has(f.id)) return [];
    ids.add(f.id);
    const apps = (Array.isArray(f.apps) ? f.apps : []).filter((a): a is string => typeof a === "string" && !seen.has(a) && !!seen.add(a));
    return [{ id: f.id, name: (typeof f.name === "string" && Array.from(f.name.trim()).slice(0, 40).join("")) || "Folder", apps }];
  });
};
import type { Store } from "@utopia/drime/store";
export type { Store };

const APP = ".utopia.json", DATA = ".data.json", INDEX = "utopia.json";
const ids = (names: string[], ext: string) => names.filter((n) => n.endsWith(ext)).map((n) => n.slice(0, -ext.length)).filter((id) => /^[a-z0-9][a-z0-9-]*$/.test(id)); // skips "x (1)" conflict copies
/** A short hash of a file's JSON (not its bytes), so spacing doesn't count and the last-sync copy can be checked too. */
const hash = (json: string) => sum(utf8ToBytes(json));
type Sums = Record<string, string>;
/**
 * The folder as read: the snapshot, the hashes its index vouches for, and the hashes of what was there. `vouch`: the index's own proof. `ended`: files nothing vouches for
 * (no current seal, and no proven index naming their content). `half`: files a round left that never finished, or that aren't whole. `index`: its text as it lay there.
 */
type Seen = { snap: Snapshot; index?: string; sums?: Sums; got: Sums; vouch?: string; ended: Set<string>; half: Set<string> };

/** No key here opens this file; `raw` as it lies there. */
export class Unopened extends UserError { constructor(template: string, readonly raw: string | Uint8Array, values?: Record<string, string>) { super(template, values); } }
type Cut = { raw: string; why: Error };
const uploading = (n: string) => new UserError("{n} is still uploading. If this stays, open Utopia on the device that was syncing last and let it sync once; don't delete or move anything in the folder.", { n });
/** A file's JSON, or why it isn't there whole. A storage that can't be read throws: that says nothing about the file. */
async function open(s: Store, n: string): Promise<{ v: unknown; t: string } | Cut> {
  let t: string | null;
  try { t = await s.read(n); } catch (e) { if (e instanceof Unopened) return { raw: String(e.raw), why: e }; throw e; }
  if (t === null) throw new UserError("{n} is in the folder's list but couldn't be read. Try again in a minute; if it stays, it was moved or deleted.", { n });
  try { return { v: JSON.parse(t), t }; } catch { return { raw: t, why: uploading(n) }; }
}
/** Why the round stops at a file. A seal never proves another code, only that nothing here opens it: once the index or the merge's file did (readIndex tries both), this one is damaged and `givenUp` ends the wait; else it may be either, and nothing is written. */
const told = (s: HomeStore, n: string, { why }: Cut) => (!(why instanceof Unopened) ? why : s.opened?.() ? new UserError("{n} in the folder is damaged or hasn't arrived whole. Nothing on this device is lost. If it stays that way, Utopia writes it anew by itself after about ten minutes: leave everything in the folder as it is.", { n }) : new UserError("{n} in the folder doesn't open: it is sealed with another sync code, or damaged. Nothing on this device is lost. Compare the sync code under Storage with your other devices. If theirs is different, join with their code. If it is the same, the folder is damaged: leave it as it is and choose a new, empty folder on all your devices.", { n }));
/** Whether a file that isn't whole has been the same for so long that whoever wrote it won't finish. Its text then stays beside it (sealed, where the store seals), under a name no round reads. */
async function givenUp(s: HomeStore, n: string, { raw, why }: Cut) {
  if (why instanceof Unopened && !s.opened?.()) return false; // nothing here opened yet: another code's folder, not a damaged file
  if (!(await import("./hold")).waited(n, hash(raw))) return false;
  const aside = `${n}.${hash(raw).slice(0, 8)}.unfinished`;
  await s.write(aside, raw);
  if ((await s.read(aside)) !== raw) throw new UserError("Couldn't save {name} to the folder", { name: aside });
  return true;
}
type Index = (Partial<Snapshot> & { sums?: Sums; vouch?: string }) | null;
/** The index and its text; `v` null when it never came or won't be finished. */
async function readIndex(s: HomeStore, names: string[], half: Set<string>): Promise<{ v: Index; t?: string }> {
  if (!names.includes(INDEX)) return half.add(INDEX), { v: null };
  const f = await open(s, INDEX);
  if ("v" in f) return f as { v: Index; t: string };
  if (f.why instanceof Unopened && names.includes(CRDT)) await open(s, CRDT); // does this code open anything here?
  if (!(await givenUp(s, INDEX, f))) throw told(s, INDEX, f);
  half.add(INDEX);
  return { v: null, t: f.raw };
}
/** Another device finished a round while this one was writing: what is still to be written is no longer right. */
class Moved extends UserError {}
async function unmoved(s: HomeStore, at?: string, mine = new Map<string, string>()) {
  const now = async (n: string) => (await s.read(n).catch((e) => { if (e instanceof Unopened) return String(e.raw); throw e; })) ?? undefined;
  const cameBack = await Promise.all([[INDEX, at] as const, ...mine].map(async ([n, t]) => (await now(n)) === t)); // an index can come back as it was with this round's files replaced
  if (cameBack.includes(false)) throw new Moved("{n} is still uploading. If this stays, open Utopia on the device that was syncing last and let it sync once; don't delete or move anything in the folder.", { n: INDEX });
}
/** An app's file isn't what this round read any more (somebody saved it): it is read again first. A file that changes on and on ends the round; the next one goes on, and nobody is told. */
export class Busy extends Moved {}
async function untouched(s: HomeStore, n: string, read: string | undefined, prev: Seen | null, going = false) {
  if (read === undefined && (!prev || n === INDEX || n === CRDT || prev.half.has(n))) return; // no file of the round's, or one it gave up
  if ((read === undefined || going) && (await s.read(n).catch((e) => { if (e instanceof Unopened) return ""; throw e; })) === null) return; // new here, or gone already
  const f = await open(s, n);
  if (!("v" in f) || hash(JSON.stringify(f.v)) !== read) throw new Busy("{n} is being changed", { n }); // also one that came after this round looked
}

/**
 * Reads the folder. A file that isn't whole, or isn't the one the index holds a hash for, is an upload on its way: the round throws, so a half-synced folder never looks
 * like deletions or passes off old data as new. After a wait (hold.ts `waited`) it counts as `half` instead: its device may never come back, and nobody may be locked
 * out of their own data.
 */
async function load(s: HomeStore, base: unknown, wrote: Sums): Promise<Seen | null> {
  const names = await s.list(), last = (base ?? {}) as Partial<Snapshot>;
  if (!names.includes(INDEX) && (names.includes(CRDT) || !ids(names, APP).length)) return null; // the merge's file has it all; without either, apps are what a first round left
  const half = new Set<string>(), { v: index, t } = await readIndex(s, names, half), r: Reading = { sums: index?.sums, got: {}, ended: new Set(), half, waits: [], wrote };
  if (s.ended?.(INDEX) && !proven(s, index)) r.ended.add(INDEX); // a readable index one of your devices wrote proves itself
  if (tooOld(index) && !r.ended.has(INDEX)) throw new crdt.Past();
  const all = async (ext: string, old: Record<string, unknown> = {}) => Object.fromEntries((await Promise.all(ids(names, ext).map(async (id) => [id, await readOne(s, r, id + ext, old[id])] as const))).filter(([, v]) => v !== undefined));
  const apps = await all(APP, last.apps), data = await all(DATA, last.data);
  if (index) for (const n of alone(apps, data, r)) half.add(n);
  if (r.waits.length) throw r.waits[0]; // after all were looked at: they wait together
  return { ...r, index: t, snap: { ...headOf(index, names), apps, data } as Snapshot, vouch: index?.vouch };
}
/** An index from before 2.8.8: a later one always names the merge's file. */
const tooOld = (index: Index) => !!index && !index.sums?.[CRDT];
/** Data files with no app that no whole round names: each can be the only copy, so the person is asked (hold.ts). */
const alone = (apps: object, data: object, { half, sums, got }: Reading) => Object.keys(data).filter((id) => !(id in apps) && !half.has(id + APP) && sums?.[id + APP] === undefined && sums?.[id + DATA] !== got[id + DATA]).map((id) => id + DATA);
const headOf = (index: Index, names: string[]) => (index ? { ...only(index, "file"), order: index.order ?? [], grants: index.grants ?? {} } : { order: ids(names, APP), grants: {} });
type Reading = Pick<Seen, "sums" | "got" | "ended" | "half"> & { waits: Error[]; /** what this round itself wrote before another device's index came */ wrote: Sums };
/** One app or data file: its value, and in `r` what to make of it. Undefined: not there whole. */
async function readOne(s: HomeStore, r: Reading, n: string, old: unknown) {
  const f = await open(s, n), want = r.sums?.[n];
  if ("raw" in f) { if (await givenUp(s, n, f)) r.half.add(n); else r.waits.push(told(s, n, f)); return undefined; }
  const got = hash(JSON.stringify(f.v));
  if (late(r.sums, r.wrote, n, got)) return undefined; // the merge's file has both
  r.got[n] = got;
  const waited = async () => (await import("./hold")).waited(n, got);
  if (s.ended?.(n) && (r.ended.has(INDEX) || got !== want) && (!want || got === want || r.ended.has(INDEX) || (await waited()))) r.ended.add(n); // held, not taken; one the index names otherwise may still be on its way, for a while
  else if (onItsWay(f.t, got, want, old)) { if (await waited()) r.half.add(n); else r.waits.push(uploading(n)); }
  return f.v;
}
/** This round's own write, landed after another device's index: over what that one wrote. */
const late = (sums: Sums | undefined, wrote: Sums, n: string, got: string) => !!sums && got === wrote[n] && got !== sums[n];
/** A file other than the index says: an upload on its way, unless somebody else's program wrote the file (no final newline) or the index still holds what this device saw last time (the file changed after: by hand, or a round cut short before the index). */
const onItsWay = (t: string, got: string, want: string | undefined, old: unknown) => !!want && got !== want && t.endsWith("\n") && (old === undefined || hash(JSON.stringify(old)) !== want);
const proven = (s: HomeStore, index: Index) => !!index?.vouch && index.vouch === s.vouch?.(proof(index));
/** What an index's proof covers: all of it but the proof. A sealed file needs none; a readable one can't be told from a removed device's without. */
const proof = (index: object) => JSON.stringify({ ...index, vouch: undefined });

/**
 * Writes only files that changed, so cloud sync clients upload as little as possible, and reads each back. The index,
 * with a hash per file, goes last, so it never vouches for a file that didn't land. No temp file and rename: on phones
 * (expo-file-system) and WebDAV, moving over a file deletes it first, and a missing file looks like a deletion.
 */
async function save(s: HomeStore, next: Snapshot, prev: Seen | null, wire: unknown, was: unknown, wrote: Sums, own: boolean) {
  const mine = new Map<string, string>(), { noteWrote } = await import("./hold");
  const put = async (n: string, v: unknown, old: unknown, had?: string) => {
    const json = JSON.stringify(v), was = JSON.stringify(old);
    if (sameFile(n, v, json, old, was) && !s.stale?.(n)) return had ?? hash(was); // `stale`: written again under today's key, and without an old end
    const t = JSON.stringify(v, null, 1) + "\n"; // the newline tells a file from one written by hand
    await unmoved(s, prev?.index, n === INDEX ? mine : undefined);
    await untouched(s, n, had ?? wrote[n], prev);
    if (own && n !== CRDT && n !== INDEX) noteWrote(prev?.index, n, hash(json));
    await s.write(n, t);
    mine.set(n, t);
    if ((await s.read(n)) !== t) throw new UserError("Couldn't save {name} to the folder", { name: n });
    return (wrote[n] = hash(json));
  };
  const sums: Sums = {};
  for (const [id, p] of Object.entries(next.apps)) sums[id + APP] = await put(id + APP, p, prev?.snap.apps[id], prev?.got[id + APP]);
  for (const [id, d] of Object.entries(next.data)) sums[id + DATA] = await put(id + DATA, d, prev?.snap.data[id], prev?.got[id + DATA]);
  if (prev) await clear(s, next, prev, sums);
  const head = (s: Snapshot, sums?: Sums): object => parseJson(canon({ app: "Utopia", ...only(s, "file"), apps: undefined, data: undefined, sums })); // those two are files of their own. `canon`: same bytes on every device, also of what each has in an order of its own (the locks), which the proof is about
  sums[CRDT] = await put(CRDT, wire, was, prev?.got[CRDT]);
  const index = head(next, sums);
  await put(INDEX, { ...index, vouch: s.vouch?.(proof(index)) }, prev && !vague(prev) && { ...head(prev.snap, prev.sums), vouch: prev.vouch });
}
/** Each device has the merge's content in an order of its own: by the text alone they would write it over in turns. */
const sameFile = (n: string, v: unknown, json: string, old: unknown, was?: string) => json === was || (n === CRDT && json.length === was?.length && canon(v) === canon(old));
/** The files of apps that are gone, and those kept on this device instead (hold.ts): out there they would be asked about on every other one. */
async function clear(s: HomeStore, next: Snapshot, prev: Seen, sums: Sums) {
  const out = async (n: string) => { await untouched(s, n, prev.got[n], prev, true); await s.remove(n); };
  for (const [ext, k] of KINDS) for (const id of Object.keys(prev.snap[k])) if (!(id in next.apps)) { await unmoved(s, prev.index); await out(id + ext); }
  for (const n of [...prev.ended, ...prev.half]) if (n !== INDEX && n !== CRDT && !(n in sums)) { await unmoved(s, prev.index); await out(n); }
}
/** The index isn't there, or nobody vouches for it: what it doesn't name is no deletion. */
const vague = (x: Seen) => x.ended.has(INDEX) || x.half.has(INDEX);
/** The index names exactly this content; undefined: it knows no content. */
const names = (x: Seen, content: unknown) => (x.sums?.[CRDT] === undefined ? undefined : x.sums[CRDT] === hash(JSON.stringify(content)));

const CRDT = "utopia.crdt.json"; // the merge's truth: the CRDT content (crdt.ts). The files above are its readable copy.
/**
 * One round on `store` (this device's edits are in): the folder's content is merged in (one from before 2.8.8 isn't: `Past`), then the folder gets the result: the readable files, only those that changed, and the content. A locked app's file holds only its sealed data.
 * A locked app's questions lie in the content sealed under the app's key (ADR 0206): `keys` has those of the library as it is given, the folder's or this device's.
 * Returns the apps a round that never finished left in doubt.
 */
export async function syncFolder(s: HomeStore, store: MergeableStore, base: unknown, keys: KeysOf = () => ({ seal: () => undefined, open: () => undefined })) {
  const wrote: Sums = {}, from = { files: false };
  for (let i = 0; ; i++) try { return await once(s, store, base, wrote, from, keys); } catch (e) { if (!(e instanceof Moved) || i > 2) throw e; } // from the start, on what that device left
}
/** `from.files`: something in `store` came out of a readable file, in this try or one before. */
async function once(s: HomeStore, store: MergeableStore, base: unknown, wrote: Sums, from: { files: boolean }, keys: KeysOf) {
  const theirs = await load(s, base, wrote), found = await readContent(s, theirs, wrote), its = openContent(found, keys(theirs?.snap)), content = await setAside(s, store, theirs, found, its.content, base);
  crdt.late(content);
  crdt.take(store, content || theirs?.snap || {});
  from.files ||= partly(theirs, content);
  if (theirs && content && names(theirs, found) !== false) from.files = (await edits(store, theirs, seenIn(content, base))) || from.files; // the index vouches for exactly this content: what the files differ by (a hand edit) is taken in, as an edit now
  else if (theirs && !found && lost(theirs)) await fromFiles(store, theirs, base);
  const wire = crdt.wire(store), next = said(wire);
  await save(s, next, theirs, ...closed(wire, keys(next), found, its, !!content), wrote, !from.files); // the readable files say what the content does, also where this device still waits with a value from a clock ahead: anything else would read as an edit by hand
  s.settled?.();
  return unsure(theirs?.half);
}
type KeysOf = (library?: Partial<Snapshot>) => Keys;
/** The content as the engine takes it. What isn't the merge's own (anyone with the login can write there) stays as it is: it is looked at next. */
function openContent(found: unknown, keys: Keys): Omit<ReturnType<typeof openRows>, "content"> & { content: unknown } {
  const c = (found as { crdt?: unknown } | undefined)?.crdt;
  try { const { content, ...x } = openRows(c, keys); return { ...x, content: content === c ? found : { ...(found as object), crdt: content } }; } catch { return { content: found, shut: {}, had: {} }; }
}
/** The content as it is written, and as it was found. `went`: that one went in. */
const closed = (wire: ReturnType<typeof crdt.wire>, keys: Keys, found: unknown, { shut, had }: { shut: Rows; had: Rows }, went: boolean) => [{ ...wire, crdt: sealRows(wire.crdt, keys, went ? shut : {}, had) }, went ? found : undefined] as const;
/** The folder is not one whole round: there is no merge's file, or files are still on their way. */
const partly = (x: Seen | null, content: unknown) => !!x && (!content || unsure(x.half).length > 0 || x.ended.size > 0);
const lost = (x: Seen) => x.half.has(CRDT) || x.half.has(INDEX);
/** The apps a round that never finished left in doubt: device.ts tells the person. */
const unsure = (half?: Set<string>) => [...new Set([...(half ?? [])].flatMap((n) => KINDS.flatMap(([ext]) => (n.endsWith(ext) ? [n.slice(0, -ext.length)] : []))))].sort();
/** The merge's file; undefined when there is none, or none that will ever be whole. */
async function readContent(s: HomeStore, theirs: Seen | null, wrote: Sums): Promise<unknown> {
  const had = await s.read(CRDT).catch((e) => { if (e instanceof Unopened) return e; throw e; });
  const named = !!theirs?.sums?.[CRDT];
  if (!had && !named) return undefined;
  if (typeof had === "string" && had) try {
    const v = JSON.parse(had) as unknown;
    return named && late(theirs!.sums, wrote, CRDT, hash(JSON.stringify(v))) ? void theirs!.half.add(CRDT) : v; // that device's files have what it wrote
  } catch { /* cut short */ }
  const cut: Cut = had instanceof Unopened ? { raw: String(had.raw), why: had } : { raw: had ?? "", why: uploading(CRDT) }; // without it others' edits would count as old, and be written over
  if (!(await givenUp(s, CRDT, cut))) throw told(s, CRDT, cut);
  theirs?.half.add(CRDT);
  return undefined;
}
/** Takes out of the round what must not go in as it is, and keeps it (hold.ts): what nobody vouches for, and what a round that never finished left where the merge's file says otherwise. Returns the content to go on with. */
async function setAside(s: HomeStore, store: MergeableStore, theirs: Seen | null, found: unknown, content: unknown, base: unknown) {
  const bad = isPlanted(s, theirs, found), was = () => seenIn(content, base), go = bad ? undefined : content;
  if (bad || theirs?.ended.size) await holdEnded(store, theirs, bad ? content : undefined, was());
  if (go && theirs?.half.size) await holdHalf(store, theirs, was(), base); // without the merge's file these are the newest there is: they go in (fromFiles)
  if (theirs?.ended.has(INDEX)) theirs.snap = { order: [], grants: {}, apps: theirs.snap.apps, data: theirs.snap.data };
  return go;
}
/** The merge's file comes under an ended key or none, and no index that proves itself names it. */
const isPlanted = (s: HomeStore, theirs: Seen | null, content: unknown) => !!content && !!s.ended?.(CRDT) && (!theirs || theirs.ended.has(INDEX) || !names(theirs, content));
async function holdEnded(store: MergeableStore, theirs: Seen | null, content: unknown, was: Files) {
  const now = theirs ? takeOut(theirs, theirs.ended, { ...was, ...(theirs.ended.has(INDEX) && theirs.snap) }, was) : was;
  (await import("./hold")).keepBack(store, (content as { crdt?: unknown } | undefined)?.crdt, was, now);
}
async function holdHalf(store: MergeableStore, theirs: Seen, was: Files, base: unknown) {
  takeOut(theirs, new Set([...theirs.half].filter((n) => sameAs(theirs, n, base))), was, was); // an old copy of what this device has already is no news
  (await import("./hold")).keepBack(store, undefined, was, takeOut(theirs, theirs.half, was, was), "half");
}
/** `head` with the apps and data of `was`, but for the files in `out`: those as they were read, and gone from `theirs`. */
function takeOut(theirs: Seen, out: Set<string>, head: Files, was: Files): Files {
  const now: Files = { ...head, apps: { ...was.apps }, data: { ...was.data } };
  for (const [ext, k] of KINDS) for (const id of Object.keys(theirs.snap[k])) if (out.has(id + ext)) { now[k]![id] = theirs.snap[k][id]; delete theirs.snap[k][id]; }
  return now;
}
const sameAs = (theirs: Seen, n: string, base: unknown) => KINDS.some(([ext, k]) => { const v = (base as Files | null)?.[k]?.[n.slice(0, -ext.length)]; return n.endsWith(ext) && v !== undefined && theirs.got[n] === hash(JSON.stringify(v)); });
/** What the folder's files say where `held` was written for them, as an edit made now; what this device's own broken-off round left there is none. Returns whether there was any. */
async function edits(store: MergeableStore, theirs: Seen, held: Files) {
  const { snap, sums, got } = theirs, now: Files = { ...(vague(theirs) ? held : snap), apps: { ...snap.apps }, data: { ...snap.data } };
  const coming = (n: string) => theirs.ended.has(n) || theirs.half.has(n) || (!(n in got) && (vague(theirs) || !!sums && n in sums)); // in the index and not in the folder: on its way, not deleted
  for (const [ext, k] of KINDS) for (const [id, v] of Object.entries(held[k] ?? {})) if (!(id in now[k]!) && coming(id + ext)) now[k]![id] = v;
  const { files } = (await import("./hold")).wroteOver(theirs.index);
  for (const [ext, k] of KINDS) for (const id of Object.keys(now[k]!)) if (files[id + ext] && files[id + ext] === got[id + ext]) { if (held[k] && id in held[k]) now[k]![id] = held[k][id]; else delete now[k]![id]; }
  if (!lost(theirs)) now.data = Object.fromEntries(Object.entries(now.data!).filter(([id]) => id in now.apps! || coming(id + APP))); // left behind by a removed app (up to 2.8.9 its entries stayed there): the merge's file has all of it, and nobody typed it
  return crdt.edit(store, held, only(now as Snapshot, "file"), undefined, true).times.length > 0;
}
/** The merge's file is lost: the readable files are what there is. A device that knew the folder takes what changed since as edits; what a new one has otherwise already stays as it is, and the folder's is held. */
async function fromFiles(store: MergeableStore, theirs: Seen, base: unknown) {
  if (base) await edits(store, theirs, only(base as Snapshot, "file"));
  else (await import("./hold")).keepBack(store, undefined, {}, only(theirs.snap, "file"), "half");
}
type Files = Partial<Omit<Snapshot, "apps" | "data">> & { apps?: Record<string, unknown>; data?: Record<string, unknown> };
const KINDS = [[APP, "apps"], [DATA, "data"]] as const;
/** The library as `content` has it. What it still knows of a removed app's entries is no file: read back, it would be an edit by hand. */
function said(content: unknown): Snapshot {
  const all = crdt.load();
  crdt.take(all, content, undefined, { mirror: true, own: true }); // `own`: nothing waits for a clock
  const v = { apps: {}, data: {}, ...(crdt.snapshot(all) as object) } as Snapshot; // the last app put back and removed again leaves neither
  return { ...v, data: Object.fromEntries(Object.entries(v.data).filter(([id]) => id in v.apps)) };
}
/** What the files said when `content` was written; the last round's (`base`) when that can't be told. */
function seenIn(content: unknown, base: unknown): Files {
  try {
    if (content) return only(said(content), "file");
  } catch { /* planted, and no sync content at all */ }
  return only((base ?? {}) as Snapshot, "file");
}

// Media an app keeps (a sound, a recording, a phone's photo) is a plain file in the folder, f-<app>-<hash>.<ext>: named by
// its bytes (sha256), so two devices adding the same file agree on one name. The app id is safe; no user text is ever in a name.
const NAME = "f-[a-z0-9][a-z0-9-]*-[0-9a-f]{16}\\.[a-z0-9]{1,5}", EXT = /^(?:mp3|m4a|aac|wav|ogg|opus|flac|webm|mp4|m4v|mov|jpe?g|png|gif|webp|heic|avif|pdf|txt|csv|zip|glb|gltf)$/;
export const sum = (b: Uint8Array) => shaHex(b, 16);
/** `hash`: the hex sha256 of the bytes (a phone's own digest of the file gives the same as `sum`). */
export const fileName = (app: string, hash: string, ext: string) =>
  `f-${/^[a-z0-9][a-z0-9-]*$/.test(app) ? app : "utopia"}-${hash.slice(0, 16).toLowerCase()}.${EXT.test((ext = ext.toLowerCase())) ? ext : "bin"}`;
/** The media file a reference names: "media:<name>", or a phone's copy ("file:///…/<name>", maybe another phone's). */
export const fileOf = (uri: string) => new RegExp(`^(?:media:|file:.*/)(${NAME})$`).exec(uri)?.[1];
/** Every media file a value names, wherever it sits (a Markdown image too). */
export const filesIn = (v: unknown) => new Set([...JSON.stringify(v ?? null).matchAll(new RegExp(`(?:media:|/)(${NAME})(?![a-z0-9])`, "g"))].map((m) => m[1]));
/** A media file from the folder, or null while it isn't all there: its bytes must give its name. */
export const readFile = async (s: Store, n: string) => {
  const b = await s.readBytes(n);
  return b && n.includes(`-${sum(b)}.`) ? b : null;
};
const BEGUN = "utopia:mediaBegun";
/** `s` for sending media: a file whose sending was cut short (the app ended, the network went) can be there in part, under its name. Until it went up whole it counts as not there, or no device would ever send it again. */
export function untilWhole(s: Store): Store {
  const begun = () => readList<string>(BEGUN);
  return { ...s, list: async () => { const l = await s.list(), part = new Set(begun()); return l.filter((n) => !part.has(n)); }, writeBytes: async (n, b, mime) => {
    writeJson(BEGUN, [...new Set([...begun(), n])]);
    await s.writeBytes(n, b, mime);
    writeJson(BEGUN, begun().filter((x) => x !== n));
  } };
}
/**
 * Uploads the named media files this device holds and the folder lacks; before the data naming them, so no device finds
 * a name without its file. One that won't go up is tried again next round rather than holding back the data. Returns those.
 */
export async function putFiles(s: HomeStore, names: Set<string>, get: (n: string) => Promise<{ bytes: Uint8Array; mime: string } | null>) {
  await s.renew?.(); // before the round, not in it: it has a time limit, and what it sweeps must not come back
  if (!names.size) return [];
  s = untilWhole(s);
  const there = new Set(await s.list()), stuck: string[] = [];
  for (const n of names) {
    const f = there.has(n) ? null : await get(n).catch(() => null);
    if (f) await s.writeBytes(n, f.bytes, f.mime || "application/octet-stream").catch(() => stuck.push(n));
  }
  return stuck;
}

/** Your own files in the folder (photos, videos, music, docs) for apps that ask (perm files). Apps' media files, plain or sealed, are their data: not listed. */
export async function folderFiles(s: Store) {
  const names = (await s.list()).filter((n) => !/\.json(\.[0-9a-f]{8}\.unfinished)?$/.test(n) && !n.startsWith(".") && !fileOf(`media:${n}`) && !/^u-[0-9a-f]{32}\.bin$/.test(n)); // sealed media (blobs.ts) too
  return Promise.all(names.slice(0, 300).map(async (name) => ({ id: name, name, url: await s.url(name) })));
}

/** A listed name; one that isn't encoded as it should be stays as it is. */
const safe = (x: string) => { try { return decodeURIComponent(x); } catch { return x; } };
/**
 * A WebDAV folder: rclone (`rclone serve webdav remote:Utopia --addr :8080`), Nextcloud, Koofr, pCloud and others. A text is written only over the one last read (ADR 0181), by its ETag. A server that says no
 * although the file is as it was (a proxy that alters the ETag, or it knows no If-Match) can't tell: then it is written as on one without ETags.
 */
export const davStore = (base: string, user = "", pass = ""): Store => {
  const root = base.replace(/\/?$/, "/"), auth: Record<string, string> = user ? { authorization: basicAuth(user, pass) } : {};
  const req = async (n: string, init: RequestInit = {}) => fetch(root + encodeURIComponent(n), { ...init, headers: { ...auth, ...(init.headers as object) } });
  const last = new Map<string, { t: string; tag: string }>();
  const put = async (n: string, body: BodyInit, type: string, over?: { t: string; tag: string }): Promise<void> => {
    const go = req(n, { method: "PUT", body, headers: { "content-type": type, ...(over && { "if-match": over.tag }) } }), r = await (over ? go.catch(() => null) : go);
    if (over && !r?.ok) { // 412, no answer, or a server that can't do this (501): the file says what became of it
      const now = await read(n);
      last.delete(n);
      if (now === body) return;
      if (now !== over.t) throw new Busy("{n} is being changed", { n });
      return put(n, body, type);
    }
    if (!r!.ok) throw new UserError("The folder said {status}", { status: r!.status });
  };
  const read = async (n: string) => {
    const r = await req(n), tag = r.headers.get("etag");
    if (r.ok) { const t = await r.text(); if (tag?.startsWith('"')) last.set(n, { t, tag }); else last.delete(n); return t; }
    if (r.status !== 404) throw new UserError("The folder said {status}", { status: r.status }); // only "not there" is no file
    last.delete(n);
    return null;
  };
  return {
    name: new URL(root).host,
    list: async () => {
      const r = await fetch(root, { method: "PROPFIND", headers: { ...auth, depth: "1" } });
      if (!r.ok) throw new UserError("The folder said {status}", { status: r.status });
      return [...(await r.text()).matchAll(/<(?:\w+:)?href>([^<]+)<\//gi)].map((m) => safe(m[1].replace(/\/$/, "").split("/").pop() ?? "")).filter((n) => n && !root.endsWith(`/${n}/`));
    },
    read,
    write: (n, t) => { const over = last.get(n); last.delete(n); return put(n, t, "application/json", over); },
    readBytes: async (n) => {
      const r = await req(n);
      if (!r.ok && r.status !== 404) throw new UserError("The folder said {status}", { status: r.status }); // as for a text
      return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
    },
    writeBytes: (n, b, mime) => put(n, b as Uint8Array<ArrayBuffer>, mime),
    remove: async (n) => { const r = await req(n, { method: "DELETE" }); if (!r.ok && r.status !== 404 && r.status !== 410) throw new UserError("The folder said {status}", { status: r.status }); },
    url: async (n) => root + encodeURIComponent(n),
  };
};

/**
 * Any HTTP storage from a connector's ops: `list` (names, or objects with a `name` via `map`; XML from S3 or WebDAV is read as it is),
 * `get` (`{name}` → the file's bytes), `put` (`{name, data, mime}` with `body: "{data}"`), `delete` (`{name}`), and an optional `url`.
 * So S3 (`sign: sigv4`), Backblaze, MinIO, WebDAV (`PROPFIND`) or your own server are configuration, not code. A missing file (404) reads as null.
 */
export const connectorStore = (c: Connector, cred: Cred, f?: typeof fetch): Store => {
  const cc: Connector = { ...c, ops: { ...c.ops, ...(c.ops.get && { get: { ...c.ops.get, as: "bytes" as const } }) } }; // a file is bytes, never parsed
  const call = (op: string, args: Record<string, unknown> = {}) => callConnector(cc, op, args, cred, f);
  const missing = (e: unknown) => ((e as { status?: number }).status === 404 ? null : Promise.reject(e));
  const bytes = (n: string) => call("get", { name: n }).then((r) => (r instanceof Uint8Array ? r : r == null ? null : utf8ToBytes(typeof r === "string" ? r : JSON.stringify(r))), missing);
  const put = (name: string, data: Uint8Array, mime: string) => call("put", { name, data, mime }).then(() => undefined);
  return {
    name: c.name,
    list: async () => {
      const r = await call("list");
      const names = typeof r === "string" ? [...r.matchAll(/<(?:\w+:)?(?:Key|href)>([^<]+)</gi)].map((m) => m[1]).filter((x) => !x.endsWith("/")).map((x) => safe(x.split("/").pop() ?? "")) : Array.isArray(r) ? r.map((x) => (typeof x === "string" ? x : String((x as { name?: unknown } | null)?.name ?? ""))) : [];
      return names.filter(Boolean);
    },
    read: async (n) => ((b) => (b ? new TextDecoder().decode(b) : null))(await bytes(n)),
    write: (n, t) => put(n, utf8ToBytes(t), "application/json"),
    readBytes: bytes,
    writeBytes: put,
    remove: async (n) => void (await call("delete", { name: n }).catch(missing)),
    url: async (n) => (c.ops.url ? String(await call("url", { name: n })) : `data:application/octet-stream;base64,${b64((await bytes(n)) ?? new Uint8Array())}`),
  };
};

/** What the `dav` secret holds: a WebDAV address, or (with `connector`) any storage a connector describes: `user` and `pass` are the account's user and token. */
export type DavSecret = { url: string; user?: string; pass?: string; connector?: Connector };
export const openDav = (d: DavSecret): Store => (d.connector ? connectorStore(d.connector, { user: d.user, token: d.pass }) : davStore(d.url, d.user, d.pass));
