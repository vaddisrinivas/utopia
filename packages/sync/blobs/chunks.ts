// Files over BLOB_MAX, and parts of any file: split into CHUNK-sized pieces, each sealed under its file's own name and the hash
// of its bytes (so a file sent by two devices is one copy, and a file that goes takes its pieces along: ADR 0147) with a small sealed manifest at the file's usual store name.
// A device can open the manifest and fetch only the pieces a range needs. Reuses blobs.ts sealing; the store sees only u-<hex>.bin.
import { gcm } from "@noble/ciphers/aes.js";
import { randomBytes } from "@noble/ciphers/utils.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { sum, type Store } from "../folder";
import { blobName, openBytes, sealBytes } from "../blobs";

export const CHUNK = 4 * 2 ** 20;
/** The most one chunked file may be. */
const LARGE_MAX = 2 ** 31;
type Manifest = { size: number; chunk: number; parts: string[] };
/** The pieces of file `n` start with this. Up to 2.8.7 a piece was `c-<hash>.bin`, shared by any files that hold it; those are read as before and never removed. */
const own = (n: string) => `c-${sum(utf8ToBytes(n))}-`;
const piece = (n: string, b: Uint8Array) => `${own(n)}${sum(b)}.bin`;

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
  const parts: string[] = [], bits = new Map<string, Uint8Array>();
  let sent = 0;
  const send = async (at: string, p: string, c: Uint8Array) => { await s.writeBytes(at, sealBytes(key, p, c), "application/octet-stream"); sent++; };
  for (let i = 0; i < bytes.length || !i; i += CHUNK) {
    const c = bytes.subarray(i, i + CHUNK), p = piece(n, c), at = blobName(key, p);
    parts.push(p);
    bits.set(p, c);
    if (!there.has(at)) (await send(at, p, c), there.add(at));
  }
  await s.writeBytes(blobName(key, n), sealJson(key, n, { size: bytes.length, chunk: CHUNK, parts }), "application/octet-stream");
  const now = new Set(await s.list()); // another device may have been removing this file meanwhile: what it took goes up again
  if (now.has(blobName(key, n))) for (const [p, c] of bits) if (!now.has(blobName(key, p))) await send(blobName(key, p), p, c);
  return { big: false, sent };
}

/**
 * Removes file `n` and the pieces that are only its own. The manifest goes first, so a file is never listed with pieces missing; `left` keeps the names of
 * pieces still to remove until they are gone, so a round cut short goes on at the next one. If the file is sent again meanwhile its pieces stay; if it ends up
 * listed without all of them, the listing goes, and the device that holds the file sends what is missing at its next round.
 */
export async function removeLarge(s: Store, key: Uint8Array, n: string, left: { get(): string[]; set(names: string[]): void }) {
  const at = blobName(key, n), m = await manifest(s, key, n);
  const mine = [...new Set([...left.get(), ...(m?.parts ?? []).filter((p) => p.startsWith(own(n))).map((p) => blobName(key, p))])];
  if (mine.length) left.set(mine);
  await s.remove(at);
  if (!mine.length) return;
  for (const p of mine) {
    const there = new Set(await s.list());
    if (there.has(at)) break;
    if (there.has(p)) await s.remove(p);
  }
  const there = new Set(await s.list()); // looked at last: a listing that comes later is checked by the device that writes it
  if (there.has(at) && (await manifest(s, key, n))?.parts.some((p) => !there.has(blobName(key, p)))) await s.remove(at);
  left.set([]);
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
