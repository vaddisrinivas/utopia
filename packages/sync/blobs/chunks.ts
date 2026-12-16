// Files over BLOB_MAX, and parts of any file: split into CHUNK-sized pieces, each sealed under the hash of its own bytes (so
// the same piece in two files, or on two devices, is one copy) with a small sealed manifest at the file's usual store name.
// A device can open the manifest and fetch only the pieces a range needs. Reuses blobs.ts sealing; the store sees only u-<hex>.bin.
import { gcm } from "@noble/ciphers/aes.js";
import { randomBytes } from "@noble/ciphers/utils.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { sum, type Store } from "../folder";
import { blobName, openBytes, sealBytes } from "../blobs";

export const CHUNK = 4 * 2 ** 20;
/** The most one chunked file may be. */
export const LARGE_MAX = 2 ** 31;
type Manifest = { size: number; chunk: number; parts: string[] };
const piece = (b: Uint8Array) => `c-${sum(b)}.bin`;

const sealJson = (key: Uint8Array, n: string, m: Manifest) => {
  const nonce = randomBytes(12), ct = gcm(key, nonce, utf8ToBytes(`m:${n}`)).encrypt(utf8ToBytes(JSON.stringify(m))), out = new Uint8Array(12 + ct.length);
  out.set(nonce);
  out.set(ct, 12);
  return out;
};
const manifest = async (s: Store, key: Uint8Array, n: string): Promise<Manifest | null> => {
  const b = await s.readBytes(blobName(key, n));
  try {
    return b && JSON.parse(new TextDecoder().decode(gcm(key, b.slice(0, 12), utf8ToBytes(`m:${n}`)).decrypt(b.slice(12))));
  } catch {
    return null;
  }
};

/** Uploads file `n` in pieces, skipping pieces (and the whole file) the store already has. Throws if a write fails: nothing is half-listed, the manifest goes last. */
export async function putLarge(s: Store, key: Uint8Array, n: string, bytes: Uint8Array) {
  if (bytes.length > LARGE_MAX) return { big: true, sent: 0 };
  const there = new Set(await s.list());
  if (there.has(blobName(key, n))) return { big: false, sent: 0 };
  const parts: string[] = [];
  let sent = 0;
  for (let i = 0; i < bytes.length || !i; i += CHUNK) {
    const c = bytes.subarray(i, i + CHUNK), p = piece(c), at = blobName(key, p);
    parts.push(p);
    if (!there.has(at)) (await s.writeBytes(at, sealBytes(key, p, c), "application/octet-stream"), there.add(at), sent++);
  }
  await s.writeBytes(blobName(key, n), sealJson(key, n, { size: bytes.length, chunk: CHUNK, parts }), "application/octet-stream");
  return { big: false, sent };
}

/** Bytes [from, from+len) of file `n`, fetching only the pieces they touch; null while any piece isn't there or doesn't open. */
export async function fetchRange(s: Store, key: Uint8Array, n: string, from: number, len: number) {
  const m = await manifest(s, key, n);
  if (!m) return null;
  const end = Math.min(from + len, m.size), out = new Uint8Array(Math.max(0, end - from));
  for (let i = Math.floor(from / m.chunk); i * m.chunk < end; i++) {
    const p = m.parts[i], raw = p && (await s.readBytes(blobName(key, p)));
    if (!raw) return null;
    let c: Uint8Array;
    try {
      c = openBytes(key, p, raw);
    } catch {
      return null;
    }
    const lo = Math.max(from, i * m.chunk);
    out.set(c.subarray(lo - i * m.chunk, end - i * m.chunk), lo - from);
  }
  return out;
}
export const fetchLarge = async (s: Store, key: Uint8Array, n: string) => {
  const m = await manifest(s, key, n), b = m && (await fetchRange(s, key, n, 0, m.size));
  return b && n.includes(`-${sum(b)}.`) ? b : null; // the whole is checked against the hash in its name
};
/** Total size of a chunked file without fetching it, or null. */
export const largeSize = async (s: Store, key: Uint8Array, n: string) => (await manifest(s, key, n))?.size ?? null;
