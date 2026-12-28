import { ed25519 } from "@noble/curves/ed25519.js";
import { shaHex } from "@utopia/util/hash";
import { bytesToHex, hexToBytes } from "@noble/curves/utils.js";
import type { UtopiaPackage } from "./src/format";
import { canon } from "@utopia/util/json";
import { majorOf, v1to2, v2to1 } from "./src/v1to2";

/**
 * Publisher signatures. A signed package carries {"signature": {"key", "sig", "keys"?}} over its canonical JSON (signature left out).
 * The device pins the first key it sees per app id, so an update signed by anyone else is refused, unless the publisher's offline
 * recovery key moved it to a new key (`keys`: key notes; docs/roadmap/design/publisher-keys.md). An index is signed the same way.
 */
export type Signature = { key: string; sig: string; keys?: KeyNote[]; /** when it was signed, and that said by the same key (ADR 0194): beside the app, so it changes no rev and older devices pass over it */ at?: number; atSig?: string };
export type Signed = UtopiaPackage & { signature?: Signature };
/** The file an app was compiled from (package.ts `upgrade` records it): a signature and a rev are over that exact file, never a converted copy of it. */
const files = new WeakMap<object, object>();
export const fileOf = (compiled: object, file: object) => void files.set(compiled, file);
/** A runtime-shaped (v1) object that was never recorded is taken as the spec 2 file it was published as (v1to2 gives back exactly what v2to1 was given). */
const asFile = (v: object): object => { const a = v as { utopia?: unknown; messages?: unknown }; return a.utopia && typeof a.utopia === "object" && Array.isArray(a.messages) && majorOf(a) === "1" ? v1to2(a as never) : v; };
/** `$schema` only points an editor at the schema: it is in no signature and no rev, so stamping an app does not make it a new revision. */
const bare = ({ signature: _, cosigs: __, $schema: ___, ...v }: { signature?: unknown; cosigs?: unknown; $schema?: unknown }) => new TextEncoder().encode(canon(v));
/** `utopia.rev` is derived from the file, never part of what a publisher signs: a copy that carries one (an installed catalog app, a restored one) verifies on the same bytes as the file without it. */
const noRev = (v: object): object => { const u = (v as { utopia?: unknown }).utopia; if (!u || typeof u !== "object" || !("rev" in u)) return v; const { rev: _, ...rest } = u as { rev?: unknown }; return { ...v, utopia: rest }; };
const sameJson = (a: unknown, b: unknown) => canon(a) === canon(b);
/**
 * The byte forms a signature on `v` may be over, most exact first: the recorded file, or `v` as held (each with and without a rev); then, for a runtime-shaped (v1) object only,
 * the spec 2 file it converts to, and only when `v` is exactly what compiling that file gives back. A spec 1 file that merely converts to the same spec 2 file (a `path` added to a `set`
 * op, say) is a different file and does not verify as the signed one. Signing uses the last.
 */
const bodies = (v: object) => {
  const held = files.get(v) ?? v, conv = files.has(v) ? held : asFile(held);
  const forms = [held, noRev(held)];
  if (conv !== held && sameJson(v2to1(noRev(conv) as never), noRev(held))) forms.push(conv, noRev(conv));
  return forms.map(bare);
};
const body = (v: object) => bodies(v).at(-1)!;
/** Content revision: the first 12 hex of sha256 over the app as authored (no rev, no signature). Equal revs = same app. */
export const revOf = (file: object) => { const { signature: _, cosigs: __, $schema: ____, ...pkg } = file as { signature?: unknown; cosigs?: unknown; $schema?: unknown; utopia?: { rev?: unknown } }; const { rev: ___, ...utopia } = pkg.utopia ?? {}; return shaHex(new TextEncoder().encode(canon({ ...pkg, utopia })), 12); };
/** What a file holds, whole, whatever revision it claims or had remembered for it: what a yes, or "it came with Utopia", is decided by; never by `rev`. */
export const contentOf = (p: object) => shaHex(bare(noRev(p)));
export const sameAsOneOf = (known: Signed[], p: Signed) => known.some((k) => k.utopia.id === p.utopia.id && contentOf(k) === contentOf(p));
const signedAt = ({ signature: s }: Signed) => (s && typeof s.at === "number" && typeof s.atSig === "string" && holds(s.atSig, { of: s.sig, at: s.at }, s.key) ? s.at : 0);
/** May `p` be older than `have`? It was here before (`was`), or its date is earlier, or it has none where `have` has one. It is asked about, never refused: a date can be wrong. */
export const olderThanHere = (have: Signed | null, was: Signed[], p: Signed) => sameAsOneOf(was, p) || (!!have && signedAt(p) < signedAt(have));
const revs = new WeakMap<object, string>();
/** A rev worked out before, for a file of the very same text (startersKept.ts). */
export const revKnown = (p: Signed, r: string) => void revs.set(p, r);
export const rev = (p: Signed) => {
  if (!revs.has(p)) revs.set(p, p.utopia.rev ?? shaHex(bare(files.get(p) ?? asFile(p)), 12));
  return revs.get(p)!;
};

export const keygen = () => {
  const { secretKey, publicKey } = ed25519.keygen();
  return { secret: bytesToHex(secretKey), key: bytesToHex(publicKey) };
};
export const keyOf = (secret: string) => bytesToHex(ed25519.getPublicKey(hexToBytes(secret)));
const sigOver = (v: object, secret: string) => bytesToHex(ed25519.sign(body(v), hexToBytes(secret)));
const holds = (sig: string, v: object, key: string) => { try { return bodies(v).some((b) => ed25519.verify(hexToBytes(sig), b, hexToBytes(key))); } catch { return false; } };
/** Signs an app (or an index: any object). `keys` and `at` (when, in ms) ride along outside the signed body; each is signed on its own. */
export const sign = <T extends object>(v: T & { signature?: Signature }, secret: string, keys?: KeyNote[], at?: number): T & { signature: Signature } => {
  const sig = sigOver(v, secret);
  return { ...v, signature: { key: keyOf(secret), sig, ...(keys?.length && { keys }), ...(at && { at, atSig: sigOver({ of: sig, at }, secret) }) } };
};
/** The signer's key if the signature holds, null if unsigned, false if it was changed after signing. */
export function verify<T extends { signature?: Signature }>(v: T): string | null | false {
  if (!v.signature) return null;
  return typeof v.signature.key === "string" && typeof v.signature.sig === "string" && holds(v.signature.sig, v, v.signature.key) ? v.signature.key : false;
}
/** A second (third…) signer: `cosigs` rides outside the signed body like `signature`, so each cosigner signs the same bytes on their own device. */
export const cosign = <T extends object>(v: T & { cosigs?: Signature[] }, secret: string): T & { cosigs: Signature[] } =>
  ({ ...v, cosigs: [...(v.cosigs ?? []), { key: keyOf(secret), sig: sigOver(v, secret) }] });
/** Every distinct key whose signature on `v` holds: the signature and the cosigs. */
export const signers = (v: { signature?: Signature; cosigs?: Signature[] }): string[] =>
  [...new Set([v.signature, ...(Array.isArray(v.cosigs) ? v.cosigs : [])].flatMap((s) => (s && typeof s.key === "string" && typeof s.sig === "string" && holds(s.sig, v, s.key) ? [s.key] : [])))];
/** Short, readable fingerprint for the UI. */
export const fingerprint = (key: string) => key.slice(0, 4).toUpperCase() + "·" + key.slice(4, 8).toUpperCase();

// --- key notes: "R may move me" signed by a key, and "move K to K2 (stolen or not)" signed by K's recovery key R ---
export type KeyNote = { recovery: string; key: string; sig: string } | { move: string; to: string; revoke: boolean; at: number; sig: string };
/** What this device learned about publisher keys; never shrinks. device.ts stores it; on its own it lives in memory. */
export type Ring = Record<string, { recovery?: string; next?: string; revoked?: boolean }>;
let mem: Ring = {};
export const ring: { read: () => Ring; write: (r: Ring) => void } = { read: () => mem, write: (r) => void (mem = r) };
const note = <T extends object>(v: T, secret: string) => ({ ...v, sig: sigOver(v, secret) });
export const recoveryNote = (secret: string, recovery: string): KeyNote => note({ recovery, key: keyOf(secret) }, secret);
export const moveNote = (recoverySecret: string, move: string, to: string, revoke: boolean, at: number): KeyNote => note({ move, to, revoke, at }, recoverySecret);
/** Takes in the notes that verify, in any order: the first recovery key seen per key wins; a move needs that key's recovery key. */
export function learn(notes: unknown) {
  if (!Array.isArray(notes) || !notes.length) return;
  const was = JSON.stringify(ring.read()), r: Ring = JSON.parse(was);
  for (let before = "", n = 0; before !== JSON.stringify(r) && n++ <= notes.length;) {
    before = JSON.stringify(r);
    for (const k of notes as KeyNote[]) {
      if (!k || typeof k !== "object" || typeof k.sig !== "string") continue;
      const { sig, ...v } = k;
      if ("recovery" in k && typeof k.key === "string" && typeof k.recovery === "string" && !r[k.key]?.recovery && holds(sig, v, k.key)) r[k.key] = { ...r[k.key], recovery: k.recovery };
      if ("move" in k && typeof k.move === "string" && typeof k.to === "string" && r[k.move]?.recovery && holds(sig, v, r[k.move].recovery!)) {
        r[k.move] = { ...r[k.move], next: r[k.move].next ?? k.to, ...(k.revoke === true && { revoked: true }) };
        r[k.to] = { ...r[k.to], recovery: r[k.to]?.recovery ?? r[k.move].recovery };
      }
    }
  }
  if (JSON.stringify(r) !== was) ring.write(r);
}
/** True when `to` is `from`, or a key its publisher moved to (through any number of moves). */
export function follows(from: string, to: string) {
  const r = ring.read();
  for (let k: string | undefined = from, n = 0; k && n < 64; k = r[k]?.next, n++) if (k === to) return true;
  return false;
}
/** Its publisher reported this key stolen. */
export const stolen = (key: string) => !!key && !!ring.read()[key]?.revoked;

/** Install gate: returns the signer to pin (or "" if unsigned), or throws if the app was tampered with, swapped, or signed with a stolen key. */
export function admit(pkg: Signed, pinned: string): string {
  const signer = verify(pkg);
  if (signer === false) throw new Error(`${pkg.name} was changed after it was signed, so it wasn't installed`);
  learn(pkg.signature?.keys);
  if (signer && stolen(signer)) throw new Error(`${pkg.name} is signed with a key its publisher reported stolen, so it wasn't installed`);
  if (pinned && !(signer && follows(pinned, signer))) throw new Error(`This ${pkg.name} isn't from the publisher you installed it from`);
  return signer ?? "";
}
