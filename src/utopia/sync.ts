import { gcm } from "@noble/ciphers/aes.js";
import { bytesToHex, randomBytes } from "@noble/ciphers/utils.js";
import { argon2id } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import type { MergeableStore } from "tinybase";
import * as crdt from "./crdt";

/**
 * End-to-end encrypted sync. Every device with the same sync code shares one sealed CRDT store (crdt.ts) on a relay.
 * The relay only ever sees a random-looking space id, a revision number and ciphertext.
 */
type Json = unknown;
const enc = new TextEncoder(), dec = new TextDecoder();
/** A sync code → the space id the relay sees and the key it never sees. */
export function space(code: string) {
  const key = pbkdf2(sha256, code.trim().toLowerCase().replace(/\s+/g, "-"), "utopia-sync-v1", { c: 60_000, dkLen: 32 });
  return { id: bytesToHex(sha256(new Uint8Array([...key, 1]))).slice(0, 32), key };
}
/**
 * Key derivation v2 (blob tag ut4): Argon2id (12 MiB, 3 passes, 1 lane: OWASP's low-memory setting; about 0.1 s on Node, memoised per code) turns the
 * code into a master secret; labelled HKDF then gives the relay-visible space id and the encryption key independently, so the id says nothing about the
 * key. `old` is the v1 space, kept so a v1 blob (and the v1 id on id-addressed relays) still opens.
 */
export type Space = { id: string; key: Uint8Array; old?: { id: string; key: Uint8Array } };
const spaces2 = new Map<string, Space>();
export function space2(code: string): Space {
  let s = spaces2.get(code);
  if (!s) {
    const master = argon2id(code.trim().toLowerCase().replace(/\s+/g, "-"), "utopia-sync-v2", { m: 12288, t: 3, p: 1, dkLen: 32 });
    s = { id: bytesToHex(hkdf(sha256, master, undefined, enc.encode("utopia/sync/v2/space-id"), 16)), key: hkdf(sha256, master, undefined, enc.encode("utopia/sync/v2/key"), 32), old: space(code) };
    spaces2.set(code, s);
  }
  return s;
}
/**
 * New blobs: TAG + nonce + ciphertext, with "spaceId:rev" as AES-GCM additional data, so a blob only opens under the revision it was written for.
 * The relay gives a PUT at revision r the number r+1, so we seal for r+1 and a later GET reporting rev r+1 verifies it. Old blobs have no tag and no data.
 */
const TAG = "75743200", TAG3 = "75743300", TAG4 = "75743400"; // ut4\0: CRDT content under the v2 key (space2), which any older build refuses with "update this device". // "ut2\0" (a snapshot) and "ut3\0" (CRDT content: an older Utopia can't open it, and says so by failing rather than merging it wrong); an old blob starts with a random nonce, so a clash is a 1-in-2^32 chance and open() falls back anyway
const tagged = (b?: string) => !!b && (b.startsWith(TAG) || b.startsWith(TAG3) || b.startsWith(TAG4));
const aad = (id: string, rev: number) => enc.encode(`${id}:${rev}`);
const unhex = (h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)));
export function seal(key: Uint8Array, value: Json, id?: string, rev?: number, crdtContent: boolean | "v2" = false) {
  const nonce = randomBytes(12), data = enc.encode(JSON.stringify(value));
  if (id === undefined || rev === undefined) return bytesToHex(nonce) + bytesToHex(gcm(key, nonce).encrypt(data)); // old format
  return (crdtContent === "v2" ? TAG4 : crdtContent ? TAG3 : TAG) + bytesToHex(nonce) + bytesToHex(gcm(key, nonce, aad(id, rev)).encrypt(data));
}
export function open(key: Uint8Array, blob: string, id?: string, rev?: number): Json {
  const old = () => { const b = unhex(blob); return JSON.parse(dec.decode(gcm(key, b.slice(0, 12)).decrypt(b.slice(12)))); };
  if (/^75743[5-9]00/.test(blob)) throw new crdt.Newer(); // a later format than this Utopia knows
  if (!tagged(blob)) return old();
  const b = unhex(blob.slice(TAG.length));
  try {
    if (id === undefined || rev === undefined) throw new Error("revision unknown");
    return JSON.parse(dec.decode(gcm(key, b.slice(0, 12), aad(id, rev)).decrypt(b.slice(12))));
  } catch (e) {
    try { return old(); } catch { throw e; } // a legacy blob that happened to start with the tag
  }
}
/** Opens a blob under the key its tag says: ut4 under the v2 key, anything older under `old` (with the v1 id as associated data). */
export const openFor = (s: Space, blob: string, rev: number): Json => (s.old && !blob.startsWith(TAG4) ? open(s.old.key, blob, s.old.id, rev) : open(s.key, blob, s.id, rev));
/** A fresh, easy-to-type sync code: 6 random words' worth of entropy as groups of letters. */
export const newCode = () => bytesToHex(randomBytes(12)).match(/.{4}/g)!.join("-");

/** `seen` remembers, per space, the highest revision and whether a tagged blob was ever opened: after that an untagged one is a downgrade. */
type Seen = { get(): number; set(rev: number): void; tagged?(): boolean; tag?(): void };
/**
 * `wrap` sits between the blob and the store (shared.ts: a signed envelope): `open` turns what was pulled into what is taken in (or `{}` to ignore it),
 * `seal` wraps what is pushed, `stale` says the wrapper has something of its own to publish even when the content is unchanged.
 */
export type Wrap = { open(theirs: Json, rev: number): Json; seal(wire: Json, rev: number): Json; stale?(): boolean };
/**
 * Where a space's one blob lives: `get` the newest and its revision; `put` a blob for revision rev+1, false if another device wrote rev+1 first.
 * `fork`: a write this device thought had stood was replaced by another device's at the same revision (relays without compare-and-swap).
 */
export type Io = { get(): Promise<{ rev: number; blob?: string; fork?: boolean }>; put(rev: number, blob: string): Promise<boolean> };
/** A relay over HTTP (scripts/relay.mts): GET and PUT /s/<id>, 409 when the revision moved on. */
const httpIo = (relay: string, id: string): Io => {
  const url = `${relay.replace(/\/$/, "")}/s/${id}`;
  return {
    get: () => fetch(url).then((r) => (r.ok ? r.json() : { rev: 0 })),
    put: async (rev, blob) => {
      const put = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev, blob }) });
      if (put.ok || put.status === 409) return put.ok;
      throw new Error(`Sync relay said ${put.status}`);
    },
  };
};
/**
 * One round on `store` (crdt.ts; the caller has put this device's edits in): pull, merge the relay's content in, and push the store back sealed
 * unless the relay already holds all of it, retrying if another device pushed in between. A snapshot an older device wrote is filled in, never overwriting.
 */
export async function syncCrdt(relay: string | Io, s: Space, store: MergeableStore, seen?: Seen, wrap?: Wrap, legacy?: Io) {
  const io = typeof relay === "string" ? httpIo(relay, s.id) : relay, v2 = !!s.old; // v2: a space2 (ut4 blobs, v1 content upgraded on the way)
  const lio = v2 ? legacy ?? (typeof relay === "string" ? httpIo(relay, s.old!.id) : undefined) : undefined; // where the v1 space lives when it has its own address (id-addressed relays); same-mailbox transports (Google, folder) tell v1 from v2 by the tag
  let migrating = false; // a v1 marker write lost a race with an old device: read the v1 space again
  for (let tries = 0; ; tries++) {
    const got = await io.get();
    if (got.rev < (seen?.get() ?? 0) || (got.blob && (v2 ? !got.blob.startsWith(TAG4) : !tagged(got.blob)) && seen?.tagged?.())) throw new Error("The relay sent an older copy. If it was reset on purpose, use a new sync code.");
    const old = lio && (!got.blob || migrating) ? await lio.get() : undefined, v1 = old?.blob && !old.blob.startsWith(TAG4) ? old : undefined; // a v1 space with content no v2 device has taken yet
    migrating = false;
    const pulled = got.blob ? openFor(s, got.blob, got.rev) : {}, theirs = got.blob && wrap ? wrap.open(pulled, got.rev) : pulled;
    seen?.set(got.rev);
    if (v2 ? got.blob?.startsWith(TAG4) : tagged(got.blob)) seen?.tag?.();
    const their = crdt.load();
    crdt.take(store, theirs);
    crdt.take(their, theirs);
    if (v1) crdt.take(store, openFor(s, v1.blob!, v1.rev)); // the v1 content fills in, never overwriting
    if (got.blob && "crdt" in (theirs as object) && crdt.equal(store, their) && !wrap?.stale?.() && !(v2 && !got.blob.startsWith(TAG4)) && !v1) return; // the relay already holds all of it, in the newest format
    const next = got.rev + 1; // the revision the relay will give this write
    const w = crdt.wire(store);
    if (await io.put(got.rev, seal(s.key, wrap ? wrap.seal(w, next) : w, s.id, next, v2 ? "v2" : true))) {
      void (seen?.set(next), seen?.tag?.());
      // v1 devices on the old address now find a blob they can't open and say "update this device", instead of carrying on in a space nobody reads
      if (v1 && !(await lio!.put(v1.rev, TAG4 + bytesToHex(randomBytes(16))))) { migrating = true; if (tries >= 3) throw new Error("Sync kept colliding: try again"); continue; }
      return;
    }
    if (tries >= 3) throw new Error("Sync kept colliding: try again");
  }
}
export type Vault = Record<string, { at: number; blob: string }>;
