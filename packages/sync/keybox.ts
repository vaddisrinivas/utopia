import { hex } from "@utopia/util/hash";
import { gcm } from "@noble/ciphers/aes.js";
import { hexToBytes, randomBytes } from "@noble/curves/utils.js";
import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { shaHex } from "@utopia/util/hash";
import { canon } from "@utopia/util/json";
import { codeMaster, open, seal, type Io, type Space } from "@utopia/runtime/session/sync";
import { isObj } from "@utopia/util/obj";
import { UserError } from "@utopia/util/say";
import { devicesOf, EMPTY, idOf, list, type Book, type Card, type Move, type Question } from "./members";

// Under devicekeys.ts: what a device keeps, the spaces its list lies in, and sealing to one device.
/** What 2.8.7 kept: one list, proven by a MAC under K. It is read once, to carry it over, and as long as a device that stayed on it may have removed one. */
export type Entry287 = { name: string; pub: string; wrap: string; added: number; seen: number; rec?: true; tok?: string };
export type Ring287 = { epoch: number; devices: Record<string, Entry287>; mac: string; trail?: { epoch: number; gone: string[]; from: string[] }[]; hist?: string };
export type Request = { name: string; pub: string; sign: string; at: number; was?: Move };
/** A key handed over, not used until its person has compared the number (ADR 0124). */
export type Pend = { key: string; old: string[]; book: Book; f: string[]; orders: Signed[]; mk: Record<string, string> };
/** This device's part, kept as a secret and tied to the code it was made for. `key` is K (absent while waiting to be approved), `f` the removals it follows. */
export type State = {
  v: 2; code: string; id: string; secret: string; name: string; key?: string; old: string[]; /** the keys this device has left, by name: none of them is taken up again */ past: string[]; book: Book; f: string[];
  /** when this device first saw each listed one */ saw: Record<string, number>; /** whose removals its person said no to */ no: string[]; ask?: Question[]; orders: Signed[];
  /** what proves a recovery note, by recovery key */ mk: Record<string, string>; /** the recovery key its person typed back here */ typed?: string;
  pend?: Pend; /** its person said the numbers differ: it asks nothing until they choose to try again */ refused?: true; revoked?: true;
  /** joining again under a new key; the old place on the list stays until that is through */ next?: { id: string; secret: string; was?: Move; pend?: Pend };
  /** a removal made here that the relay hasn't got yet */ late?: { since: number; ok?: true }; /** listed, and the current key hasn't reached it yet; `join`: the others don't have it on their list, so it must join again */ lacks?: true | "join";
  /** when the boxes for the others were last looked after */ kept?: number; /** keys ended before 2.8.8 */ ended?: true;
  v287?: Ring287; /** a later list a 2.8.7 device left, waiting for the answer */ from287?: { id: string; ring?: Ring287 }; /** carried over: its person hasn't said yet that these devices are all theirs */ all?: true;
  /** came back by a recovery note nothing could check */ unchecked?: true;
};
export type Keep = { get(): State | null; set(s: State | null): void };
/** Where a space's blob lives on the relay in use (device.ts: a relay URL or Nostr). */
export type Rooms = (s: Space) => Io;
/** `held`: its person has something to answer, or the current key hasn't reached it; it sends nothing. */
export type Status = "off" | "on" | "waiting" | "held" | "revoked";

export const enc = new TextEncoder(), dec = new TextDecoder(), cat = (...a: Uint8Array[]) => Uint8Array.from(a.flatMap((x) => [...x]));
export { hex };
export const unhex = hexToBytes;

export const six = (b: Uint8Array) => String(new DataView(b.buffer).getUint32(0) % 1e6).padStart(6, "0");
/** The short code a joining device and the approving one both show, so you can tell it is the device in your hand. */
export const check = (keys: string) => { const d = sha256(unhex(keys)); return (six(d) + six(d.slice(4))).match(/.../g)!.join("-"); };
export const derive = (from: Uint8Array, what: string): Space => ({ id: hex(hkdf(sha256, from, undefined, enc.encode(`${what}/id`), 16)), key: hkdf(sha256, from, undefined, enc.encode(`${what}/key`), 32) });
/** A space open to every holder of the code: `ring` (2.8.7's list), `keys2` (that this library has device keys), `inbox2` (requests to join), `in/<id>` (the answer to one). */
export const room = (code: string, label: string) => derive(codeMaster(code), `utopia/devices/v1/${label}`);
/** Where the list lies for everyone who holds this content key. */
export const place = (key: string) => derive(unhex(key), "utopia/devices/v2/place");
/** A box from one device to another that only those two can find and open. `notice2`; 2.8.7 left its lists in `notice`. */
export const pair = (st: State, theirPub: string, from: string, to: string, label = "notice2"): Space => { const shared = x25519.getSharedSecret(unhex(st.secret), unhex(theirPub)), of = (what: string, n: number) => hkdf(sha256, shared, undefined, enc.encode(`utopia/devices/v1/${label}/${what}/${from}/${to}`), n); return { id: hex(of("id", 16)), key: of("key", 32) }; };

/** `data` sealed to a public key: an ephemeral x25519 key, HKDF, AES-GCM; `ctx` is authenticated, so a wrap only opens where it was made for. */
export function wrap(pub: string, data: Uint8Array, ctx: string) {
  const esk = randomBytes(32), epk = x25519.getPublicKey(esk), nonce = randomBytes(12);
  const k = hkdf(sha256, x25519.getSharedSecret(esk, unhex(pub)), cat(epk, unhex(pub)), enc.encode("utopia/devices/v1/wrap"), 32);
  return hex(epk) + hex(nonce) + hex(gcm(k, nonce, enc.encode(ctx)).encrypt(data));
}
export function unwrap(secret: string, w: string, ctx: string) {
  const b = unhex(w), epk = b.slice(0, 32), k = hkdf(sha256, x25519.getSharedSecret(unhex(secret), epk), cat(epk, x25519.getPublicKey(unhex(secret))), enc.encode("utopia/devices/v1/wrap"), 32);
  return gcm(k, b.slice(32, 44), enc.encode(ctx)).decrypt(b.slice(44));
}
export const macOf = (key: Uint8Array, v: unknown) => hex(hmac(sha256, hkdf(sha256, key, undefined, enc.encode("utopia/devices/v1/ring-mac"), 32), enc.encode(canon(v))));
/** What was sealed under `key`; undefined when there is none, or the key is another. */
export const opened = (key: Uint8Array, sealed?: string) => { try { const b = unhex(sealed!); return gcm(key, b.slice(0, 12)).decrypt(b.slice(12)); } catch { return undefined; } };
export const hexKeys = (all: unknown) => (Array.isArray(all) ? all.filter((k): k is string => typeof k === "string" && /^[0-9a-f]{64}$/.test(k)) : []);
export const recCard = (pub: string, sign: string): Card => ({ id: idOf(pub, sign), name: "Recovery key", pub, sign, rec: true });
export const fresh = (code: string, name: string): State => { const secret = hex(randomBytes(32)); return { v: 2, code, ...self(secret), secret, name, old: [], past: [], book: EMPTY, f: [], saw: {}, no: [], orders: [], mk: {} }; };
export const tokSecret = (secret: string) => shaHex(cat(enc.encode("utopia/token/v1"), unhex(secret)));
export const self = (secret: string) => { const pub = hex(x25519.getPublicKey(unhex(secret))), sign = hex(ed25519.getPublicKey(unhex(tokSecret(secret)))); return { id: idOf(pub, sign) }; };
export const cardOf = (st: { id: string; secret: string; name: string }): Card => ({ id: st.id, name: st.name, pub: hex(x25519.getPublicKey(unhex(st.secret))), sign: hex(ed25519.getPublicKey(unhex(tokSecret(st.secret)))) });

// ---- reading and writing ----
export type Cur = { rev: number; v?: unknown };
export async function read(io: Io, s: Space): Promise<Cur> {
  const g = await io.get();
  try { return { rev: g.rev, v: g.blob ? open(s.key, g.blob, s.id, g.rev) : undefined }; } catch { return { rev: g.rev }; } // junk: treated as nothing
}
/** Read-modify-write on a space's blob, retried when another device wrote first. `f` gets what is there (or undefined) and returns what to write (or undefined: leave it). */
export async function edit(io: Io, s: Space, f: (cur: unknown) => unknown): Promise<unknown> {
  for (let i = 0; i < 5; i++) {
    const { rev, v } = await read(io, s), next = f(v);
    if (next === undefined || (await io.put(rev, seal(s.key, next, s.id, rev + 1)))) return next;
  }
  throw new UserError("The device list kept changing: try again");
}
/** An order to a device or its answer (ADR 0172). Whether the signature holds and the order counts is for the reader to check. */
export type Signed = { v: 1; signature: string } & Record<string, unknown>;
const ORDERS = 200; // in one list: 100 orders and their answers
const isSigned = (x: unknown): x is Signed => isObj(x) && x.v === 1 && typeof x.signature === "string" && JSON.stringify(x).length <= 4000;
/** The orders in these lists, each once, those of the first list first. */
export const ordersOf = (...lists: unknown[]): Signed[] => [...new Map(lists.flatMap((l) => (Array.isArray(l) ? l.filter(isSigned) : [])).map((o) => [canon(o), o])).values()].slice(0, ORDERS);
/** `had` with what `more` adds; a full list or a malformed order is refused. */
export function ordered(was: Signed[], more: (now: Signed[]) => Signed[], keepIt = (_: Signed) => true): Signed[] {
  const had = was.filter(keepIt), all = [...had, ...more(had)], now = ordersOf(all);
  if (now.length < new Set(all.map(canon)).size) throw new UserError("The device list can't take these orders");
  return now;
}

// ---- this device's own view ----
export const listOf = (st: State) => list(st.book, st.f);
export const others = (st: State) => devicesOf(listOf(st)).filter((d) => d.id !== st.id);
export const known = (st: State) => [...new Set([st.key!, ...st.old])];
export const keyOf = (st: State) => unhex(st.key!);
