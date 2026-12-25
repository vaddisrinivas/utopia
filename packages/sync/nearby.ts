// Your devices nearby (docs/design/everywhere.md, phase 2): found by a rotating tag only they recognize, synced over the local
// network with the same syncOnce and the same sealed blobs as the relay, and a new device paired with a 6-digit number both show.
// Pure: the radios are the native module's (nearbyNative.ts); here are the tag, the pairing and the LAN Io, all testable.
import { x25519 } from "@noble/curves/ed25519.js";
import { shaHex } from "@utopia/util/hash";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { equalBytes } from "@noble/ciphers/utils.js";
import { bytesToHex, hexToBytes, randomBytes } from "@noble/hashes/utils.js";
import { open, seal, type Io } from "@utopia/runtime/session/sync";
import { UserError } from "@utopia/util/say";

type Json = unknown;
/** One message each way on a connection (JSON lines on the socket). `recv` rejects when the other side goes. */
export type Msg = Record<string, Json> & { t?: string };
/** `trust`: the peer proved it holds your key, so it may send a whole library. */
export type Chan = { send(m: Msg): void; recv(wait?: number): Promise<Msg>; close(): void; trust?(): void };

// --- the tag ---------------------------------------------------------------------------------------------------------------
/** Tags change every 10 minutes, and a fresh random nonce each time: strangers see unrelated random bytes, even within a window. */
export const WINDOW = 600_000;
const tagKey = (key: Uint8Array) => sha256(new Uint8Array([...key, 3])); // its own key, never the one that seals data
const u32 = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const mac = (key: Uint8Array, w: number, nonce: Uint8Array) => hmac(sha256, tagKey(key), new Uint8Array([...u32(w), ...nonce])).slice(0, 12);
/** 16 bytes as 32 hex (a Bluetooth service UUID's worth): 4 random + HMAC(key from the code, 10-minute window) truncated. */
export function tagOf(key: Uint8Array, now = Date.now(), nonce = randomBytes(4)) {
  return bytesToHex(nonce) + bytesToHex(mac(key, Math.floor(now / WINDOW), nonce));
}
/**
 * Is this tag one of your devices'? The windows either side count too, for clocks a little apart. `ble`: an iPhone has room for the tag's first 6 bytes only (Nearby.swift):
 * a stranger's matches once in some 20,000, and all it does is a sync through the relay, once a minute at most.
 */
export function isMine(key: Uint8Array, tag: unknown, now = Date.now(), ble = false) {
  if (typeof tag !== "string" || !(/^[0-9a-f]{32}$/.test(tag) || (ble && /^[0-9a-f]{12}$/.test(tag)))) return false;
  const nonce = hexToBytes(tag.slice(0, 8)), m = hexToBytes(tag.slice(8)), w = Math.floor(now / WINDOW);
  return [w - 1, w, w + 1].some((x) => equalBytes(mac(key, x, nonce).slice(0, m.length), m));
}
/** A UUID string (Bluetooth) ↔ the tag's hex. */
export const tagUuid = (t: string) => `${t.slice(0, 8)}-${t.slice(8, 12)}-${t.slice(12, 16)}-${t.slice(16, 20)}-${t.slice(20)}`;
export const uuidTag = (u: string) => u.replace(/-/g, "").toLowerCase();

// --- pairing a new device ---------------------------------------------------------------------------------------------------
/** The number both screens show: from the shared ECDH secret and both public keys, as in Bluetooth's numeric comparison. */
export function sas(shared: Uint8Array, a: Uint8Array, b: Uint8Array) {
  const h = sha256(new Uint8Array([...shared, ...a, ...b]));
  return String((((h[0] << 24) | (h[1] << 16) | (h[2] << 8) | h[3]) >>> 0) % 1_000_000).padStart(6, "0");
}
const boxKey = (shared: Uint8Array) => sha256(new Uint8Array([...shared, ...new TextEncoder().encode("utopia-pair-v1")]));
/** A step a person takes gets about two minutes; a step a machine takes gets a short limit. */
export const HUMAN = 120_000;
const MACHINE = 10_000;
const want = async (ch: Chan, t: string, wait = MACHINE) => {
  const m = await ch.recv(wait);
  if (m.t !== t) throw new Error(m.t === "no" ? "The other device said no" : "The other device didn't follow the pairing");
  return m;
};
/** The other device's name is its own claim: one line, no control or direction characters, cut short. */
export const peerName = (v: unknown) => [...String(v ?? "").replace(/[\s\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim()].slice(0, 40).join("") || "A device";
type Secret = { relay: string; code: string };
/** What the new device's person is asked, with the number to type on the other device. */
export type Ask = (name: string, number: string) => Promise<boolean>;
/** What the person on the device with the code is asked: the number the new device shows (null: cancel). This side never shows it. */
export type Typed = (name: string) => Promise<string | null>;
/**
 * The device that has the code. It commits to its key before seeing the other's, so a device in the middle can't try keys
 * until the numbers match. The code goes only once its person typed the new device's number and that person said yes, sealed
 * under the ECDH secret; true once the new device confirmed it has it.
 */
export async function offerPair(ch: Chan, name: string, secret: () => Secret | null, typed: Typed, human = HUMAN): Promise<boolean> {
  const sk = x25519.utils.randomSecretKey(), pk = x25519.getPublicKey(sk);
  ch.send({ t: "hello", c: shaHex(pk), n: name });
  const r = await want(ch, "pk"), theirs = hexToBytes(String(r.pk));
  ch.send({ t: "reveal", pk: bytesToHex(pk) });
  const shared = x25519.getSharedSecret(sk, theirs), ok = want(ch, "ok", human), never = () => new Promise<never>(() => undefined);
  ok.catch(() => undefined); // awaited below
  const said = await Promise.race([typed(peerName(r.n)), ok.then(never)]); // a no, or the other device going, ends the wait
  const s = said?.replace(/\s/g, "") === sas(shared, pk, theirs) ? (await ok, secret()) : null;
  if (!s) return ch.send({ t: "no" }), false;
  ch.send({ t: "code", box: seal(boxKey(shared), s) });
  await want(ch, "got");
  return true;
}
/** The new device: the code it was sent, or null when its person said no. */
export async function acceptPair(ch: Chan, name: string, ask: Ask, human = HUMAN): Promise<Secret | null> {
  const h = await want(ch, "hello"), sk = x25519.utils.randomSecretKey(), pk = x25519.getPublicKey(sk);
  ch.send({ t: "pk", pk: bytesToHex(pk), n: name });
  const theirs = hexToBytes(String((await want(ch, "reveal")).pk));
  if (shaHex(theirs) !== h.c) throw new UserError("The other device changed its key mid-pairing: not paired");
  const shared = x25519.getSharedSecret(sk, theirs);
  if (!(await ask(peerName(h.n), sas(shared, theirs, pk)))) return ch.send({ t: "no" }), null;
  ch.send({ t: "ok" });
  const c = open(boxKey(shared), String((await want(ch, "code", human)).box)) as Secret;
  if (typeof c?.code !== "string") return null;
  ch.send({ t: "got" });
  return c;
}

// --- syncing over the local network -----------------------------------------------------------------------------------------
type Space = { id: string; key: Uint8Array };
const who = (s: Space, m: Msg) => { try { const w = open(s.key, String(m.who)); return typeof w === "string" ? w : null; } catch { return null; } };
/**
 * The connecting side: first both prove the key (each sends its device id sealed), then an Io for syncOnce, the shape of
 * nostrIo: the other device's library sealed as the blob, its answer to a put whether it took it.
 */
export async function lanIo(ch: Chan, s: Space, me: string): Promise<{ io: Io; peer: string }> {
  ch.send({ t: "who", who: seal(s.key, me) });
  const peer = who(s, await want(ch, "who"));
  if (!peer) throw new UserError("That device has another sync code");
  ch.trust?.();
  const io: Io = {
    live: true,
    async get() {
      ch.send({ t: "get" });
      const r = await want(ch, "blob");
      return { rev: Number(r.rev), ...(typeof r.blob === "string" && { blob: r.blob }) };
    },
    async put(rev, blob) {
      ch.send({ t: "put", rev, blob });
      return (await want(ch, "put")).ok === true;
    },
  };
  return { io, peer };
}
/** This device's side of the library, for `serve`: its content to give, and what to do with another device's (merges are idempotent, so nothing is remembered per peer). */
export type Side = { me: string; wire(): Json; take(theirs: Json, peer: string): void };
/**
 * The listening side. Each connection starts at a random revision, which the blob's sealed data names, so a put can't be
 * replayed into another connection. A put merges into this device's store, so changes made here meanwhile survive.
 */
export async function serve(ch: Chan, s: Space, side: Side, start = (randomBytes(4).reduce((a, b) => a * 256 + b, 0) >>> 1)) {
  const peer = who(s, await want(ch, "who"));
  if (!peer) return ch.close();
  ch.trust?.();
  ch.send({ t: "who", who: seal(s.key, side.me) });
  let rev = start, served = false;
  for (;;) {
    const m = await ch.recv().catch(() => null);
    if (!m) return;
    if (m.t === "get") {
      served = true;
      ch.send({ t: "blob", rev, blob: seal(s.key, side.wire(), s.id, rev, true) });
    } else if (m.t === "put") {
      let theirs: Json;
      try {
        if (m.rev !== rev || !served) throw new UserError("moved on");
        theirs = open(s.key, String(m.blob), s.id, rev + 1);
      } catch {
        ch.send({ t: "put", ok: false });
        continue;
      }
      side.take(theirs, peer);
      rev++;
      served = false;
      ch.send({ t: "put", ok: true });
    } else return ch.close();
  }
}

/** A message before the peer is known to be yours is small; a library from your own device is a few MB at most. */
const SMALL = 16_384, BIG = 64 << 20, QUEUE = 8;
/** A Chan over line callbacks: `push` each line that arrives, `end` when the socket closes. A line that isn't a message, is too long or is one too many unread ends it. */
export function lines(write: (line: string) => void, close: () => void, wait = 30_000) {
  const q: Msg[] = [], waiting: { ok(m: Msg): void; no(e: Error): void }[] = [];
  let ended: Error | null = null, max = SMALL;
  const end = (e = new Error("The other device went away")) => { if (!ended) { ended = e; waiting.splice(0).forEach((w) => w.no(e)); } };
  const chan: Chan & { push(line: string): void; end(): void } = {
    send: (m) => { if (!ended) write(JSON.stringify(m)); },
    recv: (ms = wait) => q.length ? Promise.resolve(q.shift()!) : ended ? Promise.reject(ended) : new Promise<Msg>((ok, no) => {
      const w = { ok: (m: Msg) => (clearTimeout(t), ok(m)), no: (e: Error) => (clearTimeout(t), no(e)) };
      const t = setTimeout(() => { waiting.splice(waiting.indexOf(w), 1); no(new Error("The other device stopped answering")); }, ms);
      waiting.push(w);
    }),
    close: () => { end(); close(); },
    trust: () => void (max = BIG),
    push(line) {
      let m: Msg;
      try { m = line.length > max ? null! : JSON.parse(line); } catch { return chan.close(); }
      if (!m || typeof m !== "object" || q.length >= QUEUE) return chan.close();
      const w = waiting.shift();
      if (w) w.ok(m);
      else q.push(m);
    },
    end: () => end(),
  };
  return chan;
}

/** "host:port" (an IPv6 host in [brackets]) → its parts, or null. */
export function splitAddr(a: string): { host: string; port: number } | null {
  const m = /^(?:\[([^\]]+)\]|([^:\s]+)):(\d{1,5})$/.exec(a.trim()), port = Number(m?.[3]);
  return m && port > 0 && port < 65536 ? { host: m[1] ?? m[2], port } : null;
}
