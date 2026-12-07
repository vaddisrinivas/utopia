// Your library as a folder: every app and its data is a plain JSON file, merged both ways with whatever the folder holds.
// The folder can be anything that syncs: Google Drive, OneDrive, Dropbox or iCloud (via the system picker), a folder
// rclone/Syncthing keeps in sync, or a WebDAV address (`rclone serve webdav gdrive:Utopia`, Nextcloud, Koofr…).
import type { JsonObject } from "../a2ui";
import type { UtopiaPackage } from "./package";
import { merge3 } from "./sync";

export type Snapshot = { order: string[]; apps: Record<string, UtopiaPackage>; data: Record<string, JsonObject>; grants: Record<string, boolean> };
/** A folder, wherever it lives. */
export type Store = { name: string; list(): Promise<string[]>; read(n: string): Promise<string | null>; write(n: string, t: string): Promise<void>; remove(n: string): Promise<void>; url(n: string): Promise<string> };

const APP = ".utopia.json", DATA = ".data.json", INDEX = "utopia.json";
const ids = (names: string[], ext: string) => names.filter((n) => n.endsWith(ext)).map((n) => n.slice(0, -ext.length)).filter((id) => /^[a-z0-9][a-z0-9-]*$/.test(id)); // skips "x (1)" conflict copies

/** Reads the folder; throws if any file is unreadable (e.g. still uploading), so a half-synced folder never looks like deletions. */
async function load(s: Store): Promise<Snapshot | null> {
  const names = await s.list();
  if (!names.includes(INDEX)) return null;
  const get = async (n: string) => JSON.parse((await s.read(n)) ?? "null");
  const index = await get(INDEX);
  const all = async (ext: string) => Object.fromEntries(await Promise.all(ids(names, ext).map(async (id) => [id, await get(id + ext)] as const)));
  return { order: index?.order ?? [], grants: index?.grants ?? {}, apps: await all(APP), data: await all(DATA) };
}

/** Writes only files that changed, so cloud sync clients upload as little as possible. */
async function save(s: Store, next: Snapshot, prev: Snapshot | null) {
  const put = (n: string, v: unknown, old: unknown) => (JSON.stringify(v) === JSON.stringify(old) ? undefined : s.write(n, JSON.stringify(v, null, 1)));
  await put(INDEX, { app: "Utopia", order: next.order, grants: next.grants }, prev && { app: "Utopia", order: prev.order, grants: prev.grants });
  for (const [id, p] of Object.entries(next.apps)) await put(id + APP, p, prev?.apps[id]);
  for (const [id, d] of Object.entries(next.data)) await put(id + DATA, d, prev?.data[id]);
  for (const id of Object.keys(prev?.apps ?? {})) if (!next.apps[id]) await Promise.all([s.remove(id + APP), s.remove(id + DATA)]);
}

/** One round: three-way merge of this device, the folder, and what both looked like last time. */
export async function syncFolder(s: Store, mine: Snapshot, base: unknown): Promise<Snapshot> {
  const theirs = await load(s);
  const merged = (theirs ? merge3((base ?? {}) as never, mine as never, theirs as never) : mine) as Snapshot;
  await save(s, merged, theirs);
  return merged;
}

/** Your own files in the folder (photos, videos, music, docs) for apps that ask (perm files). */
export async function folderFiles(s: Store) {
  const names = (await s.list()).filter((n) => !n.endsWith(".json") && !n.startsWith("."));
  return Promise.all(names.slice(0, 300).map(async (name) => ({ id: name, name, url: await s.url(name) })));
}

/** A WebDAV folder: rclone (`rclone serve webdav remote:Utopia --addr :8080`), Nextcloud, Koofr, pCloud and others. */
export const davStore = (base: string, user = "", pass = ""): Store => {
  const root = base.replace(/\/?$/, "/"), auth: Record<string, string> = user ? { authorization: `Basic ${btoa(`${user}:${pass}`)}` } : {};
  const req = async (n: string, init: RequestInit = {}) => fetch(root + encodeURIComponent(n), { ...init, headers: { ...auth, ...(init.headers as object) } });
  return {
    name: new URL(root).host,
    list: async () => {
      const r = await fetch(root, { method: "PROPFIND", headers: { ...auth, depth: "1" } });
      if (!r.ok) throw new Error(`The folder said ${r.status}`);
      return [...(await r.text()).matchAll(/<(?:\w+:)?href>([^<]+)<\//gi)].map((m) => decodeURIComponent(m[1].replace(/\/$/, "").split("/").pop() ?? "")).filter((n) => n && !root.endsWith(`/${n}/`));
    },
    read: async (n) => {
      const r = await req(n);
      return r.ok ? r.text() : null;
    },
    write: async (n, t) => void (await req(n, { method: "PUT", body: t, headers: { "content-type": "application/json" } })),
    remove: async (n) => void (await req(n, { method: "DELETE" })),
    url: async (n) => root + encodeURIComponent(n),
  };
};
