// Your storage sealed. The folder, Google Drive, Drime, WebDAV, any connector storage, OneDrive and Dropbox hold the library's own files
// (the index, each app and its data, the merge's content, media, backups) as ciphertext, sealed with a key from your sync code as the vault is.
// Your own files in the same folder (photos, music) are never touched. "Keep files readable" (Settings → Storage) turns it off: new writes are
// plain, and the files already there are made plain once. Reading copes with either, so a half-moved folder still opens.
import { gcm } from "@noble/ciphers/aes.js";
import { randomBytes } from "@noble/ciphers/utils.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { b64, unb64 } from "@utopia/util/bytes";
import { fileOf, type Store } from "./folder";
import { fileSpaces } from "./devicesync";
import { ls } from "@utopia/util/store";

const TEXT = "utopia-sealed-1:", MAGIC = utf8ToBytes("UTS1"), dec = new TextDecoder();
/** The files Utopia itself keeps: the index, app and data files, the merge's content, media, backups. Never a name of yours. */
const own = (n: string) => n === "utopia.json" || n === "utopia.crdt.json" || /\.(?:utopia|data)\.json$/.test(n) || /^utopia-backup-/.test(n) || !!fileOf(`media:${n}`);
const binary = (n: string) => !!fileOf(`media:${n}`);

/** Storage's own key: from the sync code (Argon2id, sync.ts), labelled so it opens nothing else. */
const labelled = (k: Uint8Array) => hkdf(sha256, k, undefined, utf8ToBytes("utopia/storage/v1"), 32);
export const storeKey = (code: string) => labelled(fileSpaces(code)[0]);
/** Current first, then every earlier one: what is written uses the first, what is read may be under any. */
const storeKeys = (code: string) => fileSpaces(code).map(labelled);
export const readable = () => ls().getItem("utopia:storePlain") === "1";

/** nonce + AES-GCM ciphertext, the file's name as additional data: a sealed file opens only as the file it was sealed for. */
const lock = (key: Uint8Array, n: string, b: Uint8Array) => {
  const nonce = randomBytes(12), ct = gcm(key, nonce, utf8ToBytes(n)).encrypt(b), out = new Uint8Array(12 + ct.length);
  out.set(nonce);
  out.set(ct, 12);
  return out;
};
const unlock = (keys: Uint8Array[], n: string, b: Uint8Array) => {
  for (const key of keys) try { return gcm(key, b.slice(0, 12), utf8ToBytes(n)).decrypt(b.slice(12)); } catch { /* sealed under an earlier key */ }
  throw new Error(`${n} is sealed with another sync code (or was changed). Join your other devices with that code under Storage, then try again.`);
};
const startsMagic = (b: Uint8Array) => MAGIC.every((x, i) => b[i] === x);
const pack = (key: Uint8Array, n: string, b: Uint8Array) => (binary(n) ? Uint8Array.from([...MAGIC, ...lock(key, n, b)]) : utf8ToBytes(TEXT + b64(lock(key, n, b)))); // the bytes a sealed file holds

/** `s` with the library's files sealed on the way in and opened on the way out. `plain`: written as they are (still reads sealed ones). */
export const sealedStore = (s: Store, key: Uint8Array | Uint8Array[], plain = false): Store => sealedWith(s, Array.isArray(key) ? key : [key], plain);
const sealedWith = (s: Store, keys: Uint8Array[], plain: boolean): Store => ({
  ...s,
  read: async (n) => {
    const t = await s.read(n);
    return t?.startsWith(TEXT) && own(n) ? dec.decode(unlock(keys, n, unb64(t.slice(TEXT.length)))) : t;
  },
  readBytes: async (n) => {
    const b = await s.readBytes(n);
    return b && own(n) && startsMagic(b) ? unlock(keys, n, b.slice(MAGIC.length)) : b;
  },
  write: (n, t) => s.write(n, plain || !own(n) ? t : dec.decode(pack(keys[0], n, utf8ToBytes(t)))),
  writeBytes: (n, b, mime) => (plain || !own(n) ? s.writeBytes(n, b, mime) : s.writeBytes(n, pack(keys[0], n, b), "application/octet-stream")),
});

/**
 * Moves the files already in `s` to the mode wanted (sealed, or plain with `plain`), one at a time, each read back before the next.
 * One that doesn't read back as it was is put back as it was and the move stops: nothing is lost, and the next round tries again.
 */
export async function convert(s: Store, key: Uint8Array | Uint8Array[], plain: boolean) {
  const to = sealedStore(s, key, plain);
  let moved = 0;
  for (const n of (await s.list()).filter(own)) {
    const had = binary(n) ? await s.readBytes(n) : await s.read(n);
    if (had == null) continue;
    const now = typeof had === "string" ? had.startsWith(TEXT) : startsMagic(had);
    if (now === !plain) continue;
    const was = binary(n) ? await sealedStore(s, key).readBytes(n) : await sealedStore(s, key).read(n);
    if (was == null) continue;
    if (typeof was === "string") await to.write(n, was);
    else await to.writeBytes(n, was, "application/octet-stream");
    const back = typeof was === "string" ? await to.read(n) : await to.readBytes(n), str = (x: string | Uint8Array | null) => (x instanceof Uint8Array ? b64(x) : x), same = str(back) === str(was);
    if (!same) {
      if (typeof had === "string") await s.write(n, had);
      else await s.writeBytes(n, had, "application/octet-stream");
      throw new Error(`Couldn't move ${n} to ${plain ? "plain" : "sealed"} files`);
    }
    moved++;
  }
  return moved;
}

/** The store as the library should use it: sealed (or readable, by the setting) with the key from `code`; the files already there are moved first, once per store. */
export async function homeStore(s: Store | null, code: string): Promise<Store | null> {
  if (!s) return null;
  const plain = readable(), key = storeKeys(code), mark = `utopia:storeMode:${s.name}`, want = plain ? "plain" : "sealed";
  if (ls().getItem(mark) !== want) {
    await convert(s, key, plain);
    ls().setItem(mark, want);
  }
  return sealedStore(s, key, plain);
}
export const setReadable = (on: boolean) => (on ? ls().setItem("utopia:storePlain", "1") : ls().removeItem("utopia:storePlain"));
