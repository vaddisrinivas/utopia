import { File, Paths } from "expo-file-system";
import { filesIn, type Store } from "@utopia/sync/folder";
import { openFolder } from "@utopia/sync/store";
import { keepStorage } from "@utopia/sync/persist";
import { appData } from "@utopia/runtime/session/drive";
import { library } from "@utopia/util/libraryPort";
import { pick } from "@utopia/util/platform";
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
/** Kept in the last minute: maybe not in the app's saved data yet, so no clean-up touches it. */
export const fresh = new Map<string, number>();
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
  drop: async (n: string) => void (await (await caches.open(MEDIA)).delete(mediaKey(n))),
};
const mediaPhone = {
  get: async (n: string) => (doc(n).exists ? { bytes: await doc(n).bytes(), mime: doc(n).type ?? "" } : null),
  put: async (n: string, b: Uint8Array, _mime: string) => doc(n).write(b),
  url: async (n: string) => (doc(n).exists ? doc(n).uri : null),
  drop: async (n: string) => void (doc(n).exists && doc(n).delete()),
};
/** This device's media files, by name. */
const media = () => pick({ web: mediaWeb, native: mediaPhone });
export const kept = { get: (n: string) => media().get(n), put: (n: string, b: Uint8Array, mime: string) => media().put(n, b, mime), url: (n: string) => media().url(n), drop: (n: string) => media().drop(n) };
/** Media files named here: app data and sync clashes; `all` adds History and Recently removed, which keep this device's copy for a restore. */
export const named = (all: boolean) => filesIn([library.ids().map((id) => [raw(id), all && library.history(id)]), all && library.trash().map((t) => [t.data, t.history]), library.conflicts()]); // sealed data lists its files
/** Drops media files no data here names any more: from the store, given `rm`, and from this device unless History names them. Returns the names to check next round. */
export async function sweep(names: Iterable<string>, rm?: (n: string) => Promise<void>) {
  const data = named(false), next = [...data];
  let all: Set<string> | undefined;
  for (const n of names) {
    if (data.has(n)) continue;
    if (Date.now() - (fresh.get(n) ?? 0) < 60_000) next.push(n); // kept just now: maybe not saved yet
    else await Promise.all([rm?.(n), !(all ??= named(true)).has(n) && kept.drop(n)]);
  }
  return next;
}
/** Where sealed media files go while sync is on: your Google account (when it is your sync), else OneDrive, Dropbox, then your folder (Drime, Drive, WebDAV too). */
export async function blobHome(ask = false): Promise<Store | null> {
  const c = library.syncConfig();
  if (!c) return null;
  const { openCloud } = await import("@utopia/sync/clouds"); // its sign-in code loads only here
  return (c.relay === "google" && (await appData(ask).catch(() => null))) || openCloud("onedrive") || openCloud("dropbox") || (await openFolder(ask).catch(() => null));
}
