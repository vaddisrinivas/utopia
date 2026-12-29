// Photos, recordings and other media files on every device of a space. An app's media file (f-<app>-<hash>.<ext>, folder.ts)
// goes to the storage you picked, sealed with a key from your sync code: your Google account's hidden app folder, OneDrive or
// Dropbox, Drime, Google Drive or your folder. The relay carries only the data naming the file, never the file. Each device
// fetches a file the first time something opens it (device.ts `fetchFile`). Pure: no React Native, so tests use it as is.
import { gcm } from "@noble/ciphers/aes.js";
import { randomBytes } from "@noble/ciphers/utils.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { sum, untilWhole, type Store } from "./folder";
import { fetchLarge, putLarge, removeLarge } from "./blobs/chunks";
import { readJson, writeJson } from "@utopia/util/store";

/** The most one file may be: what an app may keep as media (device.ts) is the same. */
export const BLOB_MAX = 25 * 2 ** 20;
/** A sealed file's name in the store: nothing in it says which app or which bytes. */
export const BLOB = /^u-[0-9a-f]{32}\.bin$/;
export const NO_HOME = "That file was added on another of your devices. To open it here, choose where photos and files live: Settings → Storage (your Google account, a folder, Google Drive or Drime) or Settings → Backup (OneDrive, Dropbox)";

/** Files' own key from the space key (sync.ts `space`), so it opens nothing else. */
export const blobKey = (spaceKey: Uint8Array) => sha256(new Uint8Array([...spaceKey, 5]));
/** Where file `n` lives in the store: the same on every device of the space (so one copy serves them all), meaningless to the store. */
export const blobName = (key: Uint8Array, n: string) => `u-${bytesToHex(hmac(sha256, key, utf8ToBytes(n))).slice(0, 32)}.bin`;

/** nonce + AES-GCM ciphertext, the file's name as additional data: a sealed file opens only as the file it was sealed for. */
export function sealBytes(key: Uint8Array, n: string, b: Uint8Array) {
  const nonce = randomBytes(12), ct = gcm(key, nonce, utf8ToBytes(n)).encrypt(b), out = new Uint8Array(12 + ct.length);
  out.set(nonce);
  out.set(ct, 12);
  return out;
}
/** The bytes, checked against the hash in their name; throws when the key is wrong or the file was changed. */
export function openBytes(key: Uint8Array, n: string, sealed: Uint8Array) {
  const b = gcm(key, sealed.slice(0, 12), utf8ToBytes(n)).decrypt(sealed.slice(12));
  if (!n.includes(`-${sum(b)}.`)) throw new Error(`${n} doesn't match its contents`);
  return b;
}

const LEFT = "utopia:blobsLeft";
/** The pieces of the large file at `at` that are still to go, kept until they are gone (chunks.ts removeLarge). */
export const leftOver = (at: string) => {
  const all = () => readJson<Record<string, string[]>>(LEFT, {});
  return { get: () => all()[at] ?? [], set: (names: string[]) => { const { [at]: _, ...rest } = all(); writeJson(LEFT, names.length ? { ...rest, [at]: names } : rest); } };
};
/** Sealed into the store; over 25 MB in sealed 4 MiB pieces (ADR 0066). False past the 2 GiB cap: it stays on this device. */
const send = async (s: Store, key: Uint8Array, n: string, b: Uint8Array) => (b.length > BLOB_MAX ? !(await putLarge(s, key, n, b)).big : (await s.writeBytes(blobName(key, n), sealBytes(key, n, b), "application/octet-stream"), true));
/** Moves a file sealed under earlier keys to the current one (ADR 0168): the old copies go only once the new one was read back and opened. False: not this time, and nothing is gone. */
async function moveBlob(s: Store, key: Uint8Array, olds: Uint8Array[], n: string, get: () => Promise<Uint8Array | null>) {
  let good = await fetchBlob(s, key, n);
  if (!good) {
    let b = await get();
    for (const k of olds) b ??= await fetchBlob(s, k, n);
    if (!b || !(await send(s, key, n, b))) return false;
    good = await fetchBlob(s, key, n);
  }
  if (good) for (const k of olds) await removeLarge(s, k, n, leftOver(blobName(k, n)));
  return !!good;
}
const MOVES = 3; // files moved to the current key in one round: each may be a download

/**
 * Seals and uploads the named files this device holds and the store lacks. One already there (from any device) isn't sent again; one under any of `had`, the
 * earlier keys, is moved to `key`, a few a round. `stuck`: failed, tried again next round; `big`: over 2 GiB, never sent.
 */
export async function putBlobs(s: Store, key: Uint8Array, names: Iterable<string>, get: (n: string) => Promise<{ bytes: Uint8Array } | null>, had: Uint8Array[] = []) {
  const todo = [...names], stuck: string[] = [], big: string[] = [];
  if (!todo.length) return { stuck, big };
  s = untilWhole(s);
  const there = new Set(await s.list()), mine = (n: string) => get(n).then((f) => f?.bytes ?? null, () => null);
  let moves = 0;
  for (const n of todo) {
    const at = blobName(key, n), olds = had.filter((k) => { const was = blobName(k, n); return was !== at && (there.has(was) || leftOver(was).get().length); }); // or pieces of it, when a round was cut short
    if (olds.length) {
      if (moves++ < MOVES && !(await moveBlob(s, key, olds, n, () => mine(n)).catch(() => false))) stuck.push(n);
      continue;
    }
    const b = there.has(at) ? null : await mine(n);
    if (b) await send(s, key, n, b).then((sent) => { if (!sent) big.push(n); else there.add(at); }, () => stuck.push(n)); // null: not on this device either, and the one that has it sends it
  }
  return { stuck, big };
}

/** File `n` from the store, opened; null while it isn't there yet or doesn't open (still uploading, another space's). */
export async function fetchBlob(s: Store, key: Uint8Array, n: string) {
  const b = await s.readBytes(blobName(key, n));
  try {
    return b && openBytes(key, n, b);
  } catch {
    return b ? fetchLarge(s, key, n) : null; // a file over 25 MB is stored as pieces; its name holds the manifest
  }
}
