import { createStore, del, get, set, type UseStore } from "idb-keyval";
import type { Secret } from "./secrets";
import { saveFailed } from "../../src/utopia/storage";

/**
 * Web: no Keychain. Values are AES-GCM encrypted under a key made non-extractable and kept in IndexedDB, so a copied
 * localStorage, an export or a disk image holds no plain value; code running in this page can still ask the browser to
 * decrypt. All are decrypted into memory at start (openSecrets), so secret() stays synchronous; setSecret writes through.
 * Without IndexedDB or WebCrypto (tests, some private modes) it falls back to plain localStorage as before.
 * Snapshots and the sync folder are built from library keys, never these.
 */
const ALL: Secret[] = ["key", "sync", "dav", "drime", "conn", "share", "hook", "google", "clouds"];
const old = (n: Secret) => `utopia:${n}`; // where plain copies were kept
const MARK = "utopia:secretsHave"; // names held, in real localStorage: if one reads empty later, site data was cleared (names only, never values)
const mark = () => ls()?.setItem(MARK, [...mem.keys()].join(","));
const ls = () => globalThis.localStorage;
type Sealed = { iv: Uint8Array<ArrayBuffer>; ct: ArrayBuffer };
const mem = new Map<Secret, string>();
let ready: { db: UseStore; key: CryptoKey } | null = null;
let chain: Promise<unknown> = Promise.resolve(); // writes in order, so the last setSecret wins
const enc = new TextEncoder(), dec = new TextDecoder();

const seal = async (key: CryptoKey, n: Secret, v: string): Promise<Sealed> => {
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12))); // a fresh one for every value
  return { iv, ct: await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(n) }, key, enc.encode(v)) };
};
const open = async (key: CryptoKey, n: Secret, s: Sealed) => dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: s.iv, additionalData: enc.encode(n) }, key, s.ct));

/** Start-up (web, after storage): decrypts into memory, moves plain copies over once. Resolves true when the key was lost (site data cleared). */
export async function openSecrets(db?: UseStore): Promise<boolean> {
  if (!globalThis.indexedDB || !globalThis.crypto?.subtle) return false; // stays on localStorage
  try {
    db ??= createStore("utopia-secrets", "kv");
    let key = await get<CryptoKey>("key", db);
    const sealed = await Promise.all(ALL.map(async (n) => [n, await get<Sealed>(`v:${n}`, db)] as const));
    let lost = false;
    mem.clear();
    for (const [n, s] of sealed) {
      if (!s || !key) continue;
      try {
        mem.set(n, await open(key, n, s));
      } catch {
        lost = true; // wrong key or damaged
      }
    }
    const had = (ls()?.getItem(MARK) ?? "").split(",").filter(Boolean);
    if (!key || lost) lost = lost || sealed.some(([, s]) => s) || had.length > 0;
    if (!key || lost) {
      key = undefined;
      mem.clear();
    } // start over rather than keep entries that can't be read
    if (!key) {
      key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await Promise.all(ALL.map((n) => del(`v:${n}`, db)));
      await set("key", key, db);
    }
    ready = { db, key };
    for (const n of ALL) {
      const was = ls()?.getItem(old(n));
      if (was == null) continue;
      await set(`v:${n}`, await seal(key, n, was), db);
      mem.set(n, was);
      ls().removeItem(old(n)); // only once IndexedDB has the encrypted copy
    }
    mark();
    return lost;
  } catch (e) {
    console.warn("Secrets stay in localStorage: no IndexedDB or WebCrypto here", e);
    ready = null;
    return false;
  }
}

export const secret = (n: Secret) => (ready ? (mem.get(n) ?? "") : (ls()?.getItem(old(n)) ?? ""));

export function setSecret(n: Secret, v: string) {
  if (!ready) return v ? ls().setItem(old(n), v) : ls().removeItem(old(n));
  const { db, key } = ready;
  if (v) mem.set(n, v);
  else mem.delete(n);
  mark();
  chain = chain.then(async () => (v ? set(`v:${n}`, await seal(key, n, v), db) : del(`v:${n}`, db))).catch(saveFailed);
}
