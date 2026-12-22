import { gcm } from "@noble/ciphers/aes.js";
import { tryParse } from "@utopia/util/json";
import { shaHex } from "@utopia/util/hash";
import { bytesToHex, bytesToUtf8, hexToBytes, randomBytes, utf8ToBytes } from "@noble/ciphers/utils.js";
import * as LocalAuth from "expo-local-authentication";
import { AppState, Platform } from "react-native";
import { filesIn } from "./folder";
import { desktop } from "./desktop";
import { secret, setSecret } from "@utopia/net/secrets";
import { setShutCheck } from "@utopia/runtime/shut";
import { space } from "@utopia/runtime/session/sync";
import { overlay } from "@utopia/runtime/session/crdt";
import { passkeyOn, webPasskey, webPasskeySupported } from "./webPasskey";
import { ls } from "@utopia/util/store";

/**
 * Per-app lock (docs/roadmap/design/app-lock.md, section 7). A locked app's data is sealed (AES-256-GCM, the app id as extra data)
 * under its own random key K wherever it goes: this device's storage, History, snapshots, the sync folder, backups. The device's
 * own check opens it (Face ID, Touch ID or the phone's passcode; the Mac app's bridge; a passkey on the web, only when turned on)
 * until Utopia has been in the background a while, when K leaves memory again. Phones keep K in the Keychain / Keystore, this
 * device only and not tied to biometrics, so a background sync can merge it; the app's screen is what the check guards. Other
 * devices get K wrapped by the sync key (snapshot `locks`); the web keeps only that wrap. No recovery: lose every copy, lose the data.
 */
/** Sealed data as it is stored and synced. `$k` names the key (a short hash); `$files` the media files it names, so no clean-up drops them. */
export type Sealed = { $sealed: string; $k: string; $files?: string[]; $edits?: unknown };
/** A lock as snapshots carry it: K wrapped (`w`) by the sync key that `s` names; neither when the locking device had no sync code. */
export type Lock = { s?: string; w?: string };
/** What library.data gives for a locked app that isn't open: other apps, flows, search and the AI read this, not its data. */
const LOCKED = { $locked: true } as const;

const KEY = "utopia:locks", AFTER = "utopia:relockMin";
const web = () => Platform.OS === "web";
let cache: [string, Record<string, Lock>] = ["", {}]; // read on every data read: parse only when it changed
const locks = (): Record<string, Lock> => {
  const t = ls()?.getItem(KEY) ?? "{}"; // no storage (tests, a worker): nothing is locked
  if (t !== cache[0]) try { const v = JSON.parse(t); cache = [t, v && typeof v === "object" && !Array.isArray(v) ? v : {}]; } catch { cache = [t, {}]; }
  return cache[1];
};
const put = (l: Record<string, Lock>) => (Object.keys(l).length ? ls().setItem(KEY, JSON.stringify(l)) : ls().removeItem(KEY));
const heard = new Set<() => void>();
const tell = () => heard.forEach((f) => f());
/** Lock, unlock, relock or a sync's locks: screens that show an app's lock redraw. */
export const onLocks = (f: () => void) => (heard.add(f), () => void heard.delete(f));

const kid = (k: Uint8Array, n = 0) => shaHex(new Uint8Array([...k, n]), 8);
const aad = (what: string, id: string) => utf8ToBytes(`utopia-${what}:${id}`);
const box = (k: Uint8Array, what: string, id: string, b: Uint8Array) => { const n = randomBytes(12); return bytesToHex(n) + bytesToHex(gcm(k, n, aad(what, id)).encrypt(b)); };
const unbox = (k: Uint8Array, what: string, id: string, hex: string) => { const b = hexToBytes(hex); return gcm(k, b.slice(0, 12), aad(what, id)).decrypt(b.slice(12)); };

const spaces: Record<string, Uint8Array> = {};
/** The sync key (sync.ts `space`, from the sync code in secrets): it already guards the relay copy; here it also wraps K. */
const syncKey = (): Uint8Array | null => {
  try {
    const code = JSON.parse(secret("sync"))?.code;
    return typeof code === "string" && code ? (spaces[code] ??= space(code).key) : null;
  } catch {
    return null;
  }
};
const wrap = (id: string, k: Uint8Array): Lock => { const s = syncKey(); return s ? { s: kid(s, 2), w: box(s, "key", id, k) } : {}; };
const unwrap = (id: string, l?: unknown): Uint8Array | null => {
  const s = syncKey(), w = l as Lock | undefined;
  if (!s || typeof w?.w !== "string" || w.s !== kid(s, 2)) return null;
  try { return unbox(s, "key", id, w.w); } catch { return null; }
};

export const isSealed = (v: unknown): v is Sealed => !!v && typeof v === "object" && typeof (v as Sealed).$sealed === "string";
export const sealWith = (id: string, k: Uint8Array, v: unknown): Sealed => {
  const files = [...filesIn(v)].map((n) => `media:${n}`);
  return { $sealed: box(k, "data", id, utf8ToBytes(JSON.stringify(v))), $k: kid(k), ...(files.length && { $files: files }) };
};
const openWith = (id: string, k: Uint8Array, v: Sealed): unknown => {
  if (v.$k !== kid(k)) throw new Error("Sealed under another key");
  const data = JSON.parse(bytesToUtf8(unbox(k, "data", id, v.$sealed)));
  return v.$edits === undefined ? data : overlay(data, v.$edits); // edits a device made before it saw the lock (crdt.ts)
};

// K at rest: phones only (Keychain / Keystore via secrets.ts, read fresh each time, never cached there)
const held = (id: string): Uint8Array | null => {
  if (web()) return null;
  const h = secret(`lock.${id}`);
  return /^[0-9a-f]{64}$/.test(h) ? hexToBytes(h) : null;
};
const hold = (id: string, k: Uint8Array | null) => void (!web() && setSecret(`lock.${id}`, k ? bytesToHex(k) : ""));

const open = new Map<string, Uint8Array>(); // app id → K, while unlocked
const plain = new Map<string, { box: string; json: string }>(); // the last data opened, so a screen's reads don't decrypt each time
const raw = (id: string) => ls()?.getItem(`utopia:data:${id}`) ?? "";
/** Stored data sealed under another key than `k`: two devices locked it at once. Never written over, never opened as empty. */
const other = (id: string, k: Uint8Array) => raw(id).startsWith('{"$sealed":') && (JSON.parse(raw(id)) as Sealed).$k !== kid(k);
/** Locked: a lock record here, or its data is sealed (a snapshot from an older Utopia may have dropped the record). */
export const isLocked = (id: string) => id in locks() || raw(id).startsWith('{"$sealed":');
/** Locked and not open now: the app's screen shows the lock, and its data reads as LOCKED. */
export const isShut = (id: string) => !open.has(id) && isLocked(id);
setShutCheck(isShut, isLocked);

/** What library.data gives: the data, opened while the app is unlocked; LOCKED while it's shut. */
export function view(id: string, v: unknown): unknown {
  if (!isSealed(v) && !(id in locks())) return v;
  const k = open.get(id);
  if (!k) return { ...LOCKED };
  if (!isSealed(v)) return v;
  try {
    const at = v.$sealed + (v.$edits === undefined ? "" : JSON.stringify(v.$edits));
    if (plain.get(id)?.box !== at) plain.set(id, { box: at, json: JSON.stringify(openWith(id, k, v)) });
    return JSON.parse(plain.get(id)!.json);
  } catch {
    return { ...LOCKED }; // sealed under a key this device doesn't hold (two devices locked it at once)
  }
}
/** What library.save stores: a locked app's data sealed; refused while it's shut. */
export function toStore(id: string, v: unknown, name = id): unknown {
  if (!isLocked(id)) return v;
  const k = open.get(id);
  if (!k) throw new Error(`${name} is locked`);
  if (other(id, k)) throw new Error(`${name} was locked on another device with another key`);
  const s = sealWith(id, k, v);
  plain.set(id, { box: s.$sealed, json: JSON.stringify(v) });
  return s;
}
/** Sealed data (History, a restore) opened with the key in use; throws while the app is shut. */
export const unseal = (id: string, v: unknown, name = id) => {
  if (!isSealed(v)) return v;
  const k = open.get(id);
  if (!k) throw new Error(`${name} is locked`);
  return openWith(id, k, v);
};

/** The locks a snapshot carries, installed apps only. A wrap made under an older sync code is made again when the key is here. */
export function snapLocks(ids: string[]): Record<string, Lock> | undefined {
  const all = { ...locks() };
  if (!Object.keys(all).length) return undefined;
  const s = syncKey();
  let redone = false;
  for (const id of Object.keys(all)) {
    const k = s && all[id].s !== kid(s, 2) ? (open.get(id) ?? held(id)) : null;
    if (!k) continue;
    all[id] = wrap(id, k);
    redone = true;
  }
  if (redone) put(all);
  const out = Object.fromEntries(ids.filter((id) => all[id]).map((id) => [id, all[id]]));
  return Object.keys(out).length ? out : undefined;
}

/**
 * A merged snapshot's locks, taken in. Whether an app is locked follows its data: sealed, or no data yet and a lock listed.
 * A lock turned off elsewhere (its data came back in the clear) goes here too, with its key. Phones keep the key they unwrap,
 * so the lock opens here and a background sync can merge; a phone that already holds one keeps its own wrap.
 */
export function takeLocks(got: Record<string, unknown> | undefined, data: (id: string) => unknown, ids: string[]) {
  const mine = locks(), next: Record<string, Lock> = {};
  for (const id of ids) {
    const d = data(id), l = (got?.[id] ?? undefined) as Lock | undefined;
    if (!isSealed(d) && !(d === undefined && l)) continue;
    next[id] = mine[id] && (held(id) || open.has(id)) ? mine[id] : l && typeof l === "object" ? { ...(typeof l.s === "string" && { s: l.s }), ...(typeof l.w === "string" && { w: l.w }) } : (mine[id] ?? {});
    if (!web() && !held(id)) { const k = unwrap(id, next[id]); if (k) hold(id, k); }
  }
  for (const id of Object.keys(mine)) if (!next[id]) forgetLock(id);
  put(next);
  tell();
}
/** Keeps a locked app's key with its recoverable copy (trash): the record re-wrapped by the sync key, and on phones the Keychain key copied under `tag`. Never in the clear. Undefined when it isn't locked. */
export function parkLock(id: string, tag: string): Lock | undefined {
  const l = locks()[id];
  if (!l) return undefined;
  const k = open.get(id) ?? held(id);
  if (k && !web()) setSecret(`lock.${tag}`, bytesToHex(k));
  return k && syncKey() ? wrap(id, k) : l;
}
/** Puts a parked lock back for the app: its record, and the Keychain key. */
export function unparkLock(id: string, tag: string, l: Lock) {
  put({ ...locks(), [id]: l });
  if (!web()) { const h = secret(`lock.${tag}`); if (/^[0-9a-f]{64}$/.test(h)) setSecret(`lock.${id}`, h); }
  dropParked(tag);
  tell();
}
/** Its recoverable copy is gone for good: so is the parked key. */
export const dropParked = (tag: string) => void (!web() && setSecret(`lock.${tag}`, ""));
/** The app was removed, or its lock turned off: its record and key go. */
export function forgetLock(id: string) {
  const key = !!held(id);
  if (!key && !(id in locks()) && !open.has(id)) return;
  const { [id]: _, ...rest } = locks();
  put(rest);
  if (key) hold(id, null);
  open.get(id)?.fill(0);
  open.delete(id);
  plain.delete(id);
  tell();
}

/** This device can check it's you: a phone with a passcode (Face ID and fingerprint fall back to it), the Mac app's bridge, a browser with passkeys turned on. */
export async function canCheck() {
  if (!web()) return ((await LocalAuth.getEnrolledLevelAsync().catch(() => 0)) ?? 0) > 0;
  if ((await desktop())?.has("unlock")) return true;
  return passkeyOn() && (await webPasskeySupported());
}
/** Locking needs a check here; on the web a passkey (a switch in Settings) or the Mac app. Quick, for menus: the real test is in newLock. */
export const canLockHere = () => !web() || passkeyOn() || !!(globalThis as { utopiaMac?: unknown }).utopiaMac;
async function check(reason: string) {
  if (!web()) return (await LocalAuth.authenticateAsync({ promptMessage: reason, disableDeviceFallback: false })).success;
  const m = await desktop();
  if (m?.has("unlock")) {
    const r = await m.call<unknown>("unlock", { reason }).catch(() => false);
    return r === true || (r as { ok?: unknown } | null)?.ok === true;
  }
  return passkeyOn() && (await webPasskey()) === "ok";
}

/** A new sync code takes the app locks with it (`snapLocks`), so changing code on a device with locks needs its check first. */
export const mayMoveLocks = async (ids: string[]) => !ids.some(isLocked) || !(await canCheck()) || check("Move your app locks to the new sync code");

/** Turns the lock on after the device's check: a new K, kept (phones) and wrapped by the sync key. Returns K to seal the data with. */
export async function newLock(id: string, name = id): Promise<Uint8Array> {
  if (!(await canCheck())) throw new Error(web() ? "Here nothing can check it's you: turn on Touch ID or Windows Hello in Settings, or lock it on your phone or Mac" : "Set a passcode on this phone first");
  if (web() && !syncKey()) throw new Error("Set up sync first: here the app's key is kept only wrapped by your sync code");
  if (!(await check(`Lock ${name}`))) throw new Error(`${name} wasn't locked: the check didn't pass`);
  const k = randomBytes(32);
  hold(id, k);
  if (!web() && !held(id)) throw new Error(`${name} wasn't locked: the Keychain didn't keep its key`);
  put({ ...locks(), [id]: wrap(id, k) });
  open.set(id, new Uint8Array(k));
  watch();
  tell();
  return k;
}

/** The device's check, then the app opens until relock. False when the check didn't pass; throws when this device has no key for it. */
export async function unlock(id: string, name = id): Promise<boolean> {
  if (open.has(id)) return true;
  if (!held(id) && !locks()[id]?.w) throw new Error(`${name}'s key isn't on this device: sync with a device that has it`);
  if (!(await check(`Unlock ${name}`))) return false;
  const k = held(id) ?? unwrap(id, locks()[id]);
  if (!k) throw new Error(`${name}'s key isn't on this device: sync with a device that has it`);
  if (other(id, k)) throw new Error(`${name} was locked on another device with another key: open it there`);
  open.set(id, k);
  const v = tryParse<unknown>(raw(id) || null, undefined); // plain edits that rode along with the sealed data are sealed in with it now
  if (isSealed(v) && v.$edits !== undefined) ls().setItem(`utopia:data:${id}`, JSON.stringify(sealWith(id, k, openWith(id, k, v))));
  watch();
  tell();
  return true;
}

/** Locks every open app now: their keys leave memory. With an id, only that app. */
export function relock(id?: string) {
  for (const [a, k] of open) {
    if (id && a !== id) continue;
    k.fill(0);
    open.delete(a);
    plain.delete(a);
  }
  tell();
}
/** Minutes in the background before open apps lock again (a setting; 5 by default). */
export const relockMin = () => Number(ls().getItem(AFTER)) || 5;
export const setRelockMin = (n: number) => (n === 5 ? ls().removeItem(AFTER) : ls().setItem(AFTER, String(n)));

let watching = false, away = 0, timer: ReturnType<typeof setTimeout> | undefined;
/** Once something is open: background starts the clock; coming back after it ran out locks too (timers sleep in the background). */
function watch() {
  if (watching || !AppState?.addEventListener) return;
  watching = true;
  AppState.addEventListener("change", (s) => {
    if (s === "background") {
      away = Date.now();
      clearTimeout(timer);
      timer = setTimeout(() => relock(), relockMin() * 6e4);
    } else if (s === "active") {
      clearTimeout(timer);
      if (away && Date.now() - away >= relockMin() * 6e4) relock();
      away = 0;
    }
  });
}
