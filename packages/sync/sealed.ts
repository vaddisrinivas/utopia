// Your storage sealed. The folder, Google Drive, Drime, WebDAV, any connector storage, OneDrive and Dropbox hold the library's own files
// (the index, each app and its data, the merge's content, media, backups) as ciphertext, sealed with a key from your sync code as the vault is.
// Your own files in the same folder (photos, music) are never touched. "Keep files readable" (Settings → Storage) turns it off: new writes are
// plain, and the files already there are made plain once. Reading copes with either, so a half-moved folder still opens.
import { load } from "@utopia/util/loadPort";
import { gcm } from "@noble/ciphers/aes.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { b64, unb64 } from "@utopia/util/bytes";
import { fileOf, Unopened, type Store } from "./folder";
import { sealBytes } from "./blobs";
import { fileSpaces, movers, noteFor, removedAny, stopped } from "./devicesync";
import { log } from "@utopia/net/log";
import { ls, readJson, writeJson } from "@utopia/util/store";
import { tryParse } from "@utopia/util/json";

const TEXT = "utopia-sealed-1:", MAGIC = utf8ToBytes("UTS1"), dec = new TextDecoder();
/** The files Utopia itself keeps: the index, app and data files, the merge's content, media, backups. Never a name of yours. */
const own = (n: string) => n === "utopia.json" || n === "utopia.crdt.json" || /\.(?:utopia|data)\.json$/.test(n) || /^utopia-backup-/.test(n) || ASIDE.test(n) || !!fileOf(`media:${n}`);
const ASIDE = /\.unfinished$/; // the copy of a file that never came whole (folder.ts): what lies behind the cut may be readable
const LIBRARY = /^utopia(?:\.crdt)?\.json$|\.(?:utopia|data)\.json$/;
export const binary = (n: string) => !!fileOf(`media:${n}`);

/** Whether this file is written sealed. */
const shut = (n: string, plain: boolean) => own(n) && (!plain || underLock(n));

/** Storage's own key: from the sync code (Argon2id, sync.ts), labelled so it opens nothing else. */
const labelled = (k: Uint8Array) => hkdf(sha256, k, undefined, utf8ToBytes("utopia/storage/v1"), 32);
export const storeKey = (code: string) => labelled(fileSpaces(code)[0]);
/** Current first, then every earlier one: what is written uses the first, what is read may be under any. */
export const storeKeys = (code: string) => { const own = fileSpaces(code, true), all = fileSpaces(code), had = new Set(own.map(bytesToHex)); return [...own, ...all.filter((k) => !had.has(bytesToHex(k)))].map(labelled); }; // those of another sync code last
export const readable = () => ls().getItem("utopia:storePlain") === "1";
/** The apps whose lock is on here, and removed ones that had it on: also with readable files, their media and what a broken-off round left of them stay sealed. */
const lockedApps = () => { const l = readJson<Record<string, unknown>>("utopia:locks", {}); return [...new Set(Object.keys(l).map((r) => r.split("#")[0]))].filter((id) => id in l || !ls().getItem(`utopia:data:${id}`)).sort(); };
const underLock = (n: string, locked = lockedApps()) => locked.includes(/^f-(.+)-[0-9a-f]{16}\.\w+$|^(.+)\.(?:data|utopia)\.json\..+\.unfinished$/.exec(n)?.slice(1).find(Boolean) ?? "") || (locked.length > 0 && /^utopia\.crdt\.json\..+\.unfinished$/.test(n));

/** What a sealed file holds, which of `keys` opened it (0: the current one) and whether something else lay behind it (`more`); null for a plain file. Throws when none does. */
export function unpack(keys: Uint8Array[], n: string, had: string | Uint8Array): { data: Uint8Array; at: number; more?: boolean } | null {
  const text = typeof had === "string", sealed = text ? had.startsWith(TEXT) : startsMagic(had);
  if (!sealed) return null;
  let b = new Uint8Array();
  try { b = text ? unb64(had.slice(TEXT.length)) : had.slice(MAGIC.length); } catch { /* cut short, or an old end behind it: no key opens it */ }
  const more = text && had.trimEnd().length > TEXT.length + Math.ceil(b.length / 3) * 4; // `unb64` passes over what isn't base64: a readable end in another script would go unseen
  for (const [at, key] of keys.entries()) try { return { more, data: gcm(key, b.slice(0, 12), utf8ToBytes(n)).decrypt(b.slice(12)), at }; } catch { /* sealed under an earlier key */ }
  const whole = text && /^[^=]+={1,2}(?=.)/s.exec(had)?.[0]; // an older Utopia on Android left the end of a longer text behind this one: up to its own end mark it is whole if the seal says so
  if (whole) try { return { ...unpack(keys, n, whole)!, more: !!had.slice(whole.length).trim() }; } catch { /* it isn't */ }
  throw new Unopened("{n} doesn't open: it is sealed with another sync code, or damaged. Compare the sync code under Storage with the one on your other devices.", had, { n });
}
const startsMagic = (b: Uint8Array) => MAGIC.every((x, i) => b[i] === x);
export const pack = (key: Uint8Array, n: string, b: Uint8Array) => (binary(n) ? Uint8Array.from([...MAGIC, ...sealBytes(key, n, b)]) : utf8ToBytes(TEXT + b64(sealBytes(key, n, b)))); // the bytes a sealed file holds

const modeNow = (plain: boolean) => (plain ? ["plain", ...lockedApps()].join(" ") : "sealed");
/** What a change of the mark needn't look at, with readable files: the merge's file, which the round itself writes readable once it has sealed what is locked in it (ADR 0206), and where only a lock went on or off, what that lock isn't about. */
const staysPlain = ([mode, ...locked]: string[]) => (n: string) => n === "utopia.crdt.json" || (mode === "plain" && underLock(n, locked) === underLock(n));
/** `s` with the library's files sealed on the way in and opened on the way out. `plain`: written as they are (still reads sealed ones). */
export const sealedStore = (s: Store, key: Uint8Array | Uint8Array[], plain = false): HomeStore => sealedWith(s, Array.isArray(key) ? key : [key], plain);
/** `mine`: how many of `keys` belong to this sync code. The library itself opens with those alone: whoever kept a key of an earlier code could write there unnoticed. */
const sealedWith = (s: Store, keys: Uint8Array[], plain: boolean, seen = new Map<string, number>(), mine = keys.length, more = new Set<string>()): HomeStore => ({
  ...s,
  stale: (n) => more.has(n),
  opened: () => [...seen.values()].some((at) => at >= 0),
  read: async (n) => {
    const t = await s.read(n), x = t && own(n) ? unpack(LIBRARY.test(n) ? keys.slice(0, mine) : keys, n, t) : null;
    if (t) seen.set(n, x?.at ?? -1);
    more[x?.more ? "add" : "delete"](n);
    return x ? dec.decode(x.data) : t;
  },
  readBytes: async (n) => {
    const b = await s.readBytes(n);
    return (b && own(n) && unpack(keys, n, b)?.data) || b;
  },
  write: (n, t) => s.write(n, !shut(n, plain) ? t : dec.decode(pack(keys[0], n, utf8ToBytes(t)))),
  writeBytes: (n, b, mime) => (!shut(n, plain) ? s.writeBytes(n, b, mime) : s.writeBytes(n, pack(keys[0], n, b), "application/octet-stream")),
});

/** What a file holds; null for one that doesn't open: of the library's the folder round decides whether it is another code's or cut short, any other stays as it is. */
const opened = (s: Store, n: string): Promise<string | Uint8Array | null> => (binary(n) ? s.readBytes(n) : s.read(n)).catch((e) => { if (e instanceof Unopened) return null; throw e; });
/**
 * Moves the files already in `s` to the mode wanted (sealed, or plain with `plain`), one at a time, each read back before the next.
 * One that doesn't read back as it was is put back as it was and the move stops: nothing is lost, and the next round tries again.
 */
export async function convert(s: Store, key: Uint8Array | Uint8Array[], plain: boolean, skip = (_n: string) => false) {
  const to = sealedStore(s, key, plain);
  let moved = 0;
  const bad: string[] = [];
  for (const n of (await s.list()).filter((x) => own(x) && !skip(x))) {
    const had = binary(n) ? await s.readBytes(n) : await s.read(n);
    if (had == null) continue;
    const now = typeof had === "string" ? had.startsWith(TEXT) : startsMagic(had);
    if (now === shut(n, plain)) continue;
    const was = await opened(sealedStore(s, key), n);
    if (was == null) { if (!LIBRARY.test(n) && !ASIDE.test(n)) bad.push(n); continue; }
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
  writeJson(`utopia:reseal:${s.name}:mode`, { bad }); // Settings names them (leftShut)
  return moved;
}

/**
 * What a folder round asks. `ended`: the text last read under a name has no current seal, and this store is watched; `stale`: an earlier key sealed it, or an old end lies behind it; `settled`: a round
 * went through. `renew`: moves a few media files and backups to the current key. `opened`: a key of this code opened something here, so the code is the right one. `vouch`: a proof under the current key, for the index of a device that keeps its files readable: a removed device can't make one.
 */
export type HomeStore = Store & { opened?: () => boolean; ended?: (n: string) => boolean; stale?: (n: string) => boolean; vouch?: (text: string) => string; settled?: () => void; renew?: () => Promise<void> };
/** The store as the library should use it: sealed (or readable, by the setting) with the key from `code`; the files already there are moved first, once per store. */
export async function homeStore(s: Store | null, code: string): Promise<HomeStore | null> {
  if (!s) return null;
  try { stopped(code); } catch (e) { const no = () => Promise.reject(e as Error); return { ...sealedWith(s, storeKeys(code), readable(), undefined, fileSpaces(code, true).length), list: no, write: no, writeBytes: no, remove: no }; } // a removal waits for its answer: a file opens by its name, and no round begins
  const plain = readable(), key = storeKeys(code), mark = `utopia:storeMode:${s.name}`, want = modeNow(plain), had = ls().getItem(mark);
  // After a removal, what comes without today's seal is held for you to choose (hold.ts). Not yet on a store this device synced with before it kept watch (2.8.7, or
  // "Keep files readable" until now): what your own devices wrote there is taken in once, as it was then. A store new to this device is watched from the start.
  const watch = `utopia:storeWatch:${s.name}`;
  if (plain) ls().removeItem(watch);
  else if (removedAny(code) && !(ls().getItem(mark) && ls().getItem("utopia:folderAt"))) ls().setItem(watch, "1");
  const holding = removedAny(code) && ls().getItem(watch) === "1", seen = new Map<string, number>();
  if (had !== want) {
    const stays = plain ? staysPlain(had?.split(" ") ?? []) : (n: string) => holding && !binary(n) && !/^utopia-backup-/.test(n); // sealing one here would vouch for it
    await convert(s, key, plain, stays);
    ls().setItem(mark, want);
  }
  await lookAgain(s, key).catch(() => undefined); // the round itself says what is wrong with the store
  const note = noteFor(code), said = `utopia:recoveryNote:${s.name}`;
  if (note && ls().getItem(said) !== note.mark) await s.write(RECOVERY, JSON.stringify({ utopia: "recovery", v: 1, note: note.note })).then(() => ls().setItem(said, note.mark), () => undefined); // tried again at the next round; the round itself says what is wrong with the store
  const prove = hkdf(sha256, key[0], undefined, utf8ToBytes("utopia/storage/vouch/v1"), 32);
  const renew = async () => { // a few files a round; a storage that fails here fails the round itself soon enough
    const who = plain ? null : movers(code);
    if (!who) return;
    try { await (await import("./reseal")).reseal(s, key, { ...who, backups: !!note, renew: (await load("backup")).renewSeal }); } catch (e) { log("", "sync", `Moving files to the current key stopped, and goes on at the next sync: ${e instanceof Error ? e.message : "unknown"}`); }
  };
  const home = sealedWith(s, key, plain, seen, fileSpaces(code, true).length);
  return { ...home, stale: (n) => home.stale!(n) || seen.get(n)! > (plain ? -1 : 0), renew, ended: (n) => holding && !!seen.get(n), ...(removedAny(code) && { vouch: (t: string) => bytesToHex(hmac(sha256, prove, utf8ToBytes(t))) }), settled: () => { if (!plain) ls().setItem(watch, "1"); } };
}
/** Beside the sealed files: what the recovery key needs to open them without the relay (ADR 0168). */
const RECOVERY = "utopia-recovery.json";
export async function storeNote(s: Store): Promise<string> {
  const v = tryParse<{ note?: unknown } | null>(await s.read(RECOVERY), null);
  return typeof v?.note === "string" ? v.note : "";
}
export const setReadable = (on: boolean) => (on ? ls().setItem("utopia:storePlain", "1") : ls().removeItem("utopia:storePlain"));
const looked = new Set<string>();
/** Takes off the lists of `leftShut` what is no longer in the store and, looked at once a start, what opens by now; `reseal` judges those anew. */
async function lookAgain(s: Store, key: Uint8Array[]) {
  for (const k of [`utopia:reseal:${s.name}`, `utopia:reseal:${s.name}:mode`]) {
    const v = readJson<{ bad?: string[] }>(k, {}), names = v.bad?.length ? new Set(await s.list()) : null, bad: string[] = [];
    if (!names) continue;
    for (const n of v.bad!) if (names.has(n) && (looked.has(k) || (await opened(sealedStore(s, key), n)) == null)) bad.push(n);
    looked.add(k);
    if (bad.length !== v.bad!.length) writeJson(k, { ...v, bad });
  }
}
/** Files in your storage that the move to the current key left as they are (reseal.ts): for Settings › Storage. */
export const leftShut = () => {
  const s = ls(), at = Array.from({ length: s?.length ?? 0 }, (_, i) => s.key(i) ?? "").filter((k) => k.startsWith("utopia:reseal:"));
  return [...new Set(at.flatMap((k) => readJson<{ bad?: string[] }>(k, {}).bad ?? []))].sort();
};
