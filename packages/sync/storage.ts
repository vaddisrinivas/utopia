import { clear, createStore, del, entries, get, set, setMany, type UseStore } from "idb-keyval";
import { Platform } from "react-native";
import { log } from "../device/log";
import { keepStorage } from "../../packages/native/persist";

/**
 * Where saved things live. Phones: expo-sqlite's localStorage (synchronous, no 5 MB cap), untouched here.
 * Web: localStorage holds about 5 MB, so the big keys live in IndexedDB behind an in-memory copy with the same
 * synchronous getItem / setItem / removeItem, served as `globalThis.localStorage` so every reader sees one store.
 * Small settings read before first paint (theme, lock, home style, inbox seen) stay in real localStorage.
 * Tabs: each holds its own copy, so writes take a Web Lock and a BroadcastChannel names the changed key to the others.
 */
const BIG = /^utopia:(pkg|data|history|gamefiles):|^utopia:(repo|syncBase|crdt|folderBase|inbox|conflicts|gone)$/;
export const big = (k: string) => BIG.test(k);

const failed = new Set<(e: unknown) => void>();
let missed: unknown; // a failure before the banner was listening
/** Every failed save, on any platform (a full disk, a full browser quota): the banner says so. */
export const saveFailed = (e: unknown) => void (log("", "save", "a save failed"), failed.size ? failed.forEach((f) => f(e)) : (missed = e));
export const onSaveFailed = (f: (e: unknown) => void) => {
  failed.add(f);
  if (missed !== undefined) f(missed), (missed = undefined);
  return () => void failed.delete(f);
};

const changes = new Set<() => void>();
let soon: ReturnType<typeof setTimeout> | undefined;
/** Another tab saved something (web): device.ts passes it to its onSynced listeners, which reload what's on screen. */
export const onChanged = (f: () => void) => (changes.add(f), () => void changes.delete(f));
const changed = () => (clearTimeout(soon), (soon = setTimeout(() => changes.forEach((f) => f()), 50))); // one reload for a burst

const keys = (s: Storage) => Array.from({ length: s.length }, (_, i) => s.key(i) ?? "");

/** Loads IndexedDB into memory, moves big keys an older version left in localStorage across once, and returns one Storage over both. */
export async function mirror(real: Storage, db: UseStore = createStore("utopia", "kv")): Promise<Storage> {
  let mem: Map<string, string> | null;
  try {
    mem = new Map(await entries<string, string>(db));
    const old = keys(real).filter(big).map((k) => [k, real.getItem(k) ?? ""] as [string, string]);
    if (old.length) await setMany(old, db); // deleted from localStorage only once IndexedDB has them
    old.forEach(([k, v]) => (mem!.set(k, v), real.removeItem(k)));
  } catch (e) {
    console.warn("IndexedDB isn't available: saving to localStorage", e);
    mem = null;
  }
  const idb = (k: string) => !!mem && big(k);
  const all = () => [...new Set([...keys(real), ...(mem?.keys() ?? [])])];
  // Tabs. One writer at a time (no Web Locks: best effort); the key goes to the others once IndexedDB has it.
  // A write of ours still waiting beats news of another tab's: the lock puts ours after theirs.
  const locks = globalThis.navigator?.locks, tabs = mem && globalThis.BroadcastChannel ? new BroadcastChannel("utopia:storage") : null;
  const mine = new Map<string | null, number>(); // writes of ours on their way to IndexedDB, per key (null: a clear)
  const busy = (k: string) => !!(mine.get(k) || mine.get(null));
  // Once a save has failed, deletes stop reaching IndexedDB until the next start: a recovery copy (trash, History) that didn't land
  // must not be followed by the delete it was guarding, or a reload loses both. Memory still drops it, so this visit looks right.
  let failedOnce = false, queue: Promise<unknown> = Promise.resolve();
  const later = (k: string | null, op: () => Promise<unknown>, drops = false) => {
    const n = (d: number) => mine.set(k, (mine.get(k) ?? 0) + d);
    const run = () => (drops && failedOnce ? Promise.resolve() : op().then(() => tabs?.postMessage(k), (e) => { failedOnce = true; throw e; })).finally(() => n(-1)); // inside the lock: no one writes between
    n(1);
    queue = queue.then(() => (locks ? locks.request("utopia:storage", run) : run()).catch(saveFailed)); // in order, so a delete knows whether the save before it landed; a failed write shows the banner
  };
  // Read what IndexedDB holds now rather than trust a sent value: a message can arrive after a later write of ours.
  const heard = async (k: string | null) => {
    const now = new Map(k === null ? await entries<string, string>(db) : [[k, await get<string>(k, db)]]);
    let diff = false;
    for (const key of k === null ? new Set([...mem!.keys(), ...now.keys()]) : [k]) {
      const v = now.get(key);
      if (busy(key) || mem!.get(key) === v) continue;
      if (v === undefined) mem!.delete(key);
      else mem!.set(key, v);
      diff = true;
    }
    if (diff) changed();
  };
  if (tabs) tabs.onmessage = (e: MessageEvent<string | null>) => void heard(e.data).catch(() => undefined);
  globalThis.addEventListener?.("storage", changed); // small keys: real localStorage already tells other tabs
  return {
    getItem: (k) => (idb(k) ? (mem!.get(k) ?? null) : real.getItem(k)),
    setItem(k, v) {
      void keepStorage(); // the first save asks the browser to keep it (once)
      if (idb(k)) return (mem!.set(k, String(v)), later(k, () => set(k, String(v), db)));
      try {
        real.setItem(k, v);
      } catch (e) {
        saveFailed(e);
      }
    },
    removeItem: (k) => (idb(k) ? (mem!.delete(k), later(k, () => del(k, db), true)) : real.removeItem(k)),
    clear: () => (real.clear(), mem && (mem.clear(), later(null, () => clear(db), true))),
    key: (i) => all()[i] ?? null,
    get length() {
      return all().length;
    },
  };
}

/** Start-up. Web: resolves once IndexedDB is in memory and `globalThis.localStorage` serves it. Phones, or already open: ready now (null). */
export function openStorage(): Promise<void> | null {
  const own = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  // only over the browser's own Storage: never a mirror over a mirror (a hot reload would "move" its keys and delete them)
  if (Platform.OS !== "web" || !globalThis.indexedDB || !(globalThis.localStorage instanceof Storage) || own?.configurable === false) return null;
  return mirror(globalThis.localStorage)
    .then((value) => void Object.defineProperty(globalThis, "localStorage", { configurable: true, value }))
    .then(() => import("../../packages/native/secrets.web")) // web only; decrypted before first render so secret() can stay synchronous
    .then((m) => m.openSecrets())
    .then((lost) => void (secretsLost = lost));
}

let secretsLost = false;
/** True once after a start where the web secrets' key was gone (site data cleared): start-up says so in the inbox. */
export const takeSecretsLost = () => {
  const was = secretsLost;
  secretsLost = false;
  return was;
};

/** How much is saved (characters, as Settings sizes an app's data) and, on the web, the browser's quota for this site. */
export async function storageUsed(): Promise<{ used: number; quota: number | null }> {
  const s = globalThis.localStorage;
  const used = keys(s).reduce((n, k) => n + k.length + (s.getItem(k)?.length ?? 0), 0);
  const est = await globalThis.navigator?.storage?.estimate?.().catch(() => undefined);
  return { used, quota: est?.quota ?? null };
}
