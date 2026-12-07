import { Directory, File } from "expo-file-system";
import { davStore, type Store } from "./folder";

/** Phones: a folder picked with the system picker (Files on iOS — iCloud, Drive, OneDrive, Dropbox — or any folder on Android), or WebDAV. */
const ls = () => globalThis.localStorage;
export const pickFolder = async () => {
  const d = await Directory.pickDirectoryAsync();
  ls().setItem("utopia:folder", d.uri);
  ls().setItem("utopia:folderName", d.name);
  return d.name;
};
export const forgetFolder = async () => ["folder", "folderName", "dav", "folderBase"].forEach((k) => ls().removeItem(`utopia:${k}`));

export async function openFolder(_ask = false): Promise<Store | null> {
  const dav = JSON.parse(ls().getItem("utopia:dav") ?? "null");
  if (dav?.url) return davStore(dav.url, dav.user, dav.pass);
  const uri = ls().getItem("utopia:folder");
  if (!uri) return null;
  const dir = new Directory(uri), files = () => dir.list().filter((f): f is File => f instanceof File), find = (n: string) => files().find((f) => f.name === n);
  return {
    name: dir.name,
    list: async () => files().map((f) => f.name),
    read: async (n) => (await find(n)?.text()) ?? null,
    write: async (n, t) => (find(n) ?? dir.createFile(n, "application/json")).write(t),
    remove: async (n) => find(n)?.delete(),
    url: async (n) => find(n)?.uri ?? "",
  };
}
