import { gcm } from "@noble/ciphers/aes.js";
import { parseJson } from "@utopia/util/json";
import { bytesToHex, hexToBytes, randomBytes } from "@noble/curves/utils.js";
import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { shaHex } from "@utopia/util/hash";
import * as crdt from "@utopia/runtime/session/crdt";
import type { DeviceDescriptor as Desc } from "@utopia/runtime/descriptor";
import { canon } from "@utopia/util/json";
import { openDelta } from "@utopia/runtime/session/deltas";
import { codeMaster, open, openFor, seal, setRoot, type Io, type Space } from "@utopia/runtime/session/sync";

/**
 * Per-device keys (docs/maintainer/sync-format.md, "Device keys"). Without them every device holds the sync code, and the code is the key: one lost
 * device means a new code on all the others. With them the relay copy is sealed under a random content key K that no code derives, and each
 * device holds K wrapped to its own X25519 key in a ring kept on the relay. The ring and the join requests live in spaces derived from the
 * code (so a new device can find them) but only a holder of K can MAC a ring, so the code alone can neither read the data nor forge a ring.
 *   enrol   a new device posts its public key (with a short check code both screens show); an enrolled device approves it: K wrapped to it.
 *   revoke  a new epoch with a fresh K', wrapped for every device but the one removed; the others follow on their next round.
 *   recover a printable recovery key is one more ring member whose private key is on paper; a sealed note under its address names the code and K.
 * Revoking protects what is written after it: a removed device keeps whatever it already read, and the old relay copy stays readable with the old K.
 * Everything is optional and per code: without device state this module does nothing and sync is exactly as before.
 */
/** `desc`: the device's own descriptor (ADR 0042; `publish`), kept with its entry so the ring stays the one place that lists devices. */
type Entry = { name: string; pub: string; wrap: string; added: number; seen: number; rec?: true; desc?: Desc; tok?: string }; // `tok`: the key this device signs passes with (tokens.ts); an older release ignores it
/** `trail`: who each recent epoch removed, with a MAC of that under each key before it, so a device that was removed (even several epochs ago) can tell a genuine removal from a ring forged with only the code. `hist`: the earlier keys sealed under this K, so a member that missed an epoch can still tell. */
type Ring = { epoch: number; devices: Record<string, Entry>; mac: string; trail?: { epoch: number; gone: string[]; from: string[] }[]; hist?: string };
export type Request = { name: string; pub: string; at: number };
/** This device's part, kept as a secret and tied to the code it was made for. `key` is K (absent while waiting to be approved). */
export type State = { code: string; id: string; secret: string; name: string; key?: string; epoch?: number; ring?: Ring; old?: string[]; revoked?: true };
export type Keep = { get(): State | null; set(s: State | null): void };
/** Where a space's blob lives on the relay in use (device.ts: a relay URL or Nostr). */
export type Rooms = (s: Space) => Io;
export type Status = "off" | "on" | "waiting" | "revoked";

const enc = new TextEncoder(), dec = new TextDecoder(), cat = (...a: Uint8Array[]) => Uint8Array.from(a.flatMap((x) => [...x]));
const hex = bytesToHex, unhex = hexToBytes;
const SEEN = 6 * 36e5, ASK = 7 * 864e5;

const idOf = (pub: string) => shaHex(unhex(pub), 16);
/** The short code a joining device and the approving one both show, so you can tell it is the device in your hand. */
export const check = (pub: string) => { const n = new DataView(sha256(unhex(pub)).buffer).getUint32(0) % 1e6; return `${String(n).padStart(6, "0").replace(/(...)(...)/, "$1-$2")}`; };

/** A space open to every holder of the code, with its own label. */
const room = (code: string, label: string): Space => ({ id: hex(hkdf(sha256, codeMaster(code), undefined, enc.encode(`utopia/devices/v1/${label}/id`), 16)), key: hkdf(sha256, codeMaster(code), undefined, enc.encode(`utopia/devices/v1/${label}/key`), 32) });
/** A recovery key's own address: a sealed note nobody without the key can read, found by its public key alone. */
const recSpace = (pub: string): Space => ({ id: shaHex(enc.encode(`utopia/devices/v1/recovery${pub}`), 32), key: sha256(unhex(pub)) });

/** `data` sealed to a public key: an ephemeral x25519 key, HKDF, AES-GCM; `ctx` is authenticated, so a wrap only opens where it was made for. */
function wrap(pub: string, data: Uint8Array, ctx: string) {
  const esk = randomBytes(32), epk = x25519.getPublicKey(esk), nonce = randomBytes(12);
  const k = hkdf(sha256, x25519.getSharedSecret(esk, unhex(pub)), cat(epk, unhex(pub)), enc.encode("utopia/devices/v1/wrap"), 32);
  return hex(epk) + hex(nonce) + hex(gcm(k, nonce, enc.encode(ctx)).encrypt(data));
}
function unwrap(secret: string, w: string, ctx: string) {
  const b = unhex(w), epk = b.slice(0, 32), k = hkdf(sha256, x25519.getSharedSecret(unhex(secret), epk), cat(epk, x25519.getPublicKey(unhex(secret))), enc.encode("utopia/devices/v1/wrap"), 32);
  return gcm(k, b.slice(32, 44), enc.encode(ctx)).decrypt(b.slice(44));
}
const macOf = (key: Uint8Array, v: unknown) => hex(hmac(sha256, hkdf(sha256, key, undefined, enc.encode("utopia/devices/v1/ring-mac"), 32), enc.encode(canon(v))));
const body = (r: Ring) => ({ epoch: r.epoch, devices: r.devices, trail: r.trail, hist: r.hist });
/** A ring from scratch (epoch 1) or a new epoch: `prev` are the keys before it (newest first) and `gone` who it removes; with them the ring proves it was made by someone who held them. */
function build(key: Uint8Array, epoch: number, devices: Record<string, Entry>, prev?: Uint8Array[], gone?: string[], before: Ring["trail"] = []): Ring {
  const nonce = randomBytes(12), r: Ring = { epoch, devices, mac: "", ...(prev?.length && { trail: [{ epoch, gone: gone!, from: prev.map((k) => macOf(k, { epoch, gone })) }, ...before].slice(0, 8), hist: hex(nonce) + hex(gcm(key, nonce).encrypt(enc.encode(JSON.stringify(prev.slice(0, 8).map(hex))))) }) };
  return { ...r, mac: macOf(key, body(r)) };
}
/** The same epoch with other members: what proves where it came from stays. */
const remac = (key: Uint8Array, r: Ring, devices: Record<string, Entry>): Ring => { const n = { ...r, devices }; return { ...n, mac: macOf(key, body(n)) }; };
/** A ring only a holder of its K could have written (the code alone, which opens the relay blob, cannot make this MAC). */
const genuine = (key: Uint8Array, r: Ring) => { try { return r.mac === macOf(key, body(r)); } catch { return false; } };
/** Whether this ring, opened with `K2`, names `mine` among the keys it grew out of. */
const grew = (K2: Uint8Array, r: Ring, mine: string) => { try { const b = unhex(r.hist!); return (JSON.parse(dec.decode(gcm(K2, b.slice(0, 12)).decrypt(b.slice(12)))) as string[]).includes(mine); } catch { return false; } };
const shaped = (r: unknown): r is Ring => !!r && typeof r === "object" && typeof (r as Ring).epoch === "number" && typeof (r as Ring).devices === "object" && !!(r as Ring).devices;
const entry = (pub: string, name: string, key: Uint8Array, epoch: number, now: number, rec?: true): Entry => ({ name, pub, wrap: wrap(pub, key, `${epoch}:${idOf(pub)}`), added: now, seen: rec ? 0 : now, ...(rec && { rec }) });
const keyOf = (st: State) => unhex(st.key!);

type Cur<T> = { rev: number; v?: T };
async function read<T>(io: Io, s: Space): Promise<Cur<T>> {
  const g = await io.get();
  try { return { rev: g.rev, v: g.blob ? (open(s.key, g.blob, s.id, g.rev) as T) : undefined }; } catch { return { rev: g.rev }; } // junk: treated as nothing
}
/** Read-modify-write on a space's blob, retried when another device wrote first. `f` gets what is there (or undefined) and returns what to write (or undefined: leave it). */
async function edit<T>(io: Io, s: Space, f: (cur: T | undefined) => T | undefined): Promise<T | undefined> {
  for (let i = 0; i < 5; i++) {
    const { rev, v } = await read<T>(io, s), next = f(v);
    if (next === undefined || (await io.put(rev, seal(s.key, next, s.id, rev + 1)))) return next;
  }
  throw new Error("The device list kept changing: try again");
}
/** Changes the ring on the relay, starting from what is there if it is this device's epoch and genuine, else from this device's own copy (which repairs a ring someone overwrote). */
async function editRing(st: State, io: Rooms, f: (ring: Ring) => Ring) {
  const s = room(st.code, "ring"), K = keyOf(st);
  const ring = await edit<Ring>(io(s), s, (cur) => {
    if (shaped(cur) && cur.epoch > st.epoch!) throw new Error("The device list moved on: try again");
    return f(shaped(cur) && cur.epoch === st.epoch && genuine(K, cur) ? cur : st.ring!);
  });
  return { ...st, ring: ring! };
}

const fresh = (code: string, name: string): State => { const secret = randomBytes(32); return { code, id: idOf(hex(x25519.getPublicKey(secret))), secret: hex(secret), name }; };
const pubOf = (st: State) => hex(x25519.getPublicKey(unhex(st.secret)));

/** The check code of this device's own key: what the approving device shows too. */
export const ownCheck = (st: State) => check(pubOf(st));
export const status = (st: State | null): Status => (!st ? "off" : st.revoked ? "revoked" : st.key ? "on" : "waiting");
/** Puts K to work: from now on this code's relay space is derived from it (sync.ts space2). */
const apply = (st: State) => (setRoot(st.code, st.key && !st.revoked ? keyOf(st) : undefined), st);

/** Turns device keys on for this code: a new random K, a ring with this device in it. Nothing else changes until the next sync writes the library into the new space. */
export async function enable(keep: Keep, code: string, io: Rooms, name: string, now = Date.now()): Promise<State> {
  const s = room(code, "ring"), cur = await read<Ring>(io(s), s);
  if (shaped(cur.v)) throw new Error("Device keys are already on for this code: approve this device from one that has them");
  const st = fresh(code, name), K = randomBytes(32), me = entry(pubOf(st), name, K, 1, now), ring = build(K, 1, { [st.id]: me });
  if (!(await io(s).put(cur.rev, seal(s.key, ring, s.id, cur.rev + 1)))) throw new Error("Another device changed the device list: try again");
  keep.set(apply({ ...st, key: hex(K), epoch: 1, ring }));
  return keep.get()!;
}

/**
 * Once per sync: follow the ring. A device that never enrolled posts a join request when the code's group has device keys, then waits; an enrolled one
 * adopts a newer epoch (or learns it was removed), repairs a ring that was overwritten and now and then notes it was seen.
 */
export async function round(keep: Keep, code: string, io: Rooms, name: string, now = Date.now()): Promise<Status> {
  let st = keep.get();
  if (st && st.code !== code) { apply({ ...st, key: undefined }); keep.set((st = null)); }
  const s = room(code, "ring"), cur = await read<Ring>(io(s), s), ring = shaped(cur.v) ? cur.v : undefined;
  if (!st) {
    if (!ring) return "off";
    keep.set((st = fresh(code, name)));
  }
  if (st.revoked) return "revoked";
  const mine = ring?.devices[st.id];
  if (!st.key) {
    try {
      if (ring && mine) {
        const K = unwrap(st.secret, mine.wrap, `${ring.epoch}:${st.id}`);
        if (genuine(K, ring)) { keep.set(apply({ ...st, key: hex(K), epoch: ring.epoch, ring })); return "on"; }
      }
    } catch { /* not for us (yet) */ }
    const inbox = room(code, "inbox");
    await edit<Record<string, Request>>(io(inbox), inbox, (all) => {
      const live = Object.fromEntries(Object.entries(all ?? {}).filter(([, r]) => now - r.at < ASK));
      return live[st!.id] ? (Object.keys(live).length === Object.keys(all ?? {}).length ? undefined : live) : { ...live, [st!.id]: { name: st!.name, pub: pubOf(st!), at: now } };
    });
    return "waiting";
  }
  let K = keyOf(st);
  const { id, epoch } = st as { id: string; epoch: number };
  if (ring && ring.epoch > st.epoch!) {
    try {
      if (!mine) { // removed: but only if whoever wrote this ring held our K (anyone with just the code could write a ring without us)
        if (ring.trail?.some((t) => t.epoch > epoch && t.gone.includes(id) && t.from.includes(macOf(K, { epoch: t.epoch, gone: t.gone })))) return keep.set(apply({ ...st, key: undefined, revoked: true })), "revoked";
      } else {
        const K2 = unwrap(st.secret, mine.wrap, `${ring.epoch}:${st.id}`);
        if (genuine(K2, ring) && grew(K2, ring, st.key)) { keep.set(apply((st = { ...st, key: hex(K2), epoch: ring.epoch, ring, old: [st.key, ...(st.old ?? [])].slice(0, 8) }))); K = K2; }
      }
    } catch { /* a ring that isn't ours: ignored */ }
  } else if (ring && ring.epoch === st.epoch && genuine(K, ring)) st = { ...st, ring };
  else if (!ring || ring.epoch <= st.epoch!) st = await editRing(st, io, (r) => r); // the relay's ring is missing, stale or overwritten: put ours back
  if ((!ring || ring.epoch <= st.epoch!) && st.ring!.devices[st.id] && now - st.ring!.devices[st.id].seen > SEEN) st = await editRing(st, io, (r) => remac(K, r, { ...r.devices, [st!.id]: { ...(r.devices[st!.id] ?? st!.ring!.devices[st!.id]), seen: now } }));
  keep.set(apply(st));
  return "on";
}

/** Devices asking to join, with the check code to compare. */
export async function requests(st: State, io: Rooms, now = Date.now()) {
  const s = room(st.code, "inbox"), all = (await read<Record<string, Request>>(io(s), s)).v ?? {};
  return Object.entries(all).filter(([id, r]) => now - r.at < ASK && !st.ring?.devices[id]).map(([id, r]) => ({ id, name: String(r.name).slice(0, 40), check: check(r.pub), pub: r.pub }));
}
/** Lets a waiting device in: K wrapped to its key. The check code is what you compared; a request whose key doesn't match it is refused. */
export async function approve(keep: Keep, io: Rooms, id: string, now = Date.now()): Promise<State> {
  const st = keep.get()!, K = keyOf(st), s = room(st.code, "inbox"), r = (await read<Record<string, Request>>(io(s), s)).v?.[id];
  if (!r || idOf(r.pub) !== id) throw new Error("That device is no longer asking");
  const next = await editRing(st, io, (ring) => remac(K, ring, { ...ring.devices, [id]: entry(r.pub, String(r.name).slice(0, 40), K, ring.epoch, now) }));
  await edit<Record<string, Request>>(io(s), s, (all) => (all?.[id] ? Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)) : undefined));
  keep.set(next);
  return next;
}

/** Every content key this device knows for `code`, current first: its own, the ones it saw before, and the ring's history (a device that joined late). */
export function contentKeys(st: State | null, code: string): Uint8Array[] {
  if (!st || st.code !== code || !st.key) return [];
  let hist: string[] = [];
  try { const b = unhex(st.ring!.hist!); hist = parseJson<string[]>(dec.decode(gcm(keyOf(st), b.slice(0, 12)).decrypt(b.slice(12)))); } catch { /* no history: nothing before this key */ }
  return [...new Set([st.key, ...(st.old ?? []), ...hist])].map(unhex);
}

/** Retires a device (or this one's recovery key): a new epoch with a fresh K', wrapped for everyone else. The removed device cannot read what is written from now on. */
export async function revoke(keep: Keep, io: Rooms, id: string, now = Date.now()): Promise<State> {
  const st = keep.get()!;
  if (id === st.id) throw new Error("This device can't remove itself: remove it from another one");
  const K2 = randomBytes(32), epoch = st.epoch! + 1;
  const K = keyOf(st), next = await editRing(st, io, (ring) => {
    const rest = Object.fromEntries(Object.entries(ring.devices).filter(([k]) => k !== id).map(([k, d]) => [k, { ...d, wrap: wrap(d.pub, K2, `${epoch}:${k}`) }]));
    return build(K2, epoch, rest, [K, ...(st.old ?? []).map(unhex)], [id], ring.trail);
  });
  const out = { ...next, key: hex(K2), epoch, old: [st.key!, ...(st.old ?? [])].slice(0, 8) };
  keep.set(apply(out));
  await note(out, io, now);
  return out;
}

/** Keeps the recovery note (code, K, epoch) sealed to the recovery key current; run after a revoke or a new recovery key. */
async function note(st: State, io: Rooms, _now = Date.now()) {
  const rec = st.ring && Object.values(st.ring.devices).find((d) => d.rec);
  if (!rec) return;
  const s = recSpace(rec.pub), blob = wrap(rec.pub, enc.encode(JSON.stringify({ code: st.code, key: st.key, epoch: st.epoch })), "recovery");
  for (let i = 0; i < 5; i++) if (await io(s).put((await io(s).get()).rev, blob)) return;
  throw new Error("Couldn't save the recovery note: try again");
}

const groups = (h: string) => h.match(/.{4}/g)!.join("-");
/** A new printable recovery key (128 bits as 8 groups of 4 hex), replacing any earlier one. Shown once: it is not kept on this device. */
export async function addRecovery(keep: Keep, io: Rooms, now = Date.now()): Promise<string> {
  const st = keep.get()!, K = keyOf(st), seed = randomBytes(16), pub = hex(x25519.getPublicKey(recSecret(seed)));
  const next = await editRing(st, io, (ring) => remac(K, ring, { ...Object.fromEntries(Object.entries(ring.devices).filter(([, d]) => !d.rec)), rec: entry(pub, "Recovery key", K, ring.epoch, now, true) }));
  keep.set(next);
  await note(next, io, now);
  return groups(hex(seed));
}
const recSecret = (seed: Uint8Array) => hkdf(sha256, seed, undefined, enc.encode("utopia/devices/v1/recovery-key"), 32);
const recoveryKeyOk = (text: string) => /^[0-9a-f]{32}$/.test(text.toLowerCase().replace(/[\s-]/g, ""));

/**
 * All devices lost: the recovery key finds its sealed note on the relay (code, K, epoch), and this device joins the ring on its own. The relay is blind:
 * it sees an address made from the key's public half. Returns the code to sync with; remove the lost devices afterwards so a new K replaces the one they know.
 */
export async function recover(keep: Keep, text: string, io: Rooms, name: string, now = Date.now()): Promise<string> {
  if (!recoveryKeyOk(text)) throw new Error("That isn't a recovery key: 32 letters and digits (a–f, 0–9) in groups of four");
  const secret = recSecret(unhex(text.toLowerCase().replace(/[\s-]/g, ""))), pub = hex(x25519.getPublicKey(secret)), s = recSpace(pub), got = await io(s).get();
  if (!got.blob) throw new Error("No recovery data found on this relay for that key");
  let n: { code: string; key: string; epoch: number };
  try { n = JSON.parse(dec.decode(unwrap(hex(secret), got.blob, "recovery"))); } catch { throw new Error("That recovery key doesn't open what's on this relay"); }
  const me = { ...fresh(n.code, name), key: n.key, epoch: n.epoch }, K = unhex(n.key), mine = pubOf(me), rs = room(n.code, "ring");
  const cur = (await read<Ring>(io(rs), rs)).v, base = shaped(cur) && cur.epoch === n.epoch && genuine(K, cur) ? cur : undefined;
  if (shaped(cur) && cur.epoch > n.epoch) throw new Error("The recovery note is out of date: ask a device that still works to remove the lost ones and make a new recovery key");
  const start = { ...me, ring: base ?? build(K, n.epoch, { rec: entry(pub, "Recovery key", K, n.epoch, now, true) }) };
  const st = await editRing(start, io, (ring) => remac(K, ring, { ...ring.devices, [me.id]: entry(mine, name, K, ring.epoch, now) }));
  keep.set(apply(st));
  return n.code;
}

/** What the Devices screen lists: this device first, then the rest by when they joined; the recovery key shown apart. */
export const devices = (st: State | null) => Object.entries(st?.ring?.devices ?? {}).filter(([, d]) => !d.rec).sort(([a, x], [b, y]) => (a === st!.id ? -1 : b === st!.id ? 1 : x.added - y.added)).map(([id, d]) => ({ id, name: d.name, seen: d.seen, me: id === st!.id }));
const facts = (d: Desc) => canon({ ...d, at: undefined });
/** Each device's published descriptor by its id in the ring, taken only from a ring whose MAC verifies (descriptors are as trusted as ring membership). */
export const descriptors = (st: State | null): Record<string, Desc> => (st?.ring && st.key && genuine(keyOf(st), st.ring) ? Object.fromEntries(Object.entries(st.ring.devices).flatMap(([id, e]) => (!e.rec && e.desc ? [[id, e.desc]] : []))) : {});
/** Puts this device's descriptor in its own ring entry (the ring MAC covers it), only when its facts differ from what is there. Returns whether it wrote. */
export async function publish(keep: Keep, io: Rooms, d: Desc, now = Date.now()): Promise<boolean> {
  const st = keep.get();
  if (!st?.key || st.revoked || !st.ring) return false;
  const desc: Desc = { ...d, id: pubOf(st), at: now }, mine = st.ring.devices[st.id]?.desc, K = keyOf(st);
  if (mine && facts(mine) === facts(desc) && st.ring.devices[st.id]?.tok === tokPub(st)) return false;
  keep.set(await editRing(st, io, (ring) => remac(K, ring, { ...ring.devices, [st.id]: { ...ring.devices[st.id], desc, tok: tokPub(st) } })));
  return true;
}
// Passes (ADR 0047): each device signs with a key made from its own secret and lists the public half in its ring entry, so every device of this person can tell a pass of theirs.
const tokSecret = (st: State) => shaHex(cat(enc.encode("utopia/token/v1"), unhex(st.secret)));
const tokPub = (st: State) => hex(ed25519.getPublicKey(unhex(tokSecret(st))));
/** The secret this device signs passes with. */
export const signer = (st: State | null): string | null => (st?.key && !st.revoked ? tokSecret(st) : null);
/** The keys that may start a chain of passes: this person's devices, from a ring whose MAC verifies. */
export const roots = (st: State | null): string[] => (st?.ring && st.key && !st.revoked && genuine(keyOf(st), st.ring) ? Object.values(st.ring.devices).flatMap((d) => (!d.rec && d.tok ? [d.tok] : [])) : []);
export const hasRecovery = (st: State | null) => !!st?.ring && Object.values(st.ring.devices).some((d) => d.rec);

/**
 * Overwrites an old code-derived relay copy so the code no longer opens a readable copy of the library, but only when the new space provably holds
 * everything the old copy did (merging the old into the new changes nothing). Anything else leaves the old copy alone: nothing is ever lost.
 * Returns whether it was overwritten.
 */
export async function retire(old: Io, from: Space, now: Io, to: Space): Promise<boolean> {
  try {
    const [theirs, mine] = [await content(old, from), await content(now, to)];
    if (!theirs) return true;
    if (!mine) return false;
    const alone = crdt.load(), both = crdt.load();
    const [w, v] = [crdt.wire(mine), crdt.wire(theirs)];
    crdt.take(alone, w); crdt.take(both, w); crdt.take(both, v);
    if (!crdt.equal(alone, both)) return false;
    const g = await old.get();
    return old.put(g.rev, "75743400" + hex(randomBytes(16))); // "ut4\0" + noise: an old build opens it as "update this device"
  } catch { return false; }
}
/** Everything a space holds (snapshot and deltas on a log relay, else its one blob) as a store; null when empty. */
async function content(io: Io, s: Space) {
  const st = crdt.load();
  if (io.pull) {
    const got = await io.pull(0);
    if (!got.rev) return null;
    if (got.snap) crdt.take(st, openFor(s, got.snap.blob, got.snap.rev));
    for (const d of got.deltas ?? []) crdt.take(st, { crdt: openDelta(s.key, d.blob, s.id, d.rev) });
    return st;
  }
  const g = await io.get();
  if (!g.blob) return null;
  crdt.take(st, openFor(s, g.blob, g.rev));
  return st;
}

const COMMON = /password|letmein|qwerty|utopia|sync|12345|abcde|iloveyou|welcome|admin|test|0000|1111/i;
/**
 * A rough strength estimate of a typed sync code, in bits (a guide, not a measure). Generated codes (6+ groups of 4 hex, 96 bits) are exact.
 * Typed: letters only count about 2.2 bits each (words are guessable), digits-only 3.3, a mix of kinds up to 5; repeats and runs (abc, 123)
 * count for almost nothing and common words cap it.
 */
export function codeBits(code: string): number {
  const c = code.trim();
  if (/^[0-9a-f]{4}(-[0-9a-f]{4}){5,}$/i.test(c)) return 4 * c.replace(/-/g, "").length;
  const plain = /^[a-z\s-]+$/i.test(c), digits = /^[\d\s-]+$/.test(c);
  const pool = (/[a-z]/.test(c) ? 26 : 0) + (/[A-Z]/.test(c) ? 26 : 0) + (/\d/.test(c) ? 10 : 0) + (/[^A-Za-z0-9]/.test(c) ? 33 : 0), per = plain ? 2.2 : digits ? 3.3 : Math.min(Math.log2(Math.max(pool, 2)), 5), seen = new Set<string>();
  let bits = 0;
  [...c].forEach((ch, i, a) => {
    const run = i > 1 && Math.abs(ch.codePointAt(0)! - a[i - 1].codePointAt(0)!) === 1 && Math.abs(a[i - 1].codePointAt(0)! - a[i - 2].codePointAt(0)!) === 1;
    bits += seen.has(ch.toLowerCase()) || run ? 0.5 : per;
    seen.add(ch.toLowerCase());
  });
  return Math.round(COMMON.test(c) ? Math.min(bits, 24) : bits);
}
export const codeLevel = (code: string): "weak" | "fair" | "strong" => { const b = codeBits(code); return b < 50 ? "weak" : b < 70 ? "fair" : "strong"; };

// Jobs (ADR 0046) ride the ring: a value sealed to ONE device's key (only it can open it), and MACed with K (only a ring member could have made it).
/** Whether `id` is a device in this ring (a recovery key is not a device). */
export const inRing = (st: State, id: string) => !!st.ring?.devices[id] && !st.ring.devices[id].rec;
export const sealFor = (st: State, to: string, v: unknown): string => {
  if (!inRing(st, to)) throw new Error("That isn't one of your devices");
  return wrap(st.ring!.devices[to].pub, enc.encode(JSON.stringify(v)), `job:${to}`);
};
/** Throws when `sealed` was made for another device or was changed. */
export const openOwn = (st: State, sealed: string): unknown => JSON.parse(dec.decode(unwrap(st.secret, sealed, `job:${st.id}`)));
export const ringMac = (st: State, v: unknown) => macOf(keyOf(st), v);

// A paired watch that holds its own key but is not in the ring (ADR 0057): the same seal (x25519, HKDF, AES-GCM), to a bare public key.
export const newKey = () => { const secret = hex(randomBytes(32)); return { secret, pub: hex(x25519.getPublicKey(unhex(secret))) }; };
export const sealToKey = (pub: string, v: unknown, ctx: string): string => wrap(pub, enc.encode(JSON.stringify(v)), ctx);
/** Throws when `sealed` was made for another key or was changed. */
export const openWithKey = (secret: string, sealed: string, ctx: string): unknown => JSON.parse(dec.decode(unwrap(secret, sealed, ctx)));
