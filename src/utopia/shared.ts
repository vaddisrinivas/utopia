import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { bytesToHex, hexToBytes, randomBytes } from "@noble/curves/utils.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { canon, fingerprint, keygen, keyOf } from "./sign";
import { newCode, open, seal, space, syncOnce } from "./sync";

/**
 * Live shared data (docs/roadmap/design/shared-data.md): one app's data shared between people through its own share code on the
 * encrypted relay. The space holds a slice, a library snapshot with just that app plus its members, so mergeSnapshots merges it as is.
 * Roles (P32): the code only reads. Every push is signed by the device that wrote it, and every device ignores a push unless its signer
 * is an owner or editor on the member list (the roster), which the owner signs with the key pinned in the link. A device that joins asks
 * the owner through the space's inbox; the owner adds its key as editor or viewer. Removing someone moves the share to a new code and
 * closes the old space with that code sealed to each member who stays (x25519 from their signing keys), so no new link is needed.
 */
export type Role = "owner" | "editor" | "viewer";
/** This device's membership: where, the code (it reads), which app, its role, its random member id, its signing key and the owner's public key; `name` is what the others see. Kept as a secret. */
export type Share = { relay: string; code: string; app: string; role: Role; me: string; key: string; owner: string; name?: string };
/** `name`: what the person called themselves when they asked (unverified, shown next to the device code); the owner signs it with the roster. */
export type Members = Record<string, { role: Role; key: string; name?: string }>;
/** Devices asking the owner to add them (with the name they go by), or saying (signed) that they left. */
export type Asks = Record<string, { key: string; leave?: string; name?: string }>;
type Lib = { order?: string[]; apps?: Record<string, unknown>; data?: Record<string, unknown>; signers?: Record<string, string>; changed?: Record<string, number>; gone?: Record<string, number>; conflicts?: { app: string }[] };
export type Slice = Lib & { members?: Members; roster?: string; closed?: true; next?: Record<string, string>; asks?: Asks };
type Seen = Parameters<typeof syncOnce>[5];

/** The one place that says who may do what; the signatures below enforce it. */
const ACTS = { read: ["owner", "editor", "viewer"], write: ["owner", "editor"], manage: ["owner"] } as const;
export const can = (role: Role, act: keyof typeof ACTS) => (ACTS[act] as readonly Role[]).includes(role);

/** The share closed, or you were removed (the code rotated without you). */
export class Closed extends Error {}
/** The owner removed someone else: the share moved to `code`, sealed to you. */
class Moved extends Error { constructor(readonly code: string) { super("moved"); } }

const pick = <T>(o: Record<string, T> | undefined, f: (k: string) => boolean) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => f(k)));
const ofApp = (id: string) => (k: string) => k === id || k.startsWith(`${id}/`); // "app" and its "app/list/id" markers

/** One app's part of a library snapshot. */
export function slice(s: Lib, id: string): Slice {
  const f = ofApp(id);
  return { order: [id], apps: pick(s.apps, f), data: pick(s.data, f), signers: pick(s.signers, f), changed: pick(s.changed, f), gone: pick(s.gone, f), conflicts: (s.conflicts ?? []).filter((c) => c.app === id) };
}
/** The whole library with that app's part replaced by a merged slice. An empty slice (a fresh space) changes nothing. */
export function within<T extends Lib>(s: T, id: string, part: Slice): T {
  if (!part.apps?.[id]) return s;
  const f = ofApp(id), d = part.data?.[id];
  return {
    ...s, order: s.order?.includes(id) ? s.order : [id, ...(s.order ?? [])], apps: { ...s.apps, [id]: part.apps[id] },
    data: d === undefined ? pick(s.data, (k) => k !== id) : { ...s.data, [id]: d }, signers: { ...pick(s.signers, (k) => k !== id), ...part.signers },
    changed: { ...s.changed, ...part.changed }, gone: { ...pick(s.gone, (k) => !f(k)), ...part.gone },
    conflicts: [...(s.conflicts ?? []).filter((c) => c.app !== id), ...(part.conflicts ?? [])],
  };
}

const PREFIX = "utopia-share:";
const memberId = () => bytesToHex(randomBytes(8));
/** Start sharing an app: you own the new space. */
export function newShare(relay: string, app: string): Share {
  const k = keygen();
  return { relay: relay.trim(), code: newCode(), app, role: "owner", me: memberId(), key: k.secret, owner: k.key };
}
/** What a QR or a copied link carries: the code reads the data, so only send it to people you share with; changing it takes the owner adding you. */
export const shareText = (c: Share) => PREFIX + JSON.stringify({ relay: c.relay, code: c.code, app: c.app, owner: c.owner });
export function joinShare(text: string): Share {
  let j: { relay?: unknown; code?: unknown; app?: unknown; owner?: unknown } = {};
  try {
    j = text.trim().startsWith(PREFIX) ? JSON.parse(text.trim().slice(PREFIX.length)) : {};
  } catch { /* below */ }
  if ([j.relay, j.code, j.app, j.owner].some((v) => typeof v !== "string" || !v)) throw new Error("That isn't a Utopia share link");
  return { relay: j.relay as string, code: j.code as string, app: j.app as string, owner: j.owner as string, role: "viewer", me: memberId(), key: keygen().secret };
}
/** Your role as the roster says; null until the owner adds this device. */
export const roleOf = (part: Slice, c: Share): Role | null => (c.role === "owner" ? "owner" : part.members?.[c.me]?.key === keyOf(c.key) ? part.members[c.me].role : null);

/** Who an app is shared with, as its screens see it (/$apps/$share): on or not, your role, and each person (a picker's options in `options`). */
export type People = { on: boolean; role: Role; count: number; members: { id: string; name: string; role: Role; me: boolean }[]; options: { label: string; value: string }[] };
export function people(part: Slice, c: Share | null): People {
  if (!c) return { on: false, role: "owner", count: 1, members: [], options: [] };
  const members = Object.entries(part.members ?? {}).map(([id, m]) => ({ id, role: m.role, me: id === c.me, name: m.name?.trim() || (id === c.me ? "You" : `Device ${fingerprint(m.key)}`) }));
  return { on: true, role: roleOf(part, c) ?? "viewer", count: Math.max(1, members.length), members, options: members.map((m) => ({ label: m.name, value: m.name })) };
}

const te = new TextEncoder();
const sig = (secret: string, what: string) => bytesToHex(ed25519.sign(te.encode(what), hexToBytes(secret)));
const holds = (key: unknown, s: unknown, what: string) => { try { return ed25519.verify(hexToBytes(s as string), te.encode(what), hexToBytes(key as string)); } catch { return false; } };
const rosterOf = (m: Members) => `roster:${canon(m)}`;
/** One key the owner and a member both derive from their signing keys. */
const dh = (secret: string, key: string) => sha256(x25519.getSharedSecret(ed25519.utils.toMontgomerySecret(hexToBytes(secret)), ed25519.utils.toMontgomery(hexToBytes(key))));
/** A push, signed for the revision it's written at, so an old signed push can't be replayed later. */
const envelope = (c: Share, s: { id: string }, v: unknown, rev: number) => { const signed = JSON.stringify(v); return { signed, by: c.me, sig: sig(c.key, `${s.id}:${rev}:${signed}`) }; };
/** What was pulled if an owner or editor on the owner-signed roster signed it; else `base`, so the push is ignored. A signed close ends or moves the share. */
function vet(c: Share, s: { id: string }, base: Slice, t: unknown, rev: number): Slice {
  const e = (t ?? {}) as { signed?: string; by?: string; sig?: string };
  let b: Slice;
  try { b = JSON.parse(e.signed!) ?? {}; } catch { return base; }
  const said = `${s.id}:${rev}:${e.signed}`, m = b.members ?? {}, w = Object.hasOwn(m, e.by ?? "") ? m[e.by!] : undefined;
  if (b.closed && holds(c.owner, e.sig, said)) {
    if (b.next?.[c.me]) throw new Moved(open(dh(c.key, c.owner), b.next[c.me]) as string);
    throw new Closed("This share was closed, or you were removed from it");
  }
  return w && can(w.role, "write") && holds(c.owner, b.roster, rosterOf(m)) && holds(w.key, e.sig, said) ? b : base;
}

const url = (relay: string, id: string) => `${relay.replace(/\/$/, "")}/s/${id}`;
type Space = ReturnType<typeof space>;
/** Where devices ask the owner to add them: a space of its own, derived from the code without another slow key stretch. */
const inbox = (s: Space): Space => ({ id: bytesToHex(sha256(new Uint8Array([...s.key, 2]))).slice(0, 32), key: sha256(new Uint8Array([...s.key, 3])) });
const pull = async (relay: string, s: Space) => {
  const got = (await fetch(url(relay, s.id)).then((r) => r.json())) as { rev: number; blob?: string };
  return { rev: got.rev, t: got.blob ? open(s.key, got.blob, s.id, got.rev) : undefined };
};

/**
 * One round for a shared app: pull, merge with this device's slice, push. Owners and editors push; anyone else only pulls and, until
 * added (or with `leave`), asks the owner through the inbox. The owner's round signs the roster (`mine.members` if given: adding
 * someone or changing a role), drops members who left, and returns pending asks. Follows a move to a new code (updating `c.code`);
 * throws Closed when the share is gone.
 */
export async function syncShare(c: Share, base: Slice, mine: Slice, s = space(c.code), seen?: Seen, leave = false): Promise<Slice> {
  try {
    const role = roleOf(base, c), wrap = { open: (t: unknown, rev: number) => vet(c, s, base, t, rev), seal: (v: unknown, rev: number) => envelope(c, s, v, rev) };
    if (role === "owner") {
      const asks = ((await pull(c.relay, inbox(s))).t as Slice | undefined)?.asks ?? {}, members: Members = { ...(mine.members ?? base.members), [c.me]: { role: "owner", key: c.owner, ...(c.name && { name: c.name }) } };
      for (const [k, a] of Object.entries(asks)) if (holds(members[k]?.key, a.leave, `leave:${k}`)) delete members[k];
      const out = (await syncOnce(c.relay, c.code, base, { ...mine, members, roster: sig(c.key, rosterOf(members)) }, s, seen, undefined, wrap)) as Slice;
      return { ...out, asks: pick(asks, (k) => !Object.hasOwn(members, k) && !asks[k].leave) };
    }
    if (role && can(role, "write") && !leave) return (await syncOnce(c.relay, c.code, base, { ...mine, members: base.members, roster: base.roster }, s, seen, undefined, wrap)) as Slice;
    const got = await pull(c.relay, s), out = got.t === undefined ? base : vet(c, s, base, got.t, got.rev);
    if (!roleOf(out, c) || leave) await syncOnce(c.relay, c.code, {}, { asks: { [c.me]: { key: keyOf(c.key), ...(c.name && { name: c.name }), ...(leave && { leave: sig(c.key, `leave:${c.me}`) }) } } }, inbox(s));
    return out;
  } catch (e) {
    if (!(e instanceof Moved)) throw e;
    c.code = e.code;
    return syncShare(c, base, mine, space(c.code), undefined, leave);
  }
}

/** Overwrites a space with a signed {closed: true}: nothing more reaches it, and every device still on it is told. `next` moves the members who stay to a new code. */
export async function close(c: Share, s = space(c.code), next?: { code: string; members: Members }) {
  const to = next && Object.fromEntries(Object.entries(next.members).filter(([k]) => k !== c.me).map(([k, m]) => [k, seal(dh(c.key, m.key), next.code)]));
  for (let tries = 0; tries < 4; tries++) {
    const got = (await fetch(url(c.relay, s.id)).then((r) => r.json())) as { rev: number };
    const blob = seal(s.key, envelope(c, s, { closed: true, ...(to && { next: to }) }, got.rev + 1), s.id, got.rev + 1);
    const put = await fetch(url(c.relay, s.id), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev: got.rev, blob }) });
    if (put.ok) return;
    if (put.status !== 409) throw new Error(`Sync relay said ${put.status}`);
  }
  throw new Error("Sync kept colliding: try again");
}

/** Removes members by moving the share to a new code without them; those who stay follow on their next sync, no new link needed. */
export async function rotate(c: Share, part: Slice, without: string[]): Promise<{ share: Share; base: Slice }> {
  if (!can(c.role, "manage")) throw new Error("Only the owner can remove people");
  const share = { ...c, code: newCode() }, members = pick(part.members, (k) => !without.includes(k));
  const { asks: _, ...base } = await syncShare(share, {}, { ...part, members });
  await close(c, undefined, { code: share.code, members });
  return { share, base };
}
