import { gcm } from "@noble/ciphers/aes.js";
import { canon, tryParse, parseJson } from "@utopia/util/json";
import { shaHex } from "@utopia/util/hash";
import { bytesToHex, bytesToUtf8, hexToBytes, randomBytes, utf8ToBytes } from "@noble/ciphers/utils.js";
import * as LocalAuth from "expo-local-authentication";
import { AppState, Platform } from "react-native";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { lockKeys } from "./devicesync";
import { filesIn, type Snapshot } from "./folder";
import { desktop } from "./desktop";
import { log } from "@utopia/net/log";
import { secret, setSecret } from "@utopia/net/secrets";
import { mayOpen } from "@utopia/net/rules";
import { setShutCheck } from "@utopia/runtime/shut";
import { space } from "@utopia/runtime/session/sync";
import { type Conflict, devId, known, load, onMyScreen, onKeyless, overlay, versionOf } from "@utopia/runtime/session/crdt";
import { FORM } from "@utopia/util/keys";
import { bare, merged, noted, screenOnly, timeOf, type Version } from "@utopia/runtime/session/sealedmerge";
import { readText } from "@utopia/runtime/session/counted";
import { type Keys, openRows, sealRows } from "./clashseal";
import { passkeyOn, webPasskey, webPasskeySupported } from "./webPasskey";
import { ls } from "@utopia/util/store";
import { UserError } from "@utopia/util/say";
import { since } from "@utopia/util/time";

/**
 * Per-app lock (docs/roadmap/design/app-lock.md, section 7). A locked app's data is sealed (AES-256-GCM, the app id as extra data)
 * under its own random key K wherever it goes: this device's storage, History, snapshots, the sync folder, backups. The device's
 * own check opens it (Face ID, Touch ID or the phone's passcode; the Mac app's bridge; a passkey on the web, only when turned on)
 * until Utopia has been in the background a while, when K leaves memory again. Phones keep K in the Keychain / Keystore, this
 * device only and not tied to biometrics, so a background sync can merge it; the app's screen is what the check guards. Other
 * devices get K wrapped by the sync key (snapshot `locks`); the web keeps only that wrap. No recovery: lose every copy, lose the data.
 * Keyring: two devices can lock the same app before they sync, so beside an app's lock record (`locks[id]`, the key for new
 * writes) every key is also listed under `<id>#<key id>`, wrapped the same way. Those entries are only ever added: each is its
 * own cell in sync, so data sealed under any of them stays openable.
 */
/** Sealed data as it is stored and synced. `$k` names the key (a short hash); `$files` the media files it names, so no clean-up drops them; `$same`: the version this is, but for what is on this device's screen (crdt.ts `versionOf`). */
export type Sealed = { $sealed: string; $k: string; $files?: string[]; $edits?: unknown; $same?: string };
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

const ringed = (r: string) => r.includes("#"); // app ids have no "#"
const spaces: Record<string, Uint8Array> = {};
const code = (): string => { const c = tryParse<{ code?: unknown } | null>(secret("sync") || null, null)?.code; return typeof c === "string" ? c : ""; };
const codeKey = (c: string) => (spaces[c] ??= space(c).key);
/** What wraps an app's keys: the content key's lock key (ADR 0168), without device keys the code's (sync.ts `space`). `s` in a record names the one it needs. */
const syncKey = (): Uint8Array | null => { const c = code(); return c ? lockKeys(c).now ?? codeKey(c) : null; };
const wrap = (id: string, k: Uint8Array): Lock => { const s = syncKey(); return s ? { s: kid(s, 2), w: box(s, "key", id, k) } : {}; };
/** The app's next own key: every device that holds the new content key makes the same one, a removed device can't. */
const nextKey = (id: string, k: Uint8Array, s: Uint8Array) => hkdf(sha256, s, k, utf8ToBytes(`utopia/lock/app/${id}`), 32);
const unwrap = (id: string, l?: unknown): Uint8Array | null => {
  const c = code(), w = l as Lock | undefined;
  if (!c || typeof w?.w !== "string") return null;
  const s = [codeKey(c), ...lockKeys(c).all].find((k) => kid(k, 2) === w.s);
  if (!s) return null;
  try { return unbox(s, "key", id, w.w); } catch { return null; }
};

export const isSealed = (v: unknown): v is Sealed => !!v && typeof v === "object" && typeof (v as Sealed).$sealed === "string";
export const sealWith = (id: string, k: Uint8Array, v: unknown): Sealed => {
  const files = [...filesIn(v)].map((n) => `media:${n}`);
  return { $sealed: box(k, "data", id, utf8ToBytes(JSON.stringify(v))), $k: kid(k), ...(files.length && { $files: files }) };
};
/** An app's data as it is sealed: with when each field was changed, so two devices' versions can be put together once opened (sealedmerge.ts). A copy from before has the data alone. */
type Timed = Version & { $times: 1 };
const timed = (v: unknown): v is Timed => !!v && typeof v === "object" && (v as Timed).$times === 1;
const openWhole = (id: string, k: Uint8Array, v: Sealed): Version => {
  if (v.$k !== kid(k)) throw new Error("Sealed under another key");
  const got = readText<unknown>(bytesToUtf8(unbox(k, "data", id, v.$sealed)));
  return timed(got) ? { ...(got.old && { old: 1 }), data: got.data, t: got.t, seen: got.seen } : { ...bare(got), old: 1 };
};
const openWith = (id: string, k: Uint8Array, v: Sealed): unknown => {
  const { data } = openWhole(id, k, v);
  return v.$edits === undefined ? data : overlay(data, v.$edits); // edits a device made before it saw the lock (crdt.ts)
};
/** Who changes a locked app here. A phone keeps it with the app's key, on this device only, so one restored from this one's backup is another; a browser, whose profile can be copied, is a new one each time Utopia opens. */
const thisRun = kid(randomBytes(32)).slice(0, 7);
function writer(id: string): string {
  if (web()) return thisRun;
  const name = `${id}.writer`;
  if (!held(name)) setSecret(`lock.${name}`, bytesToHex(randomBytes(32)));
  const mine = held(name);
  return mine ? kid(mine).slice(0, 7) : thisRun;
}
/** Sealed data of an open app, opened with whichever of its keys sealed it. */
const openSealed = (id: string, v: Sealed) => {
  const k = keyFor(id, v.$k);
  if (!k) throw new UserError("Sealed under another key");
  return openWith(id, k, v);
};

// K at rest: phones only (Keychain / Keystore via secrets.ts, read fresh each time, never cached there)
const held = (name: string): Uint8Array | null => {
  if (web()) return null;
  const h = secret(`lock.${name}`);
  return /^[0-9a-f]{64}$/.test(h) ? hexToBytes(h) : null;
};
/** Sets (or clears) the app's key in the Keychain; the one it replaces stays there under its key id. */
function hold(id: string, k: Uint8Array | null) {
  if (web()) return;
  const was = held(id);
  if (was) setSecret(`lock.${id}.${kid(was)}`, bytesToHex(was));
  setSecret(`lock.${id}`, k ? bytesToHex(k) : "");
}

/** Every key this device can get at for the app, by key id. */
function keys(id: string): Map<string, Uint8Array> {
  const all = locks(), out = new Map<string, Uint8Array>(), add = (k: Uint8Array | null) => void (k && out.set(kid(k), k));
  for (const [r, l] of Object.entries(all)) if (r.startsWith(`${id}#`)) add(held(`${id}.${r.slice(id.length + 1)}`) ?? unwrap(id, l));
  add(unwrap(id, all[id]));
  add(held(id));
  return out;
}
const HELD = "utopia:lockHeld"; // app id → the version of its entries here when a lock it can't open came in: it is kept as last synced
const heldBack = () => parseJson<Record<string, string>>(ls()?.getItem(HELD) || "{}");
export const isHeldBack = (id: string) => id in heldBack();
/** Lets go of a held app, after the round that told it to has set what counts as sent. */
export function letGo(id: string) {
  const all = heldBack();
  delete all[id];
  ls().setItem(HELD, JSON.stringify(all));
}
/**
 * What a round or a local write does with an app's data and record that came (row 431). False: take them. "keep": both stay as they are here.
 * A held app whose way is free again but was typed in since stays for this one round, so that what was typed is not counted as sent, and is let
 * go after it (letGo): "send" when no lock came, "lock" when one this device can open did; its record is taken and the typed entries are sealed.
 */
export function holdBack(id: string, data: unknown, locked: Record<string, unknown> | undefined, round: boolean): false | "keep" | "send" | "lock" {
  const all = heldBack(), was = all[id], now = shaHex(raw(id), 12);
  if (wouldLockOut(id, data, locked)) {
    if (!was) ls().setItem(HELD, JSON.stringify({ ...all, [id]: now }));
    return "keep";
  }
  if (!was) return false;
  if (!round || data === undefined) return "keep";
  if (now !== was) return isSealed(data) || locked?.[id] ? "lock" : "send";
  letGo(id);
  return false;
}
/** Why a shared app's rounds rest here: it is locked, or held back (431). The person's own store then has a sealed copy of it and the signs of a lock (424), and the library sends it as last synced: neither may reach the others. */
export const resting = (id: string, name = id): UserError | null => (isLocked(id) ? new UserError("{name} is locked, so it isn't shared any more until you unlock it", { name }) : isHeldBack(id) ? new UserError("{name} isn't syncing here", { name }) : null);
/** Locked, and no key on this device opens it (row 431): its screen says so. */
export function noKeyHere(id: string): boolean {
  const d = stored(id), ks = keys(id);
  return d ? !ks.has(d.$k) : id in locks() && !ks.size;
}
/** `all` with a ring entry for every key in `ks`, wrapped by the current sync key; true when something was added or wrapped again. */
function ring(all: Record<string, Lock>, id: string, ks: Map<string, Uint8Array>): boolean {
  const s = syncKey();
  let changed = false;
  for (const [n, k] of ks) {
    const r = `${id}#${n}`;
    if (all[r] && (!s || all[r].s === kid(s, 2))) continue;
    all[r] = wrap(id, k);
    changed = true;
  }
  return changed;
}

const open = new Map<string, Map<string, Uint8Array>>(); // app id → its keys by key id, while unlocked
const plain = new Map<string, { box: string; json: string }>(); // the last data opened, so a screen's reads don't decrypt each time
const raw = (id: string) => ls()?.getItem(`utopia:data:${id}`) ?? "";
const stored = (id: string) => (raw(id).startsWith('{"$sealed":') ? (JSON.parse(raw(id)) as Sealed) : null);
/** Taking this in would put entries that are readable here behind a lock no key on this device opens (row 431). An app with a lock record here, or sealed here, is not one of them. */
export function wouldLockOut(id: string, data: unknown, locked: Record<string, unknown> | undefined): boolean {
  const l = locked?.[id];
  if (id in locks() || stored(id) || ["", "{}"].includes(raw(id)) || (!l && !isSealed(data))) return false;
  return !opensWith(id, data, locked);
}
/** A key on this device, or one the record that came (with its ring of older keys) gives to it, opens this. `got`: the keys to begin with, and those of the record are put to them; none asks about the record alone. */
export function opensWith(id: string, data: unknown, locked: Record<string, unknown> | undefined, got = new Map(keys(id))): boolean {
  for (const [r, e] of Object.entries(locked ?? {})) {
    const k = r === id || r.startsWith(`${id}#`) ? unwrap(id, e) : null;
    if (k) got.set(kid(k), k);
  }
  return isSealed(data) ? got.has(data.$k) : !!got.size;
}
onKeyless((id, data, locked) => !opensWith(id, data, locked));
/** An app that isn't here, or is empty, and would come in locked with no key on this device to open it. */
export const comesShut = (id: string, data: unknown, locked: Record<string, unknown> | undefined) =>
  !(id in locks()) && ["", "{}"].includes(raw(id)) && (isSealed(data) || !!locked?.[id]) && !opensWith(id, data, locked);
/** The key an open app's data was sealed with, looked up again when a sync brought one in since it was opened. */
function keyFor(id: string, n: string): Uint8Array | undefined {
  const mine = open.get(id);
  if (mine && !mine.has(n)) for (const [m, k] of keys(id)) mine.set(m, k);
  return mine?.get(n);
}
/** The key new writes use: the lock record's (the same on every device once synced), else this device's own. */
const current = (id: string): Uint8Array | null => unwrap(id, locks()[id]) ?? held(id) ?? keyFor(id, stored(id)?.$k ?? "") ?? null;
/** Stored data sealed under a key this device can't get at. Never written over, never opened as empty. */
const other = (id: string, ks: Map<string, Uint8Array>) => !!stored(id) && !ks.has(stored(id)!.$k);
/** Locked: a lock record here, or its data is sealed (a snapshot from an older Utopia may have dropped the record). */
export const isLocked = (id: string) => id in locks() || raw(id).startsWith('{"$sealed":');
/** Its lock was on here once: its keys are still in the ring. */
export const hadLock = (id: string) => Object.keys(locks()).some((r) => r.startsWith(`${id}#`));
/** Locked and not open now: the app's screen shows the lock, and its data reads as LOCKED. */
export const sealedShut = (id: string) => !open.has(id) && isLocked(id);
/** Shut by that lock, or closed by whoever manages this device or locked it: for everything but the app's own screen, which says which of the two it is. */
export const isShut = (id: string) => sealedShut(id) || !mayOpen(id);
setShutCheck(sealedShut, isLocked);

/** What library.data gives: the data, opened while the app is unlocked; LOCKED while it's shut. */
export function view(id: string, v: unknown): unknown {
  if (!isSealed(v) && !(id in locks())) return v;
  if (!open.has(id)) return { ...LOCKED };
  if (!isSealed(v)) return v;
  try {
    const at = v.$sealed + (v.$edits === undefined ? "" : JSON.stringify(v.$edits));
    if (plain.get(id)?.box !== at) plain.set(id, { box: at, json: JSON.stringify(openSealed(id, v)) });
    return JSON.parse(plain.get(id)!.json);
  } catch {
    return { ...LOCKED }; // sealed under a key this device doesn't hold (yet: the device that made it hasn't synced it)
  }
}
const openKey = (id: string, name = id) => { const k = open.has(id) ? current(id) : null; if (!k) throw new Error(`${name} is locked`); return k; };
/** What library.save stores: a locked app's data sealed; refused while it's shut. */
export function toStore(id: string, v: unknown, name = id): unknown {
  if (!isLocked(id)) return v;
  openKey(id, name);
  const was = stored(id);
  if (was && !keyFor(id, was.$k)) throw new UserError("{name} was locked on another device with another key", { name });
  const from = was ? { ...openWhole(id, keyFor(id, was.$k)!, was), data: openSealed(id, was) } : bare(tryParse(raw(id) || null, undefined));
  const s: Sealed = was && !was.$edits && was.$k === kid(current(id)!) && screenOnly(id, from.data, v) ? { ...sealVersion(id, { ...from, data: v }), $same: versionOf(was) } : sealVersion(id, noted(id, from, v, { at: Date.now(), writer: writer(id), device: devId() }));
  plain.set(id, { box: s.$sealed, json: JSON.stringify(v) });
  return s;
}
/** What a round brought for an app whose stored data differs from the last round's only in what is on the screen here: that stays on it, and is no edit. */
export function landed(id: string, came: unknown): unknown {
  const mine = stored(id);
  if (!mine?.$same || !came || typeof came !== "object") return came;
  if (versionOf(came) === mine.$same) return mine;
  if (!open.has(id) || !keyFor(id, mine.$k)) return came; // shut: nothing of it can be put together, and what was half typed goes
  const on = <T>(theirs: T) => onMyScreen(theirs, openSealed(id, mine), FORM);
  if (!isSealed(came)) return on(came);
  const v = came.$edits === undefined ? openVersion(id, came) : undefined;
  return v ? { ...sealVersion(id, { ...v, data: on(v.data) }), $same: versionOf(came) } : came;
}
/** A version of an open app's data, sealed with the key in use. */
export const sealVersion = (id: string, v: Version): Sealed => sealWith(id, current(id)!, { $times: 1, ...v } satisfies Timed);
/** `v` sealed, with the times `was` had it with and now for what differs. */
export const sealNow = (id: string, was: Version, v: unknown): Sealed => sealVersion(id, noted(id, was, v, { at: Date.now(), writer: writer(id), device: devId() }));
/** A sealed version of an app that is open, or not locked any more, with its times; undefined while its key isn't here. */
export const openVersion = (id: string, v: Sealed): Version | undefined => { const k = keyFor(id, v.$k) ?? (isLocked(id) ? undefined : keys(id).get(v.$k)); try { return k && openWhole(id, k, v); } catch { return undefined; } };
/** Sealed data (History, a restore) opened with the key in use; throws while the app is shut. */
export const unseal = (id: string, v: unknown, name = id) => {
  if (!isSealed(v)) return v;
  if (open.has(id)) return openSealed(id, v);
  const k = isLocked(id) ? undefined : keys(id).get(v.$k); // the lock is off: a copy kept while it was on opens with its ringed key
  if (!k) throw new Error(`${name} is locked`);
  return openWith(id, k, v);
};

/** The key a record is to name. One that names none, beside sealed data, gets the key that sealed it or none: another one of this device's nobody else has. */
const named = (id: string, l: Lock) => { const d = l.w ? null : stored(id); return d ? keys(id).get(d.$k) : current(id); };
/** The locks a snapshot carries, installed apps only, each with its ring. A wrap made under an older sync code is made again when the key is here. */
export function snapLocks(ids: string[]): Record<string, Lock> | undefined {
  const all = { ...locks() };
  if (!Object.keys(all).length) return undefined;
  let redone = false;
  const anew: [string, Uint8Array][] = [];
  for (const id of Object.keys(all).filter((r) => !ringed(r))) {
    const s = syncKey(), k = s && all[id].s !== kid(s, 2) ? named(id, all[id]) : null;
    if (s && k) {
      const n = s === lockKeys(code()).now ? nextKey(id, k, s) : k; // a removed device knows the old one: from the next save on the new one seals
      if (ring(all, id, new Map([[kid(k), k], [kid(n), n]]))) redone = true;
      all[id] = wrap(id, n);
      redone = true;
      if (n !== k) anew.push([id, n]);
    }
    if (s && ring(all, id, new Map([...keys(id), ...(open.get(id) ?? [])]))) redone = true;
  }
  if (redone) put(all);
  for (const [id, n] of anew) { hold(id, n); open.get(id)?.set(kid(n), n); }
  // ring entries travel while the app is locked; this device keeps them after that too
  const out = Object.fromEntries(Object.entries(all).filter(([r, l]) => { const [id] = r.split("#"); return ids.includes(id) && (r === id || (id in all && !!l.w)); }));
  return Object.keys(out).length ? out : undefined;
}

/**
 * A merged snapshot's locks, taken in. Whether an app is locked follows its data: sealed, or no data yet and a lock listed.
 * A lock turned off elsewhere (its data came back in the clear) goes here too. Ring entries are only added. The merged record
 * names the key for new writes and replaces this device's own, which stays in the ring; only a record that can't be opened here
 * (another sync code) leaves a working one in place. Phones keep the key they unwrap, so a background sync can merge.
 */
export function takeLocks(got: Record<string, unknown> | undefined, data: (id: string) => unknown, ids: string[]) {
  const mine = { ...locks() }, next: Record<string, Lock> = {};
  for (const id of Object.keys(mine)) if (!ringed(id)) ring(mine, id, keys(id)); // before anything of ours is replaced
  put(mine);
  const sane = (l: Lock) => ({ ...(typeof l.s === "string" && { s: l.s }), ...(typeof l.w === "string" && { w: l.w }) });
  for (const [r, l] of Object.entries({ ...(got as Record<string, Lock> | undefined), ...mine })) if (ringed(r) && l && typeof l === "object") {
    const theirs = got?.[r] as Lock | undefined;
    next[r] = sane(theirs && unwrap(r.split("#")[0], theirs) ? theirs : l);
  }
  for (const id of ids) {
    const d = data(id), l = (got?.[id] ?? undefined) as Lock | undefined;
    if (!isSealed(d) && !l) continue; // plain and no record: the person turned the lock off
    const theirs = l && typeof l === "object" ? sane(l) : undefined;
    next[id] = theirs && (unwrap(id, theirs) || !mine[id] || !(held(id) || open.has(id))) ? theirs : (mine[id] ?? {});
    const k = web() ? null : unwrap(id, next[id]), has = held(id);
    if (k && (!has || kid(has) !== kid(k))) hold(id, k);
  }
  for (const id of Object.keys(mine)) if (!ringed(id) && !next[id]) { forgetLock(id); queueMicrotask(() => door.join(id)); } // once the round is stored: what waited for the unlock is put into the app
  put(next);
  tell();
}
/** Keeps a locked app's key with its recoverable copy (trash): the record re-wrapped by the sync key, and on phones the Keychain key copied under `tag`. Never in the clear. Undefined when it isn't locked. */
export function parkLock(id: string, tag: string): Lock | undefined {
  const l = locks()[id];
  if (!l) return undefined;
  const k = open.has(id) ? current(id) : held(id);
  if (k && !web()) setSecret(`lock.${tag}`, bytesToHex(k));
  return k && syncKey() ? wrap(id, k) : l;
}
/** Puts a parked lock back for the app: its record, and the Keychain key. */
export function unparkLock(id: string, tag: string, l: Lock) {
  put({ ...locks(), [id]: l });
  const h = held(tag);
  if (h) hold(id, h);
  dropParked(tag);
  tell();
}
/** Its recoverable copy is gone for good: so is the parked key. */
export const dropParked = (tag: string) => void (!web() && setSecret(`lock.${tag}`, ""));
/** The app was removed, or its lock turned off: its record and current key go (the ring stays, for what is still sealed). */
export function forgetLock(id: string) {
  const key = !!held(id);
  if (!key && !(id in locks()) && !open.has(id)) return;
  const all = { ...locks() };
  ring(all, id, keys(id));
  delete all[id];
  put(all);
  if (key) hold(id, null);
  relock(id);
}

/** This device can check it's you: a phone with a passcode (Face ID and fingerprint fall back to it), the Mac app's bridge, a browser with passkeys turned on. */
export async function canCheck() {
  if (!web()) return ((await LocalAuth.getEnrolledLevelAsync().catch(() => 0)) ?? 0) > 0;
  if ((await desktop())?.has("unlock")) return true;
  return passkeyOn() && (await webPasskeySupported());
}
/** Locking needs a check here; on the web a passkey (a switch in Settings) or the Mac app. Quick, for menus: the real test is in newLock. */
export const canLockHere = () => !web() || passkeyOn() || !!(globalThis as { utopiaMac?: unknown }).utopiaMac;
/** Asks this device, every time. For one that can (`canCheck`). */
export async function check(reason: string) {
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
  const all: Record<string, Lock> = { ...locks(), [id]: wrap(id, k) };
  ring(all, id, new Map([[kid(k), k]]));
  put(all);
  open.set(id, new Map([[kid(k), new Uint8Array(k)]]));
  watch();
  tell();
  return k;
}

type Door = { put: (id: string, v: Sealed, asks: Conflict[]) => void; join: (id: string) => void };
let door: Door = { put: () => { throw new Error("applock used before packages/device/device.ts loaded"); }, join: () => undefined };
/** device.ts hands over its data door (ADR 0119): this file sits below it and writes no app's data itself. `join`: puts versions that waited for the unlock together. */
export const setDoor = (f: Door) => void (door = f);
/** Plain edits that rode along with an open app's sealed data (`$edits`) are sealed in with it; true when there were some. A field changed under the lock too is asked. */
export function foldIn(id: string): boolean {
  const v = stored(id), was = v?.$edits !== undefined && open.has(id) && current(id) ? openVersion(id, v) : undefined;
  if (!v || !was) return false;
  const last = Math.max(1, ...Object.values(was.seen).map(([s]) => timeOf(s))), rode = noted(id, bare(was.data), openSealed(id, v), { at: last + 1, writer: "unsealed", device: "" }); // no clock: every device that folds them in gets the same
  const { version, asks } = merged(id, was, rode, Date.now());
  door.put(id, sealVersion(id, version), asks);
  return true;
}
/** The device's check, then the app opens until relock. False when the check didn't pass; throws when this device has no key for it. */
export async function unlock(id: string, name = id): Promise<boolean> {
  if (open.has(id)) return true;
  if (!held(id) && !locks()[id]?.w && !keys(id).size) throw new UserError("{name}'s key isn't on this device: sync with a device that has it", { name });
  if (!(await check(`Unlock ${name}`))) return false;
  const mine = keys(id);
  if (!mine.size) throw new UserError("{name}'s key isn't on this device: sync with a device that has it", { name });
  if (other(id, mine)) throw new UserError("{name} was locked on another device with another key: open it there", { name });
  open.set(id, mine);
  watch();
  try { foldIn(id); sealCopies(id); door.join(id); } catch (e) { log("", "sync", `${id} is open, and not all put in order: ${String(e)}`); } // no room: the next unlock tries again
  tell();
  return true;
}

/** The copy a watch exchange merges against, kept sealed while its app is locked. */
export const copyKv = {
  get: (k: string) => {
    const v = ls()?.getItem(k) ?? null, app = /^utopia:watchBase:(.+)/.exec(k)?.[1];
    if (!app || !v?.startsWith('{"$sealed":')) return v;
    try { return JSON.stringify(unseal(app, JSON.parse(v))); } catch { return null; }
  },
  set: (k: string, v: string) => {
    const app = /^utopia:watchBase:(.+)/.exec(k)?.[1];
    ls()?.setItem(k, app && v ? JSON.stringify(isLocked(app) ? sealWith(app, openKey(app), JSON.parse(v)) : JSON.parse(v)) : v);
  },
};
/** The keys of one pass over the conflict rows, each looked up once. A phone has them while the app is shut, as for any background merge; the web where the sync code opens the wrap. `came`: the library as a round has it, whose locks may not be on here yet; once one is, what opens here is what this device can seal again. */
export function clashKeys(came: Partial<Pick<Snapshot, "locks" | "data">> = {}): Keys {
  const now = new Map<string, Uint8Array | null | undefined>(), all = new Map<string, Map<string, Uint8Array>>(), { locks: l = {}, data = {} } = came;
  const mine = (id: string) => { let got = all.get(id); if (!got) { all.set(id, got = new Map([...keys(id), ...(open.get(id) ?? [])])); opensWith(id, undefined, isLocked(id) ? {} : l, got); } return got; };
  const sealer = (id: string) => {
    const v = data[id] as unknown;
    if (isLocked(id) || id in l || isSealed(v)) return unwrap(id, l[id]) ?? current(id) ?? (isSealed(v) ? mine(id).get(v.$k) : undefined) ?? null;
    return raw(id) || v ? undefined : [...mine(id)].sort(([x], [y]) => (x < y ? -1 : 1)).pop()?.[1] ?? (hadLock(id) || Object.keys(l).some((r) => r.startsWith(`${id}#`)) ? null : undefined); // removed: what waits for its lock stays sealed, under a key of its ring, the same one on every device
  };
  return {
    seal: (id, text) => {
      if (!now.has(id)) now.set(id, sealer(id));
      const k = now.get(id);
      return k ? sealWith(id, k, text) : k;
    },
    open: (id, v) => {
      const k = mine(id).get((v as Sealed).$k);
      try { return k && String(openWith(id, k, v as Sealed)); } catch { return undefined; } // damaged: set aside like one without a key, never dropped
    },
  };
}
/** Seals what the sync store's file still holds in the clear of a locked app's conflicts. */
export function sealClashes() {
  for (const k of ["utopia:crdt", ...Object.keys(locks()).map((r) => `utopia:clash:${r.split("#")[0]}`)]) {
    const t = ls()?.getItem(k), c = t ? tryParse<unknown>(t, null) : null, next = c && sealRows(c, clashKeys());
    if (next !== c) ls().setItem(k, JSON.stringify(next));
  }
}
const ownRow = (id: string, r: string) => { const p = tryParse<unknown[]>(r, []); return p[0] === "data" && p[1] === id; };
/** What each cell of a sealed app was before an edit (device.ts) goes. */
function unsentOut(id: string) {
  const sent = tryParse<any>(ls().getItem("utopia:unsent"), null), cells = Array.isArray(sent?.cells) ? sent.cells.filter((c: any) => !ownRow(id, c?.[0]) && !(c?.[0] === '["data"]' && c[1] === id)) : null;
  if (cells && cells.length !== sent.cells.length) ls().setItem("utopia:unsent", JSON.stringify({ ...sent, cells }));
}
/** Seals an open locked app's data and History that are still plain: the app was killed while its lock was being turned on. A full storage doesn't keep the person out, the next unlock tries again. */
function finishLock(id: string, k: Uint8Array) {
  const json = (key: string) => tryParse<any>(ls().getItem(key), null), v = isLocked(id) && json(`utopia:data:${id}`), hist = isLocked(id) && json(`utopia:history:${id}`);
  const plain = (d: unknown) => !!d && !isSealed(d);
  /** As last synced, with its times where the store has just that. */
  const last = () => { const d = json("utopia:syncBase")?.data?.[id], c = plain(d) && openRows(json("utopia:crdt"), clashKeys()).content, has = c && known(load(c), id); return has && canon(has.data) === canon(d) ? has : bare(plain(d) ? d : v); };
  try {
    if (plain(v)) { door.put(id, sealNow(id, last(), v), []); unsentOut(id); } // what changed here since the last sync has a time: without one it would lose to what it replaced
    if (Array.isArray(hist) && hist.some((h) => plain(h.data))) ls().setItem(`utopia:history:${id}`, JSON.stringify(hist.map((h) => (plain(h.data) ? { ...h, data: sealWith(id, k, h.data) } : h))));
  } catch (e) { log("", "sync", `${id} isn't sealed yet: ${String(e)}`); }
}
/** A lock another device turned on has just come in: what is still plain here of the app, its History, is sealed at once where the key can be read, with no check. Else at the first unlock. */
export const sealArrived = (id: string) => { const k = current(id); if (k) finishLock(id, k); };
/** A lock turned on here was cut off and its key is gone: nothing is sealed with it yet, so a new one takes its place, or the next round would send the app readable. Not once the lock was in a round (another device may have sealed with that key), nor while the sync code can't be read either: then the Keychain is only shut. */
function newKey(id: string): Uint8Array | null {
  if (!syncKey() || tryParse<{ locks?: object } | null>(ls().getItem("utopia:syncBase"), null)?.locks?.[id as never]) return null;
  const k = randomBytes(32), all = { ...locks(), [id]: wrap(id, k) };
  hold(id, k);
  ring(all, id, new Map([[kid(k), k]]));
  put(all);
  return k;
}
/** True while this device's lock on an app is cut off: its record is there, its data still plain. Never a switch-off, which takes the record away. Finished on the way where the key can be read and there is room, with no check, as for a merge in the background. */
export function unfinished(id: string): boolean {
  const cut = () => id in locks() && !!raw(id) && !stored(id), k = cut() ? current(id) ?? newKey(id) : null;
  if (k) finishLock(id, k);
  return cut();
}
/** Seals the other copies of an open locked app's data kept here (watch and share merge bases), and takes it out of the store's copy from before a key change. */
export function sealCopies(id: string) {
  const k = open.has(id) ? current(id) : null, s = ls();
  if (!k || !s) return;
  sealClashes();
  const json = (key: string) => tryParse<any>(s.getItem(key), null);
  finishLock(id, k);
  const watch = json(`utopia:watchBase:${id}`), share = json(`utopia:shareBase:${id}`), old = json("utopia:crdt:beforeKeys");
  if (watch && !isSealed(watch)) s.setItem(`utopia:watchBase:${id}`, JSON.stringify(sealWith(id, k, watch)));
  if (share?.data?.[id] && !isSealed(share.data[id])) s.setItem(`utopia:shareBase:${id}`, JSON.stringify({ ...share, data: { ...share.data, [id]: sealWith(id, k, share.data[id]) } }));
  s.removeItem(`utopia:shareOut:${id}`); // readable; a locked app isn't shared, so nothing is on its way
  unsentOut(id);
  const own = (r: string) => ownRow(id, r);
  const tables = old?.[0]?.[0], rows = tables?.j?.[0];
  if (!rows) return;
  for (const r of Object.keys(rows)) if (own(r)) delete rows[r];
  const kept = (openRows(json("utopia:crdt"), clashKeys()).content as any)?.[0]?.[0]?.k?.[0] ?? {}, clashes = tables.k?.[0] ?? {}; // its conflicts carry both versions in the clear: they go only where the store in use has the same one
  for (const r of Object.keys(clashes)) if (clashes[r]?.[0]?.a?.[0] === id && kept[r]) delete clashes[r];
  for (const [cells] of Object.values<any>(tables.h?.[0] ?? {})) for (const c of Object.keys(cells)) if (own(c.split("\0")[0])) delete cells[c]; // cells held back for a clock: the sender keeps them
  delete rows['["data"]']?.[0]?.[id];
  s.setItem("utopia:crdt:beforeKeys", JSON.stringify(old));
}
/** Locks every open app now: their keys leave memory. With an id, only that app. */
export function relock(id?: string) {
  for (const [a, ks] of open) {
    if (id && a !== id) continue;
    ks.forEach((k) => k.fill(0));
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
      if (away && since(away, Date.now()) >= relockMin() * 6e4) relock();
      away = 0;
    }
  });
}
