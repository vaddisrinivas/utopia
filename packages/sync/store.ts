import { Directory, File, FileMode } from "expo-file-system";
import { drimeOn, forgetDrime, openDrime } from "./drime";
import { openDav, type Store } from "./folder";
import { secret, setSecret } from "@utopia/net/secrets";
import { utf8 } from "@utopia/util/bytes";
import { ls } from "@utopia/util/store";
import { UserError } from "@utopia/util/say";

/** Phones: a folder picked with the system picker (Files on iOS — iCloud, Drive, OneDrive, Dropbox — or any folder on Android), WebDAV, or Drime (drime.ts). */
export const pickFolder = async () => {
  const d = await Directory.pickDirectoryAsync();
  ls().setItem("utopia:folder", d.uri);
  ls().setItem("utopia:folderName", d.name);
  setSecret("dav", ""); // `openFolder` would go on with the server
  return d.name;
};
/** The picked folder steps aside for a server. */
export const leaveFolder = async () => ["folder", "folderName"].forEach((k) => ls().removeItem(`utopia:${k}`));
export const forgetFolder = async () => (setSecret("dav", ""), forgetDrime(), await leaveFolder(), ["folderBase", "folderAt"].forEach((k) => ls().removeItem(`utopia:${k}`)));

/** Android writes over a picked file and leaves the old end behind a shorter one, unless it is opened to be cleared. */
const writeOver = async (f: File, b: Uint8Array) => {
  const h = f.open(FileMode.Truncate);
  try { await h.writeBytes(b); } finally { h.close(); }
};
/** `t` without the spaces that fill a file up; the newline stays last: a file without one is taken for one written by hand (folder.ts). */
const bare = (t: string) => t.replace(/ +(\n?)$/, "$1");
const filled = (t: string, n: number) => (t.endsWith("\n") ? `${t.slice(0, -1)}${" ".repeat(n)}\n` : t + " ".repeat(n));
export async function openFolder(_ask = false): Promise<Store | null> {
  if (drimeOn()) return openDrime();
  const dav = JSON.parse(secret("dav") || "null");
  if (dav?.url) return openDav(dav);
  const uri = ls().getItem("utopia:folder");
  if (!uri) return null;
  const dir = new Directory(uri), picked = uri.startsWith("content:");
  if (dir.exists === false) throw new UserError("The folder {name} isn't there any more: it was moved, renamed or deleted. Choose it again under Settings → Storage.", { name: ls().getItem("utopia:folderName") ?? "" }); // it can list as empty
  const files = () => dir.list().filter((f): f is File => f instanceof File), find = (n: string) => files().find((f) => f.name === n);
  return {
    name: dir.name,
    list: async () => files().map((f) => f.name),
    read: async (n) => { const t = await find(n)?.text(); return t === undefined ? null : bare(t); },
    write: async (n, t) => {
      const f = find(n) ?? dir.createFile(n, "application/json");
      if (!picked) return f.write(t);
      await writeOver(f, utf8(t));
      const now = await f.text(); // read back, not `size`: some providers give an old number
      if (now === t) return;
      if (now.startsWith(t)) await writeOver(f, utf8(filled(t, utf8(now).length - utf8(t).length))); // one that doesn't clear it: spaces, which every reader skips. Not a new file in its place: until that one is there, the file is missing
      if (bare(await f.text()) !== t) throw new UserError("Couldn't save {name} to {where}", { name: n, where: dir.name });
    },
    readBytes: async (n) => (await find(n)?.bytes()) ?? null,
    writeBytes: async (n, b, mime) => { const f = find(n) ?? dir.createFile(n, mime); return picked ? writeOver(f, b) : f.write(b); }, // who writes over one reads it back
    remove: async (n) => find(n)?.delete(),
    url: async (n) => find(n)?.uri ?? "",
  };
}
