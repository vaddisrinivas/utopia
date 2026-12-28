import { File, Paths } from "expo-file-system";
import { filesIn, type Store } from "@utopia/sync/folder";
import { blobName, leftOver } from "@utopia/sync/blobs";
import { removeLarge } from "@utopia/sync/blobs/chunks";
import { openFolder } from "@utopia/sync/store";
import { keepStorage } from "@utopia/sync/persist";
import { appData } from "@utopia/runtime/session/drive";
import { library } from "@utopia/util/libraryPort";
import { tryParse } from "@utopia/util/json";
import { ls, readJson, writeJson } from "@utopia/util/store";
import { over, type Days } from "@utopia/util/time";
import { pick } from "@utopia/util/platform";
import { notOwn, ownOnly } from "@utopia/net/manage";
import { raw } from "./device";

// The media-file store: split out of packages/native/device.ts so device.ts needs nothing from native (ADR 0097).
// Media files (names in folder.ts): what an app picks or records is kept on this device and, up to 25 MB, named by its
// bytes, f-<app>-<hash>.<ext>, so a connected folder gets a copy (library.syncFolder) and other devices fetch it on first use.
// Phones keep it in their documents folder; the web inlines it in the app's data, or with keep:false (long audio) keeps it
// in the browser's own storage. The relay never carries these files: the folder does, and while sync is on, the storage you
// picked holds them sealed (blobs.ts).
export const MEDIA = "utopia.media"; // not "utopia-…": the service worker clears those on each release
export const mediaKey = (id: string) => new URL(`/__media/${id}`, location.origin).href;
export const doc = (n: string) => new File(Paths.document, n);
/** Files a restored backup named but did not hold, so that opening one that is missing says so. */
const LEFT = "utopia:notInBackup";
const left = () => tryParse<string[]>(ls().getItem(LEFT), []);
export const leftOut = (names: Iterable<string>) => ls().setItem(LEFT, JSON.stringify([...new Set([...left(), ...names])]));
export const wasLeftOut = (n: string) => left().includes(n);
/** Files here that nothing names, by when that was first seen: a photo just taken is one until its app has saved, a removed item's stays one. */
const UNNAMED = "utopia:unnamed";
const marks = () => readJson<Record<string, { at: number; n?: number }>>(UNNAMED, {});
export const unnamed = () => Object.keys(marks());
/** File `n` is about to be kept, maybe not for the first time: its wait starts anew, `days` of use longer than a day for one whose app may come later. */
export const taken = (n: string, days = 0) => { const { [n]: was, ...rest } = marks(); if (was || days) writeJson(UNNAMED, days ? { ...rest, [n]: { at: Date.now(), n: (readJson<Days | undefined>("utopia:days", undefined)?.n ?? 0) + days } } : rest); };
const mediaWeb = {
  get: async (n: string) => {
    const r = await (await caches.open(MEDIA)).match(mediaKey(n));
    return r ? { bytes: new Uint8Array(await r.arrayBuffer()), mime: r.headers.get("content-type") ?? "" } : null;
  },
  put: async (n: string, b: Uint8Array, mime: string) => {
    await (await caches.open(MEDIA)).put(mediaKey(n), new Response(b as Uint8Array<ArrayBuffer>, { headers: mime ? { "content-type": mime } : {} }));
    void keepStorage(); // ask the browser to keep it when space runs low
  },
  /** A URL a player can open, or null when it isn't here: an object URL (revoke it when done). */
  url: async (n: string) => {
    const r = await (await caches.open(MEDIA)).match(mediaKey(n));
    return r ? URL.createObjectURL(await r.blob()) : null;
  },
  has: async (n: string) => !!(await (await caches.open(MEDIA)).match(mediaKey(n))),
  size: async (n: string) => (await (await (await caches.open(MEDIA)).match(mediaKey(n)))?.blob())?.size ?? null,
  drop: async (n: string) => void (await (await caches.open(MEDIA)).delete(mediaKey(n))),
};
const mediaPhone = {
  get: async (n: string) => (doc(n).exists ? { bytes: await doc(n).bytes(), mime: doc(n).type ?? "" } : null),
  put: async (n: string, b: Uint8Array, _mime: string) => doc(n).write(b),
  url: async (n: string) => (doc(n).exists ? doc(n).uri : null),
  has: async (n: string) => doc(n).exists,
  size: async (n: string) => (doc(n).exists ? doc(n).size : null),
  drop: async (n: string) => void (doc(n).exists && doc(n).delete()),
};
/** This device's media files, by name. */
const media = () => pick({ web: mediaWeb, native: mediaPhone });
export const kept = { get: (n: string) => media().get(n), put: (n: string, b: Uint8Array, mime: string) => media().put(n, b, mime), url: (n: string) => media().url(n), has: (n: string) => media().has(n), size: (n: string) => media().size(n), drop: (n: string) => media().drop(n) };
/** Media files named here: app data and sync clashes; `all` adds History and Recently removed, which keep this device's copy for a restore. */
export const named = (all: boolean) => filesIn([library.ids().map((id) => [raw(id), all && library.history(id)]), all && library.trash().map((t) => [t.data, t.history]), library.allConflicts()]); // sealed data lists its files
/** Those that may go to the person's own folder and cloud: not the ones only a managed workspace's app names, nor those of the apps in `but`. */
export const namedOwn = (but: ReadonlySet<string> = new Set()) => filesIn([ownOnly(library.ids(), (id) => id).filter((id) => !but.has(id)).map(raw), ownOnly(library.allConflicts(), (c) => c.app).filter((c) => !but.has(c.app))]);
/** Drops media files that no data here names and that were seen so on an earlier day this device was on: from the store, given `rm`, and from this device unless History names them. What Recently removed names stays in both (the store may hold the only copy of a removed app's file). Returns the names to check next round. */
export async function sweep(names: Iterable<string>, rm?: (n: string) => Promise<void>) {
  const data = new Set([...named(false), ...filesIn(ls().getItem("utopia:crdt"))]), days = readJson<Days | undefined>("utopia:days", undefined), had = marks(), at = { at: Date.now(), n: days?.n };
  const loose = [...new Set(names)].filter((n) => !data.has(n)), bin = loose.length ? filesIn(library.trash().map((t) => [t.data, t.history])) : data;
  const nowhere = loose.filter((n) => !bin.has(n)), gone = nowhere.filter((n) => days && had[n] && over(had[n], 1, days));
  const all = gone.length ? named(true) : data, drop = gone.filter((n) => !all.has(n)), stays = (n: string) => !data.has(n) && !bin.has(n) && !(days && drop.includes(n) && over(had[n], 30, days)); // noted for a while after it went here: the store may still have it
  writeJson(UNNAMED, Object.fromEntries([...Object.entries(had), ...nowhere.filter((n) => !had[n]).map((n) => [n, at] as const)].filter(([n]) => stays(n))));
  await Promise.all([...gone.map((n) => rm?.(n)), ...drop.map((n) => kept.drop(n))]);
  return [...data, ...loose.filter((n) => !gone.includes(n))];
}
/** The same for the person's folder or cloud after a round. A device that keeps part of the own sync out (notOwn) doesn't know every file the others name there, so it removes none: another of their devices does. */
export const tidy = async (names: Iterable<string>, rm: (n: string) => Promise<void>) => (notOwn().ids.size ? [...namedOwn()] : sweep(names, rm));
/** Removes file `n` from the store, under the key in use and any before it; a large one with its own pieces. */
export async function dropBlob(home: Store, key: Uint8Array, had: Uint8Array[], n: string) {
  const there = new Set(await home.list());
  for (const k of new Map([key, ...had].map((x) => [blobName(x, n), x])).values()) {
    const at = blobName(k, n), left = leftOver(at);
    if (there.has(at) || left.get().length) await removeLarge(home, k, n, left);
  }
}
/** Where sealed media files go while sync is on: your Google account (when it is your sync), else OneDrive, Dropbox, then your folder (Drime, Drive, WebDAV too). */
export async function blobHome(ask = false): Promise<Store | null> {
  const c = library.syncConfig();
  if (!c) return null;
  const { openCloud } = await import("@utopia/sync/clouds"); // its sign-in code loads only here
  return (c.relay === "google" && (await appData(ask).catch(() => null))) || openCloud("onedrive") || openCloud("dropbox") || (await openFolder(ask).catch(() => null));
}
