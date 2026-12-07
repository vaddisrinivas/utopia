import { del, get, set } from "idb-keyval";
import { davStore, type Store } from "./folder";

/** Web: a real folder on this computer (Chrome/Edge) — e.g. inside Google Drive, OneDrive or Dropbox for desktop — or WebDAV. */
type Handle = {
  name: string;
  entries(): AsyncIterable<[string, { kind: string }]>;
  getFileHandle(n: string, o?: { create: boolean }): Promise<{ getFile(): Promise<Blob>; createWritable(): Promise<{ write(t: string): Promise<void>; close(): Promise<void> }> }>;
  removeEntry(n: string): Promise<void>;
  queryPermission(o: object): Promise<string>;
  requestPermission(o: object): Promise<string>;
};
const RW = { mode: "readwrite" };

export const pickFolder = async () => {
  const pick = (globalThis as unknown as { showDirectoryPicker?: (o: object) => Promise<Handle> }).showDirectoryPicker;
  if (!pick) throw new Error("This browser can't open folders. Use Chrome or Edge, or a WebDAV address.");
  const h = await pick({ ...RW, id: "utopia" });
  await set("utopia:folder", h);
  globalThis.localStorage.setItem("utopia:folderName", h.name);
  return h.name;
};
export const forgetFolder = async () => (await del("utopia:folder"), ["folderName", "dav", "folderBase"].forEach((k) => globalThis.localStorage.removeItem(`utopia:${k}`)));

/** `ask` re-requests access (needs a tap); background syncs skip quietly until then. */
export async function openFolder(ask = false): Promise<Store | null> {
  const dav = JSON.parse(globalThis.localStorage.getItem("utopia:dav") ?? "null");
  if (dav?.url) return davStore(dav.url, dav.user, dav.pass);
  const h = await get<Handle>("utopia:folder");
  if (!h || ((await h.queryPermission(RW)) !== "granted" && !(ask && (await h.requestPermission(RW)) === "granted"))) return null;
  const file = async (n: string) => (await h.getFileHandle(n)).getFile();
  return {
    name: h.name,
    list: async () => {
      const out: string[] = [];
      for await (const [n, e] of h.entries()) if (e.kind === "file") out.push(n);
      return out;
    },
    read: async (n) => (await file(n).catch(() => null))?.text() ?? null,
    write: async (n, t) => {
      const w = await (await h.getFileHandle(n, { create: true })).createWritable();
      await w.write(t);
      await w.close();
    },
    remove: (n) => h.removeEntry(n).catch(() => undefined),
    url: async (n) => URL.createObjectURL(await file(n)),
  };
}
