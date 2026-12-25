import { bytesToHex as hex, hexToBytes as unhex, randomBytes } from "@noble/curves/utils.js";
import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { shaHex } from "@utopia/util/hash";
import { canon } from "@utopia/util/json";
import type { Space } from "@utopia/runtime/session/sync";
import { isObj } from "@utopia/util/obj";
import { UserError } from "@utopia/util/say";
import { cat, dec, edit, enc, keyOf, listOf, macOf, read, recCard, room, unwrap, wrap, type Ring287, type Rooms, type State } from "./keybox";
import { current, genuine287, isRing } from "./keys287";
import { mark, nameKey, recoveryOf, type Book } from "./members";

// The recovery key: what is made from the printed text, and the sealed note it opens.
export const recMac = (seed: Uint8Array) => hkdf(sha256, seed, undefined, enc.encode("utopia/devices/v1/recovery-mac"), 32);
export const recSecret = (seed: Uint8Array) => hkdf(sha256, seed, undefined, enc.encode("utopia/devices/v1/recovery-key"), 32);
export const recSign = (seed: Uint8Array) => hex(hkdf(sha256, seed, undefined, enc.encode("utopia/devices/v2/recovery-sign"), 32));
export const recOf = (seed: Uint8Array) => recCard(hex(x25519.getPublicKey(recSecret(seed))), hex(ed25519.getPublicKey(unhex(recSign(seed)))));
/** A recovery key's own address: a sealed note nobody without the key can read. `recovery` is where 2.8.7 wrote. */
export const recSpace = (pub: string, label = "recovery3"): Space => ({ id: shaHex(enc.encode(`utopia/devices/v1/${label}${pub}`), 32), key: sha256(unhex(pub)) });
export type Note1 = { code: string; key: string; epoch?: number; mac?: string; /** the keys before it (ADR 0168) */ old?: string[]; list?: { book: Book; f: string[] } };
export const tag = (mk: Uint8Array, n: Note1) => hex(hmac(sha256, mk, enc.encode(canon({ code: n.code, key: n.key, epoch: n.epoch, old: n.old, list: n.list }))));
/** Keeps the note for the recovery key current. */
export async function note(st: State, io: Rooms) {
  const rec = recoveryOf(listOf(st)), s = rec && recSpace(rec.pub), n = recoveryNote(st);
  if (!s || !n || !rec.sign) return;
  await edit(io(s), s, (v) => { const k = nameKey(keyOf(st)); return isObj(v) && v.k === k && typeof v.sealed === "string" && v.m === macOf(keyOf(st), v.sealed) ? undefined : { k, sealed: n, m: macOf(keyOf(st), n) }; });
}
/** The note that proves itself: the code, every key and the list, for the recovery key alone. Also kept beside what is sealed (storage, a sealed backup), so that opens without the relay (ADR 0168). */
export function recoveryNote(raw: State | null): string | undefined {
  const st = current(raw), rec = st?.key ? recoveryOf(listOf(st)) : undefined, mk = rec && st!.mk[rec.id];
  if (!st || !rec || !mk) return undefined;
  const n: Note1 = { code: st.code, key: st.key!, old: st.old, list: { book: { ...st.book, here: [], yes: [] }, f: st.f } };
  return wrap(rec.pub, enc.encode(JSON.stringify({ ...n, mac: tag(unhex(mk), n) })), "recovery2");
}
export const seedOf = (text: string) => { const t = text.toLowerCase().replace(/[\s-]/g, ""); return /^[0-9a-f]{32}$/.test(t) ? unhex(t) : undefined; };
/** What such a note holds, opened with the printed key; undefined when the key is another one or the note was changed. */
export function openNote(text: string, sealed: string): { code: string; keys: string[]; list?: Note1["list"] } | undefined {
  try {
    const seed = seedOf(text)!, n = JSON.parse(dec.decode(unwrap(hex(recSecret(seed)), sealed, "recovery2"))) as Note1;
    return n.mac === tag(recMac(seed), n) ? { code: n.code, keys: [n.key, ...(n.old ?? [])], list: n.list } : undefined;
  } catch { return undefined; }
}
/** Whether this is the recovery key that counts now. */
export const isRecovery = (raw: State | null, text: string) => { const st = current(raw), seed = seedOf(text), rec = st?.key ? recoveryOf(listOf(st)) : undefined; return !!seed && !!rec && rec.pub === recOf(seed).pub; };
/** Whether the recovery key should be made again: a device removed since could write its notes, or an older version made it. */
export const recoveryStale = (raw: State | null) => { const st = current(raw), rec = st?.key ? recoveryOf(listOf(st)) : undefined; return !!rec && !st!.book.notes.some((n) => n.kind === "rec" && n.card.id === rec.id && n.f === mark(st!.f)); };
/** Whether a recovery key exists that opens everything: one 2.8.7 made, until a device is removed, or a new one that was typed back. */
export const hasRecovery = (raw: State | null) => { const st = current(raw), rec = st?.key ? recoveryOf(listOf(st)) : undefined; return !!rec && (!rec.sign || st!.typed === rec.id || st!.book.here.some((h) => h.rec === rec.id)); };
/** A key made here says so (12 bits of a hash of it are zero), so that a missing note is noticed. */
const marked = (seed: Uint8Array) => { const h = sha256(cat(enc.encode("utopia/devices/v1/recovery-mark"), seed)); return !h[0] && h[1]! < 16; };
export const NO_PROOF = "The proof that belongs to this recovery key is missing or damaged on this relay. The relay may have lost it, or someone who has your sync code replaced it. Nothing was changed here. If a device of yours still works, approve this one there instead";
/** The same question for a key that carries no mark: nothing about it can be shown to be right, or wrong. */
export const UNSURE = "This recovery key can't confirm who wrote the recovery note. Somebody who has your sync code could have written it, and could then read and change what this device syncs. Nothing was changed here. If a device of yours still works, approve this one there instead. If you recover anyway, make a new sync code right after, then a new recovery key";
export const newSeed = () => { let seed = randomBytes(16); while (!marked(seed)) seed = randomBytes(16); return seed; };
/** What a recovery found could be someone else's: nothing was changed, and only the person's word goes on (`anyway`). */
export class Doubt extends UserError {}

/**
 * What the note 2.8.7 left gives. Nothing proves it: whoever has the sync code could have written it. A key made here
 * never has only that note, so its proof is missing; any other key is asked about in `by287`, once the note has turned out to open.
 */
export async function found287(seed: Uint8Array, io: Rooms, anyway: boolean) {
  const { blob } = await io(recSpace(recOf(seed).pub, "recovery")).get();
  if (!blob) throw new UserError("No recovery data found on this relay for that key");
  if (marked(seed) && !anyway) throw new Doubt(NO_PROOF);
  let n: Note1;
  try { n = JSON.parse(dec.decode(unwrap(hex(recSecret(seed)), blob, "recovery"))) as Note1; } catch (cause) { throw Object.assign(new UserError("That recovery key doesn't open what's on this relay"), { cause }); }
  const at = room(n.code, "ring"), r = (await read(io(at), at)).v;
  if (isRing(r) && r.epoch > n.epoch!) throw new UserError("The recovery note is out of date: ask a device that still works to remove the lost ones and make a new recovery key");
  return { code: n.code, ring: ringFor(seed, n, r), key: n.key };
}
/** The list the note belongs to; one with only the recovery key on it when the relay has another. */
const ringFor = (seed: Uint8Array, n: Note1, r: unknown): Ring287 => (isRing(r) && r.epoch === n.epoch && genuine287(n.key, r) ? r : { epoch: n.epoch!, devices: { rec: { name: "Recovery key", pub: recOf(seed).pub, wrap: "", added: 0, seen: 0, rec: true } }, mac: "" });
