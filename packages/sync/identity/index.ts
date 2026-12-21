import { bytesToHex, hexToBytes, randomBytes } from "@noble/curves/utils.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { acceptInvite } from "@utopia/runtime/perms";
import { openWithKey, sealToKey } from "../devicekeys";
import { follows, keyOf, learn, moveNote, recoveryNote, sign, verify, type KeyNote } from "@utopia/spec/sign";

/**
 * Identities (ADR 0069): one root seed per person makes any number of profiles (one per role or device), each with its own signing key.
 * A child profile's seed comes from its parent's, so a parent can always reset it. Moving an identity seals one profile to another device's key.
 * Key rotation and "stolen" use sign.ts key notes (a recovery key per profile), so everything that follows keys (follows, stolen) already works.
 * Passwordless recovery: the root seed is a printable phrase; the profiles are derived again from it, no account or password anywhere.
 */
export type Profile = { id: string; name: string; seed: string; gen: number; parent?: string };
/** `root` is absent on a device that holds only moved-in profiles. */
export type Identity = { root?: string; profiles: Profile[] };
export type Attestation = { child: string; name: string; parent: string; at: number };

const enc = new TextEncoder();
const derive = (seed: string, path: string) => bytesToHex(hkdf(sha256, hexToBytes(seed), undefined, enc.encode(`utopia/identity/v1/${path}`), 32));
const find = (id: Identity, p: string) => id.profiles.find((x) => x.id === p) ?? (() => { throw new Error(`No profile ${p} on this device`); })();
const put = (id: Identity, p: Profile): Identity => ({ ...id, profiles: id.profiles.some((x) => x.id === p.id) ? id.profiles.map((x) => (x.id === p.id ? p : x)) : [...id.profiles, p] });

/** The secret signing key of a profile in its current generation. */
export const secretOf = (id: Identity, p: string) => { const x = find(id, p); return derive(x.seed, `key/${x.gen}`); };
export const publicOf = (id: Identity, p: string) => keyOf(secretOf(id, p));
const recOf = (x: Profile) => derive(x.seed, "recovery");

/** A new identity with a first profile (default id "me"). */
export const create = (name: string, root = bytesToHex(randomBytes(16)).padEnd(64, "0")): Identity => add({ root, profiles: [] }, name, "me");
/** Another profile for this person (a role on this device), or a child of `parent` whose seed the parent can always derive again. */
export function add(id: Identity, name: string, pid: string, parent?: string): Identity {
  if (id.profiles.some((x) => x.id === pid)) throw new Error(`There is already a profile ${pid}`);
  const seed = parent ? derive(find(id, parent).seed, `child/${pid}`) : id.root ? derive(id.root, `profile/${pid}`) : (() => { throw new Error("This device holds no root: ask the device that does"); })();
  return put(id, { id: pid, name, seed, gen: 0, ...(parent && { parent }) });
}
/** The parent's signed statement that `child` is theirs: shown to anyone who needs to know whose child account this is. */
export const attest = (id: Identity, child: string, now = Date.now()) => {
  const c = find(id, child), p = c.parent && find(id, c.parent);
  if (!p) throw new Error(`${child} is not a child profile here`);
  return sign<Attestation>({ child: publicOf(id, child), name: c.name, parent: publicOf(id, p.id), at: now }, secretOf(id, p.id));
};
/** The parent key if the statement holds and `trusted` (when given) is that parent. */
export const parentOf = (a: ReturnType<typeof attest>, trusted?: string): string | null => {
  const k = verify(a);
  return k && k === a.parent && (!trusted || follows(trusted, k)) ? k : null;
};

/** Notes that let others follow a profile's key (publish these; `learn` takes them in). Call once per profile before its first rotation. */
export const notes = (id: Identity, p: string): KeyNote[] => [recoveryNote(secretOf(id, p), keyOf(recOf(find(id, p))))];
/** New key for a profile (old one stolen or just retired): the move note, signed by the profile's recovery key. */
export function rotate(id: Identity, p: string, stolen = false, now = Date.now()): { id: Identity; notes: KeyNote[] } {
  const x = find(id, p), old = publicOf(id, p), next = { ...x, gen: x.gen + 1 }, to = keyOf(derive(next.seed, `key/${next.gen}`));
  return { id: put(id, next), notes: [recoveryNote(derive(x.seed, `key/0`), keyOf(recOf(x))), moveNote(recOf(x), old, to, stolen, now)] };
}
/** A parent resets a child (lost device, or a stolen one): the child key moves on, and the parent holds the new one. */
export const reset = (id: Identity, child: string, stolen = true, now = Date.now()) => { find(id, find(id, child).parent ?? (() => { throw new Error(`${child} is not a child profile here`); })()); return rotate(id, child, stolen, now); };
export { follows, learn };

/** Move one profile to another device: sealed to that device's public key (devicekeys `newKey`/ring entry); the receiver sees only this profile. */
export const handOver = (id: Identity, p: string, toPub: string): string => sealToKey(toPub, find(id, p), "identity");
export const takeOver = (id: Identity, secret: string, sealed: string): Identity => put(id, openWithKey(secret, sealed, "identity") as Profile);

/** Passwordless recovery: the root as 8 groups of 4 hex (shown once, kept on paper). */
export const phrase = (id: Identity): string => (id.root ? (id.root.slice(0, 32).match(/.{4}/g) as string[]).join("-") : (() => { throw new Error("This device holds no root phrase"); })());
/** Everything is derived again from the phrase: give the profiles' ids (and parents) and names; generations come from `gens` or default to 0. */
export function recover(text: string, list: { id: string; name: string; parent?: string; gen?: number }[]): Identity {
  const h = text.toLowerCase().replace(/[\s-]/g, "");
  if (!/^[0-9a-f]{32}$/.test(h)) throw new Error("That isn't a recovery phrase: 32 letters and digits (a–f, 0–9) in groups of four");
  let id: Identity = { root: h.padEnd(64, "0"), profiles: [] };
  for (const l of list) { id = add(id, l.name, l.id, l.parent); if (l.gen) id = put(id, { ...find(id, l.id), gen: l.gen }); }
  return id;
}

/** Take a person into a workspace through an invite link as one of their profiles (by its public key); "" when added, else a sentence. */
export const join = (id: Identity, p: string, link: string, now = Date.now()) => acceptInvite(link, publicOf(id, p), now);
