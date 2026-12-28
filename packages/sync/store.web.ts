import { del, get, set } from "idb-keyval";
import { driveOn, forgetDrive, openDrive } from "@utopia/runtime/session/drive";
import { desktop, onDesktop } from "./desktop";
import { UserError } from "@utopia/util/say";
import { drimeOn, forgetDrime, openDrime } from "./drime";
import { openDav, type Store } from "./folder";
import { secret, setSecret } from "@utopia/net/secrets";
import { ls } from "@utopia/util/store";

/** The Mac app (macFolder.ts): the shell keeps the folder; this is its name, for the screen and to know one was chosen. */
const MAC = "utopia:macFolder";
const macShell = async () => {
  const d = await desktop();
  return d?.has("folderList") ? d : null;
};

/** Web: a real folder on this computer (Chrome/Edge) — e.g. inside Google Drive, OneDrive or Dropbox for desktop — WebDAV, Google Drive itself (drive.ts) or Drime (drime.ts). */
type Handle = {
  name: string;
  entries(): AsyncIterable<[string, { kind: string }]>;
  getFileHandle(n: string, o?: { create: boolean }): Promise<{ getFile(): Promise<Blob>; createWritable(): Promise<{ write(t: string | Uint8Array): Promise<void>; close(): Promise<void> }> }>;
  removeEntry(n: string): Promise<void>;
  queryPermission(o: object): Promise<string>;
  requestPermission(o: object): Promise<string>;
};
const RW = { mode: "readwrite" };

export const pickFolder = async () => {
  const mac = await macShell();
  if (mac) {
    const f = await mac.call<{ name: string } | null>("pickFolder");
    if (!f) throw new UserError("No folder was chosen.");
    ls().setItem(MAC, f.name);
    ls().setItem("utopia:folderName", f.name);
    setSecret("dav", ""); // `openFolder` would go on with the server
    return f.name;
  }
  const pick = (globalThis as unknown as { showDirectoryPicker?: (o: object) => Promise<Handle> }).showDirectoryPicker;
  if (!pick) throw new Error("This browser can't open folders. Use Chrome or Edge, or a WebDAV address.");
  const h = await pick({ ...RW, id: "utopia" });
  await set("utopia:folder", h);
  ls().setItem("utopia:folderName", h.name);
  setSecret("dav", "");
  return h.name;
};
/** The picked folder steps aside for a server. */
export const leaveFolder = async () => (await del("utopia:folder"), await onDesktop("folderForget"), ls().removeItem(MAC), ls().removeItem("utopia:folderName"));
export const forgetFolder = async () => (await leaveFolder(), forgetDrive(), forgetDrime(), setSecret("dav", ""), ["folderBase", "folderAt"].forEach((k) => ls().removeItem(`utopia:${k}`)));

/** `ask` re-requests access (needs a tap); background syncs skip quietly until then. */
export async function openFolder(ask = false): Promise<Store | null> {
  if (driveOn()) return openDrive(ask);
  if (drimeOn()) return openDrime();
  const dav = JSON.parse(secret("dav") || "null");
  if (dav?.url) return openDav(dav);
  const mac = await macShell(), chosen = mac && ls().getItem(MAC);
  if (mac) return chosen ? (await import("./macFolder")).macStore(mac, chosen) : null; // loaded once a folder is in use
  const h = await get<Handle>("utopia:folder");
  if (!h || ((await h.queryPermission(RW)) !== "granted" && !(ask && (await h.requestPermission(RW)) === "granted"))) return null;
  const file = async (n: string) => (await h.getFileHandle(n)).getFile();
  const there = (n: string) => file(n).catch((e) => ((e as Error).name === "NotFoundError" ? null : Promise.reject(e))); // access taken back or the disk gone is not "no such file"
  // createWritable writes a temp file and swaps it in on close, so a reader never sees half a file
  const put = async (n: string, d: string | Uint8Array) => {
    const w = await (await h.getFileHandle(n, { create: true })).createWritable();
    await w.write(d);
    await w.close();
  };
  return {
    name: h.name,
    list: async () => {
      const out: string[] = [];
      for await (const [n, e] of h.entries()) if (e.kind === "file") out.push(n);
      return out;
    },
    read: async (n) => (await there(n))?.text() ?? null,
    write: put,
    readBytes: async (n) => {
      const f = await there(n);
      return f && new Uint8Array(await f.arrayBuffer());
    },
    writeBytes: put,
    remove: (n) => h.removeEntry(n).catch((e) => { if ((e as Error).name !== "NotFoundError") throw e; }), // one that stays fails the round, which tries again: nobody may take it for gone
    url: async (n) => URL.createObjectURL(await file(n)),
  };
}
