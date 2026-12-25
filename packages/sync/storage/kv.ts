import { clear, createStore, del, entries, get, set, setMany, type UseStore } from "idb-keyval";
import { Platform } from "react-native";
import { keepStorage } from "../persist";
import { big, rescued } from "@utopia/util/keys";
import { bornWith, outlived, WIPED } from "@utopia/util/wiped";
import { bolted } from "@utopia/util/floor";

/**
 * Where saved things live. Phones: expo-sqlite's localStorage (synchronous, no 5 MB cap), untouched here.
 * Web: localStorage holds about 5 MB, so the big keys live in IndexedDB behind an in-memory copy with the same
 * synchronous getItem / setItem / removeItem, served as `globalThis.localStorage` so every reader sees one store.
 * Small settings read before first paint (theme, lock, home style, inbox seen) stay in real localStorage.
 * Tabs: each holds its own copy, so writes take a Web Lock and a BroadcastChannel names the changed key to the others.
 */
export { big };

export { onSaveFailed, saveFailed } from "@utopia/net/failed"; // its own file: perms.ts and the relay need it without react-native
import { saveFailed } from "@utopia/net/failed";

const changes = new Set<() => void>();
let soon: ReturnType<typeof setTimeout> | undefined;
/** Another tab saved something (web): device.ts passes it to its onSynced listeners, which reload what's on screen. */
export const onChanged = (f: () => void) => (changes.add(f), () => void changes.delete(f));
const changed = () => (clearTimeout(soon), (soon = setTimeout(() => changes.forEach((f) => f()), 50))); // one reload for a burst

const keys = (s: Storage) => Array.from({ length: s.length }, (_, i) => s.key(i) ?? "");

/**
 * Runs `f` (synchronous, writes several keys) as the only tab doing so: over what the other tabs have saved by then, and until its own writes have landed.
 * Phones, and a browser without Web Locks: at once. A turn that doesn't come within TURN (a tab that hangs) is not waited for longer.
 * Locks are always taken in this order: `utopia:commit`, then `utopia:storage`.
 */
export let alone = async (f: () => void): Promise<void> => f();
const TURN = 10_000;
/** What a save becomes when another tab saved the same key since this one last read it: `now` is what is stored, `from` what this tab knew (undefined: nothing), `to` what it saves. Undefined: `to`, as it is. */
type Join = (k: string, now: string, from: string | undefined, to: string) => string | undefined;
let join: Join = () => undefined;
export const setJoin = (f: Join) => void (join = f);

/** Loads IndexedDB into memory, moves big keys an older version left in localStorage across once, and returns one Storage over both. */
export async function mirror(real: Storage, db: UseStore = createStore("utopia", "kv")): Promise<Storage> {
  let mem: Map<string, string> | null;
  try {
    await globalThis.navigator?.locks?.request("utopia:storage", () => undefined); // saves the page before this one left behind land first: read what they wrote
    mem = new Map(await entries<string, string>(db));
    const old = keys(real).filter(big).map((k) => [k, real.getItem(k) ?? ""] as [string, string]);
    // Both hold a key when a start couldn't open IndexedDB and saved here instead. Those saves win; what they replace is set aside, not lost.
    const aside = old.filter(([k, v]) => rescued(k) && mem!.has(k) && mem!.get(k) !== v).map(([k]) => [mem!.has(`utopia:bad:${k}`) ? `utopia:bad:${k}#${Date.now()}` : `utopia:bad:${k}`, mem!.get(k)!] as [string, string]);
    if (aside.length) await setMany(aside, db);
    aside.forEach(([k, v]) => mem!.set(k, v));
    if (old.length) await setMany(old, db); // deleted from localStorage only once IndexedDB has them
    old.forEach(([k, v]) => (mem!.set(k, v), real.removeItem(k)));
  } catch (e) {
    console.warn("IndexedDB isn't available: saving to localStorage", e);
    mem = null;
  }
  const idb = (k: string) => !!mem && big(k);
  bornWith(real.getItem(WIPED));
  const gone = () => outlived(real.getItem(WIPED));
  const all = () => [...new Set([...keys(real), ...(mem?.keys() ?? [])])];
  // Tabs. One writer at a time (no Web Locks: best effort); the key goes to the others once IndexedDB has it.
  // A write of ours still waiting beats news of another tab's: the lock puts ours after theirs.
  const locks = globalThis.navigator?.locks, tabs = mem && globalThis.BroadcastChannel ? new BroadcastChannel("utopia:storage") : null;
  const mine = new Map<string | null, number>(); // writes of ours on their way to IndexedDB, per key (null: a clear)
  const known = new Map(mem ?? []); // what IndexedDB held when this tab last read or wrote it, per key
  const busy = (k: string) => !!(mine.get(k) || mine.get(null));
  // Once a save has failed, deletes stop reaching IndexedDB until the next start: a recovery copy (trash, History) that didn't land
  // must not be followed by the delete it was guarding, or a reload loses both. Memory still drops it, so this visit looks right.
  let failedOnce = false, queue: Promise<unknown> = Promise.resolve();
  const later = (k: string | null, op: () => Promise<unknown>, drops = false) => {
    const n = (d: number) => mine.set(k, (mine.get(k) ?? 0) + d);
    const run = () => (drops && failedOnce ? Promise.resolve() : op().then(() => tabs?.postMessage(k), (e) => { failedOnce = true; throw e; })).finally(() => n(-1)); // inside the lock: no one writes between
    n(1);
    // In order, so a delete knows whether the save before it landed; a failed write shows the banner. With Web Locks the request is made now (the lock queue keeps the order), not after the save before it: a page left within moments has no later step left to make.
    if (locks) void locks.request("utopia:storage", run).catch(saveFailed);
    else queue = queue.then(() => run().catch(saveFailed));
  };
  /** Inside the lock: written at once (a page left now has no later step), then joined if another tab's save that this one hasn't heard of was there. */
  const land = async (k: string, v: string) => {
    if (gone()) return; // queued before the erase, its turn came after
    const [now] = await Promise.all([get<string>(k, db), set(k, v, db)]), from = known.get(k); // asked in this order: `now` is what was there before
    const out = (now !== undefined && now !== from && now !== v ? join(k, now, from, v) : undefined) ?? v;
    if (out !== v) await set(k, out, db);
    const last = mine.get(k) === 1 && mem!.get(k) === v; // no later save of ours is waiting: that one was made from `v`, and is joined in its turn
    known.set(k, last ? out : v);
    if (last && out !== v) (mem!.set(k, out), changed());
  };
  /** Under the lock `name`, or false when it didn't come in time. */
  const inTurn = async (name: string, f: () => unknown) => {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), TURN);
    let ran = false;
    try { await locks!.request(name, { signal: stop.signal }, async () => { ran = true; clearTimeout(t); await f(); }); } catch (e) { if (ran) throw e; } finally { clearTimeout(t); }
    return ran;
  };
  if (mem && locks) alone = async (f) => {
    const ran = await inTurn("utopia:commit", async () => {
      await inTurn("utopia:storage", () => heard(null).catch(() => undefined)); // can't be read now: as it is here
      f();
      await inTurn("utopia:storage", () => undefined); // behind its own writes
    });
    if (!ran) f();
  };
  // Read what IndexedDB holds now rather than trust a sent value: a message can arrive after a later write of ours.
  const heard = async (k: string | null) => {
    const now = new Map(k === null ? await entries<string, string>(db) : [[k, await get<string>(k, db)]]);
    let diff = false;
    for (const key of k === null ? new Set([...mem!.keys(), ...now.keys()]) : [k]) {
      const v = now.get(key);
      if (busy(key)) continue;
      if (v === undefined) known.delete(key); else known.set(key, v);
      if (mem!.get(key) === v) continue;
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
      if (gone() || bolted(k)) return; // every save lands here
      if (k === WIPED) bornWith(String(v));
      void keepStorage(); // the first save asks the browser to keep it (once)
      if (idb(k)) return (mem!.set(k, String(v)), later(k, () => land(k, String(v)), k === "utopia:syncBase")); // the base of the next sync comes last, and not at all after a save that failed: it must never say this device has what it couldn't store
      try {
        real.setItem(k, v);
      } catch (e) {
        saveFailed(e);
      }
    },
    removeItem: (k) => (gone() ? undefined : idb(k) ? (mem!.delete(k), later(k, () => del(k, db).then(() => void known.delete(k)), true)) : real.removeItem(k)),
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
    .then(openKeys) // decrypted before first render so secret() can stay synchronous
    .then((lost) => void (secretsLost = lost));
}

/** Web and Mac app: the secrets, ready to read. It doesn't resolve while the Keychain refuses, so no screen or sync starts. */
export const openKeys = async () => (await import("@utopia/net/secrets.web")).openSecrets(undefined, await keychain(), heldKeychain); // web only

const UNREAD = "Your saved keys couldn't be read from the Keychain: unlock it or allow access, then try again.";
const OLD = "Your saved keys are in the Mac's Keychain, which this version of the app can't read. Update the Mac app, then try again.";

/** Keys have moved to the Keychain but there is none to ask: asks the shell again, and holds until it answers. */
async function heldKeychain() {
  for (;;) {
    const found = await keychain();
    if (found) return found;
    await tryAgain((await (await import("../desktop")).desktop()) ? OLD : UNREAD);
  }
}

/** One sentence and a button over the splash; resolves on the tap. */
const tryAgain = (sentence = UNREAD) => new Promise<void>((done) => {
  const box = document.createElement("div"), text = document.createElement("p"), button = document.createElement("button");
  box.setAttribute("role", "alertdialog");
  box.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;text-align:center;background:Canvas;color:CanvasText;font:16px system-ui";
  text.textContent = sentence;
  button.textContent = "Try again";
  button.onclick = () => (box.remove(), done());
  box.append(text, button);
  document.body.append(box);
});

/** The Mac app's login Keychain. Bridge 3 and up: older shells answered a refused read like a missing key. */
async function keychain() {
  const d = await (await import("../desktop")).desktop();
  if (!d || d.bridge < 3 || !d.has("secretGet") || !d.has("secretSet") || !d.has("secretDel")) return undefined;
  return {
    get: (name: string) => d.call<string | null>("secretGet", { name }),
    set: (name: string, value: string) => d.call("secretSet", { name, value }),
    del: (name: string) => d.call("secretDel", { name }),
    refused: () => tryAgain(),
  };
}

let secretsLost = false;
/** True once after a start where the web secrets' key was gone (site data cleared): start-up says so in the inbox. */
export const takeSecretsLost = () => {
  const was = secretsLost;
  secretsLost = false;
  return was;
};
