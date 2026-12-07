import { gcm } from "@noble/ciphers/aes.js";
import { bytesToHex, randomBytes } from "@noble/ciphers/utils.js";
import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";

/**
 * End-to-end encrypted sync. Every device with the same sync code shares one encrypted snapshot on a relay.
 * The relay only ever sees a random-looking space id, a revision number and ciphertext.
 * Merges are three-way against the last synced snapshot, so edits on two devices both survive.
 */
type Json = unknown;
type Obj = Record<string, Json>;
const isObj = (v: Json): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: Json, b: Json) => JSON.stringify(a) === JSON.stringify(b);
const idList = (v: Json): v is { id: Json }[] => Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && x.id !== undefined);

/** base → mine and base → theirs; keep both sides' changes. Lists of {id} items merge item by item. Clashes keep mine. */
export function merge3(base: Json, mine: Json, theirs: Json): Json {
  if (same(mine, theirs) || same(base, theirs)) return mine;
  if (same(base, mine)) return theirs;
  if (isObj(mine) && isObj(theirs)) {
    const b = isObj(base) ? base : {}, out: Obj = {};
    for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const inM = k in mine, inT = k in theirs, inB = k in b;
      if (inM && inT) out[k] = merge3(b[k], mine[k], theirs[k]);
      else if (inM ? !inB || !same(b[k], mine[k]) : !inB || !same(b[k], theirs[k])) out[k] = inM ? mine[k] : theirs[k]; // added, or changed while the other side deleted
    }
    return out;
  }
  if ((idList(mine) || idList(theirs)) && Array.isArray(mine) && Array.isArray(theirs)) {
    const key = (x: Json) => JSON.stringify((x as Obj).id);
    const index = (l: Json) => new Map((Array.isArray(l) ? l : []).filter(isObj).map((x) => [key(x), x]));
    const B = index(base), M = index(mine), T = index(theirs);
    const keep = (k: string) => (M.has(k) && T.has(k)) || !B.has(k); // deleted on either side → gone
    const fresh = [...T.keys()].filter((k) => !M.has(k) && !B.has(k)); // new over there: newest first, like apps add them
    return [...fresh.map((k) => T.get(k)), ...[...M.keys()].filter(keep).map((k) => (T.has(k) ? merge3(B.get(k), M.get(k), T.get(k)) : M.get(k)))];
  }
  return mine;
}

const enc = new TextEncoder(), dec = new TextDecoder();
/** A sync code → the space id the relay sees and the key it never sees. */
export function space(code: string) {
  const key = pbkdf2(sha256, code.trim().toLowerCase().replace(/\s+/g, "-"), "utopia-sync-v1", { c: 60_000, dkLen: 32 });
  return { id: bytesToHex(sha256(new Uint8Array([...key, 1]))).slice(0, 32), key };
}
export function seal(key: Uint8Array, value: Json) {
  const nonce = randomBytes(12);
  return bytesToHex(nonce) + bytesToHex(gcm(key, nonce).encrypt(enc.encode(JSON.stringify(value))));
}
export function open(key: Uint8Array, blob: string): Json {
  const bytes = Uint8Array.from(blob.match(/../g)!.map((h) => parseInt(h, 16)));
  return JSON.parse(dec.decode(gcm(key, bytes.slice(0, 12)).decrypt(bytes.slice(12))));
}
/** A fresh, easy-to-type sync code: 6 random words' worth of entropy as groups of letters. */
export const newCode = () => bytesToHex(randomBytes(12)).match(/.{4}/g)!.join("-");

/** One round: pull, merge, push (retrying if another device pushed in between). Returns the merged snapshot. */
export async function syncOnce(relay: string, code: string, base: Json, mine: Json, s = space(code)): Promise<Json> {
  const url = `${relay.replace(/\/$/, "")}/s/${s.id}`;
  for (let tries = 0; tries < 4; tries++) {
    const got = await fetch(url).then((r) => (r.ok ? r.json() : { rev: 0 })) as { rev: number; blob?: string };
    const theirs = got.blob ? open(s.key, got.blob) : base;
    const merged = merge3(base, mine, theirs);
    if (same(merged, theirs) && got.blob) return merged;
    const put = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev: got.rev, blob: seal(s.key, merged) }) });
    if (put.ok) return merged;
    if (put.status !== 409) throw new Error(`Sync relay said ${put.status}`);
  }
  throw new Error("Sync kept colliding: try again");
}
