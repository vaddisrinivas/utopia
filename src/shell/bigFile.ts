import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { inflateSync, strFromU8, zipSync } from "fflate";
import { sum } from "@utopia/sync/folder";
import { hex } from "@utopia/util/hash";
import { isWeb } from "@utopia/util/platform";

// A large file read and written piece by piece, so that no more than one photo of it is in memory: a Blob in a browser (its bytes may be on disk), a file of the app's cache on a phone.
export type Big = { size: number; read(at: number, n: number): Promise<Uint8Array> };
export type Writer = { add(b: Uint8Array): Promise<void>; end(): Blob; drop(): void };

export const bigOf = (b: Blob): Big => ({ size: b.size, read: async (at, n) => new Uint8Array(await b.slice(at, at + n).arrayBuffer()) });
const onPhone = (f: File): Big => ({ size: f.size, read: async (at, n) => { const h = f.open(); try { h.offset = at; return await h.readBytes(n); } finally { h.close(); } } });

export function writer(name: string): Writer {
  if (isWeb()) { const parts: Blob[] = []; return { add: async (b) => void parts.push(new Blob([b as Uint8Array<ArrayBuffer>])), end: () => new Blob(parts), drop: () => void (parts.length = 0) }; }
  const f = new File(Paths.cache, name); f.create({ overwrite: true });
  const h = f.open();
  return { add: async (b) => void (await h.writeBytes(b)), end: () => (h.close(), f), drop: () => (h.close(), f.delete()) };
}

/** A picked file, not yet read; null when nothing was picked. */
export async function pickBig(types: string[]): Promise<Big | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: [...types, "*/*"], copyToCacheDirectory: true });
  if (res.canceled) return null;
  const a = res.assets[0];
  return isWeb() ? bigOf(a.file!) : onPhone(new File(a.uri));
}

/** The hash in a media file's name, by the device's own code and off the screen's thread. A page without it (plain http) works it out here. */
export const hashOf = (b: Uint8Array) => import("expo-crypto").then((c) => c.digest(c.CryptoDigestAlgorithm.SHA256, b as Uint8Array<ArrayBuffer>)).then((d) => hex(new Uint8Array(d)).slice(0, 16), () => sum(b));

const END = 22, HEAD = 46, u16 = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8), u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at, true);
/** A ZIP written entry by entry, stored as they are: each is a ZIP of its own by fflate, and the lists at their ends are put together in one. */
export function zipTo(out: Writer) {
  const list: Uint8Array[] = []; let at = 0;
  return {
    add: async (name: string, b: Uint8Array) => {
      const z = zipSync({ [name]: b }, { level: 0 }), n = u32(z, z.length - END + 16), head = z.slice(n, -END);
      new DataView(head.buffer).setUint32(42, at, true);
      await out.add(z.subarray(0, n)); list.push(head); at += n;
    },
    end: async () => {
      const end = zipSync({}), v = new DataView(end.buffer), size = list.reduce((n, h) => n + h.length, 0);
      v.setUint16(8, list.length, true); v.setUint16(10, list.length, true); v.setUint32(12, size, true); v.setUint32(16, at, true);
      for (const h of [...list, end]) await out.add(h);
      return out.end();
    },
  };
}
/** What a ZIP holds, from the list at its end; each is read only when asked for. Throws when it isn't whole. */
export async function zipList(f: Big) {
  const tail = await f.read(Math.max(0, f.size - 65_557), Math.min(f.size, 65_557)); let e = tail.length - END;
  while (e >= 0 && u32(tail, e) !== 0x06054b50) e--;
  if (e < 0) throw new Error("no list at the end"); // error-ok: takeFiles (backupFiles.ts) says it in words
  const list = await f.read(u32(tail, e + 16), u32(tail, e + 12)), out: { name: string; size: number; get(): Promise<Uint8Array> }[] = [];
  for (let i = 0, p = 0; i < u16(tail, e + 10); i++) {
    if (p + HEAD > list.length || u32(list, p) !== 0x02014b50) throw new Error("its list is damaged"); // error-ok: takeFiles (backupFiles.ts) says it in words
    const how = u16(list, p + 10), packed = u32(list, p + 20), size = u32(list, p + 24), n = u16(list, p + 28), at = u32(list, p + 42);
    out.push({ name: strFromU8(list.subarray(p + HEAD, p + HEAD + n)), size, get: async () => {
      const h = await f.read(at, 30), b = await f.read(at + 30 + u16(h, 26) + u16(h, 28), packed);
      if (b.length !== packed || (how && how !== 8)) throw new Error("cut short"); // error-ok: takeFiles (backupFiles.ts) says it in words
      return how ? inflateSync(b, { out: new Uint8Array(size) }) : b;
    } });
    p += HEAD + n + u16(list, p + 30) + u16(list, p + 32);
  }
  return out;
}
