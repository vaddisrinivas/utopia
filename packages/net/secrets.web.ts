import { createStore, del, get, set, type UseStore } from "idb-keyval";
import type { Secret } from "@utopia/net/secrets";
import { saveFailed } from "./failed";
import { log } from "./log";
import { ls } from "@utopia/util/store";
import { outlived, WIPED } from "@utopia/util/wiped";
import { parseJson } from "@utopia/util/json";
import { UserError } from "@utopia/util/say";

/**
 * Web: no Keychain. Values are AES-GCM encrypted under a key made non-extractable and kept in IndexedDB, so a copied
 * localStorage, an export or a disk image holds no plain value; code running in this page can still ask the browser to
 * decrypt. All are decrypted into memory at start (openSecrets), so secret() stays synchronous; setSecret writes through.
 * Without IndexedDB or WebCrypto (some private modes, plain-http pages) a secret is never written anywhere: it lives in memory
 * until the tab closes, setSecret says why (the save banner) and start-up leaves an inbox note. A plain copy an earlier
 * version left in localStorage is still read (never lost) and moves into sealed storage the first start that has it.
 * Snapshots and the sync folder are built from library keys, never these.
 * The Mac app passes the login Keychain in (`Vault`): each value is sealed here first, written there, read back, and only then
 * removed here. A copy saved that way is marked `mine`, so one still here is the newer one, whatever step a crash or a refusal
 * stopped at. A copy without the mark (an older build's, or a plain one) never replaces a different Keychain value: the
 * Keychain's stays in use and the other is kept beside it as `<name>.other1`, `.other2`, …
 * A read that fails is not "there is none": start-up then waits on `Vault.refused` (the person's "Try again"), so nothing
 * that makes a key runs, and nothing is written over a value that wasn't read. A name that moved leaves a mark (`moved:`, the
 * name only): while marks exist, a start with no Keychain to ask waits too, rather than finding no keys.
 */
const ALL: Secret[] = ["key", "sync", "dav", "drime", "conn", "share", "hook", "google", "clouds", "devices", "fileKeys"];
const old = (n: Secret) => `utopia:${n}`; // where plain copies were kept
const MARK = "utopia:secretsHave"; // names held, in real localStorage: if one reads empty later, site data was cleared (names only, never values)
const mark = () => ls()?.setItem(MARK, [...mem.keys()].join(","));
type Sealed = { iv: Uint8Array<ArrayBuffer>; ct: ArrayBuffer; mine?: true };
const mem = new Map<Secret, string>();
export type Vault = { get(n: string): Promise<string | null | undefined>; set(n: string, v: string): Promise<unknown>; del(n: string): Promise<unknown>; refused(): Promise<void> };
let ready: { db: UseStore; key: CryptoKey; vault?: Vault } | null = null;
const LISTS = new Set<Secret>(["conn", "share", "google", "clouds"]); // JSON maps, one entry an account or a share: what another tab added stays
/** `now`, with what changed from `was` to `v` laid over it, entry by entry. */
const joined = (now: string, was: string, v: string) => {
  const [n, w, x] = [now, was, v].map((t) => parseJson<Record<string, unknown>>(t || "{}")), out = { ...n };
  for (const k of new Set([...Object.keys(w), ...Object.keys(x)])) if (JSON.stringify(w[k]) !== JSON.stringify(x[k])) { if (k in x) out[k] = x[k]; else delete out[k]; }
  return Object.keys(out).length ? JSON.stringify(out) : "";
};
const waiting = new Map<Secret, number>(); // writes of this tab still to land
let tabs: BroadcastChannel | undefined; // names the secret one tab wrote, never its value; the others read it again
const stored = async ({ db, key, vault }: NonNullable<typeof ready>, n: Secret) => {
  const s = await get<Sealed>(`v:${n}`, db);
  return s ? await open(key, n, s) : ((await vault?.get(n)) ?? "");
};
const heard = (n: Secret) => (chain = chain.then(async () => {
  if (!ready || waiting.get(n)) return; // this tab's own write reads it first
  const v = await stored(ready, n);
  if (!waiting.get(n)) { if (v) mem.set(n, v); else mem.delete(n); }
}).catch((e) => log("", "save", `the ${n} key another tab saved could not be read: ${String(e)}`)));
let chain: Promise<unknown> = Promise.resolve(); // writes in order, so the last setSecret wins
const sealable = () => !!globalThis.indexedDB && !!globalThis.crypto?.subtle;
let told = false;
/** True once per start when secrets can't be stored here (no IndexedDB or WebCrypto): start-up says so in the inbox. */
export const takeSecretsUnsealed = () => !sealable() && !told && (told = true);
const enc = new TextEncoder(), dec = new TextDecoder();

const seal = async (key: CryptoKey, n: Secret, v: string): Promise<Sealed> => {
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12))); // a fresh one for every value
  return { iv, ct: await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(n) }, key, enc.encode(v)) };
};
const open = async (key: CryptoKey, n: Secret, s: Sealed) => dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: s.iv, additionalData: enc.encode(n) }, key, s.ct));

const write = async (vault: Vault, name: string, v: string) => {
  await vault.set(name, v);
  if ((await vault.get(name)) !== v) throw new UserError("The Keychain did not keep a key; the sealed copy stays.");
};

/** Moves the copy here to the Keychain. `mine`: saved by this build, so newer than what the Keychain has. */
const keep = async (db: UseStore, vault: Vault, n: Secret, v: string, mine: boolean) => {
  const there = await vault.get(n); // never write over what can't be read
  if (mine || !there || there === v) await write(vault, n, v);
  else {
    let i = 1, held = await vault.get(`${n}.other1`);
    while (held && held !== v) held = await vault.get(`${n}.other${++i}`);
    if (!held) await write(vault, `${n}.other${i}`, v);
    console.warn(`A different ${n} key was found outside the Keychain: the Keychain's stays in use, the other is kept as ${n}.other${i}`);
    mem.set(n, there);
  }
  await set(`moved:${n}`, true, db); // before the copy goes
  await del(`v:${n}`, db);
};

/** Fills `mem` from the Keychain and moves sealed copies there; returns only once every name not known here has answered. */
async function fromVault(vault: Vault, db: UseStore | null, mine = new Set<Secret>()) {
  for (let waiting = ALL; ; await vault.refused()) {
    const unread: Secret[] = [];
    for (const n of waiting) {
      const here = mem.get(n);
      try {
        const there = await vault.get(n);
        if (!here) {
          if (there) mem.set(n, there);
          if (db) await (there ? set(`moved:${n}`, true, db) : del(`moved:${n}`, db));
        } else if (db) await keep(db, vault, n, here, mine.has(n));
      } catch (e) {
        console.warn("A key could not be moved to or read from the Keychain", n, e);
        // a copy that isn't ours, for a name the Keychain holds: not to be used until the Keychain has answered
        if (!mem.has(n) || (db && !mine.has(n) && (await get(`moved:${n}`, db)))) unread.push(n);
      }
    }
    if (!(waiting = unread).length) return;
  }
}

/** One tab at a time, where the browser can: two that start together would each make a key, and what the first then saves opens for nobody. */
const alone = <T,>(f: () => Promise<T>): Promise<T> => { const locks = globalThis.navigator?.locks; return locks ? (locks.request("utopia:secrets", f) as Promise<T>) : f(); };
/** The key (made if there is none, or if what lies here doesn't open with it) and what opens with it, into `mem`. */
async function begin(db: UseStore) {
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
  const mine = new Set(sealed.filter(([, s]) => s?.mine).map(([n]) => n));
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
  return { key, lost, mine, had };
}

/** Start-up (web, after storage): decrypts into memory, moves plain copies over once. Resolves true when the key was lost (site data cleared). */
export async function openSecrets(db?: UseStore, vault?: Vault, missing?: () => Promise<Vault>): Promise<boolean> {
  if (!sealable()) return false; // nothing is stored: see setSecret
  try {
    const store = (db ??= createStore("utopia-secrets", "kv"));
    const { key, lost: gone, mine, had } = await alone(() => begin(store));
    let lost = gone;
    ready = { db, key };
    if (!tabs && globalThis.BroadcastChannel) (tabs = new BroadcastChannel("utopia:secrets")).onmessage = (e) => void (ALL.includes(e.data) && heard(e.data));
    for (const n of ALL) {
      const was = ls()?.getItem(old(n));
      if (was == null) continue;
      await set(`v:${n}`, await seal(key, n, was), db);
      mem.set(n, was);
      mine.delete(n);
      ls().removeItem(old(n)); // only once IndexedDB has the encrypted copy
    }
    if (!vault && missing && (await Promise.all(ALL.map((n) => get(`moved:${n}`, db!)))).some(Boolean)) vault = await missing();
    if (vault) {
      ready.vault = vault;
      await fromVault(vault, db, mine);
      if (had.length) lost = lost && had.some((n) => !mem.has(n as Secret)); // cleared site data loses nothing the Keychain holds
    }
    mark();
    return lost;
  } catch (e) {
    console.warn("Secrets are not stored: sealed storage failed to open", e);
    ready = null;
    if (vault) await fromVault(vault, null); // still read what the Keychain holds: an empty answer would get a new key made
    return false;
  }
}

export const secret = (n: Secret) => (ready ? (mem.get(n) ?? "") : (mem.get(n) ?? ls()?.getItem(old(n)) ?? "")); // unsealed: this session's, else an earlier version's plain copy

export function setSecret(n: Secret, v: string) {
  if (!ready) { // never plain localStorage: kept for this session only, and said so
    if (v) mem.set(n, v), saveFailed(new Error("This browser has no secure storage (IndexedDB or WebCrypto), so this key is kept only until you close the tab."));
    else mem.set(n, ""), ls()?.removeItem(old(n)); // removing never needs storage
    return;
  }
  if (v && outlived(ls()?.getItem(WIPED) ?? null)) return; // a tab from before an erase
  const now = ready, { db, key, vault } = now, was = mem.get(n) ?? "";
  if (v) mem.set(n, v);
  else mem.delete(n);
  mark();
  waiting.set(n, (waiting.get(n) ?? 0) + 1);
  const save = async () => { // read, change and write as one, against the other tabs
    if (LISTS.has(n)) v = joined(await stored(now, n), was, v);
    if (waiting.get(n) === 1) { if (v) mem.set(n, v); else mem.delete(n); }
    if (!v) {
      await vault?.del(n); // first: a refusal leaves both, and says so
      await del(`moved:${n}`, db);
      return del(`v:${n}`, db);
    }
    await set(`v:${n}`, { ...(await seal(key, n, v)), ...(vault && { mine: true }) }, db);
    if (vault) await keep(db, vault, n, v, true);
  };
  chain = chain.then(() => alone(save)).then(() => tabs?.postMessage(n)).catch(saveFailed).finally(() => waiting.set(n, waiting.get(n)! - 1));
}

/** As secrets.ts: once the writes have landed, is something still stored under `n`? True when it can't be read. */
export async function secretStays(n: Secret): Promise<boolean> {
  await chain;
  try { return !!ls()?.getItem(old(n)) || !!(ready ? await stored(ready, n) : mem.get(n)); } catch { return true; }
}
/** As secrets.ts: deleted, and the write has landed. */
export async function dropSecret(n: Secret) {
  setSecret(n, "");
  await chain;
}
