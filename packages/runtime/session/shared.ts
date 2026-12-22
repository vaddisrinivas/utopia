import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { shaHex } from "@utopia/util/hash";
import { bytesToHex, hexToBytes, randomBytes } from "@noble/curves/utils.js";
import { parseJson } from "@utopia/util/json";
import { UserError } from "@utopia/util/say";
import { sha256 } from "@noble/hashes/sha2.js";
import { fingerprint, keygen, keyOf } from "@utopia/spec/sign";
import { canon } from "@utopia/util/json";
import { mint } from "@utopia/spec/tokens";
import { holds, make, read, sign as sig } from "@utopia/runtime/session/invite";
import { needOf, type Need } from "@utopia/runtime/session/carrier";
import { can, left, type Members, type Role } from "./session";
import * as crdt from "@utopia/runtime/session/crdt";
import { newCode, open, seal, space, syncCrdt, wholeIo, type Wrap } from "@utopia/runtime/session/sync";
import { netFetch } from "@utopia/net/fetch";
import { isNostr, nostrIo } from "./nostrPort";
import type { z } from "zod";
import type { recordRoles } from "../../../contracts/schemas";
const fetch = netFetch("sync", { gate: "relays" });

/**
 * Live shared data (docs/roadmap/design/shared-data.md): one app's data shared between people through its own share code on the
 * encrypted relay. The space holds a slice, a library snapshot with just that app plus its members, so mergeSnapshots merges it as is.
 * Roles (P32): the code only reads. Every push is signed by the device that wrote it, and every device ignores a push unless its signer
 * is an owner or editor on the member list (the roster), which the owner signs with the key pinned in the link. A device that joins asks
 * the owner through the space's inbox; the owner adds its key as editor or viewer. Removing someone moves the share to a new code and
 * closes the old space with that code sealed to each member who stays (x25519 from their signing keys), so no new link is needed.
 */
/** This device's membership: where, the code (it reads), which app, its role, its random member id, its signing key and the owner's public key; `name` is what the others see. Kept as a secret. */
export type Share = { relay: string; code: string; app: string; role: Role; me: string; key: string; owner: string; name?: string; /** the invite this device joined by (its owner counts uses) */ inv?: string };
/** Devices asking the owner to add them (with the name they go by), or saying (signed) that they left. */
export type Asks = Record<string, { key: string; leave?: string; name?: string; inv?: string }>;
type Lib = { order?: string[]; apps?: Record<string, unknown>; data?: Record<string, unknown>; signers?: Record<string, string> };
export type Slice = Lib & { members?: Members; roster?: string; closed?: true; next?: Record<string, string>; asks?: Asks; /** requests recipients made on the owner's records (K18, WR6): read from the same inbox as asks, handed to the owner's Requests list */ requests?: Record<string, unknown>; conflicts?: crdt.Conflict[]; /** per-record roles for this app's rows (ADR 0088), checked on this device's push */ rules?: RecordRoles[] }; // `conflicts`: clashes this round found, for the library to keep (ADR 0022)
type Seen = Parameters<typeof syncCrdt>[3];

/** The share closed, or you were removed (the code rotated without you). */
export class Closed extends Error {}
/** The owner removed someone else: the share moved to `code`, sealed to you. */
class Moved extends Error { constructor(readonly code: string, readonly owner?: string, readonly members?: Members) { super("moved"); } }

const pick = <T>(o: Record<string, T> | undefined, f: (k: string) => boolean) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => f(k)));
const ofApp = (id: string) => (k: string) => k === id || k.startsWith(`${id}/`); // "app" and its "app/list/id" markers

/** One app's part of a library snapshot. */
export function slice(s: Lib, id: string): Slice {
  const f = ofApp(id);
  return { order: [id], apps: pick(s.apps, f), data: pick(s.data, f), signers: pick(s.signers, f) };
}
/** The whole library with that app's part replaced by a merged slice. An empty slice (a fresh space) changes nothing. */
export function within<T extends Lib>(s: T, id: string, part: Slice): T {
  if (!part.apps?.[id]) return s;
  const d = part.data?.[id];
  return {
    ...s, order: s.order?.includes(id) ? s.order : [id, ...(s.order ?? [])], apps: { ...s.apps, [id]: part.apps[id] },
    data: d === undefined ? pick(s.data, (k) => k !== id) : { ...s.data, [id]: d }, signers: { ...pick(s.signers, (k) => k !== id), ...part.signers },
  };
}

const memberId = () => bytesToHex(randomBytes(8));
/** The https form for QR and Copy link: the secret stays in the fragment, which is never sent; `/open` receives it. */
export const shareLink = (c: Share, domain: string) => `https://${domain}/open#${shareText(c)}`;
/** Where a share lives when nobody typed a relay: the public Nostr relays (sealed ciphertext only, ADR 0003). Typing a relay URL still wins. */
export const DEFAULT_RELAY = "nostr";
/** Start sharing an app: you own the new space. A blank relay means DEFAULT_RELAY, so sharing needs no setup. */
export function newShare(relay: string, app: string): Share {
  const k = keygen();
  return { relay: relay.trim() || DEFAULT_RELAY, code: newCode(), app, role: "owner", me: memberId(), key: k.secret, owner: k.key };
}
/** The session a share is: the owner and the code it lives on (a new code, after someone is removed, is a new session, so old passes stop). */
export const sessionId = (c: Pick<Share, "owner" | "code">) => `${c.owner}.${c.code}`;
/** What a QR or a copied link carries (ADR 0044): the one invite, signed by this device and sealed with its code. It reads the data through the code it holds, so only send it to people you share with; changing it takes the owner adding you. */
export const shareText = (c: Share, need: Need = needOf("list")) => make({ secret: c.key, session: sessionId(c), app: c.app, role: "viewer", transport: need, relay: c.relay, ...(c.name && { name: c.name }), ttl: 24 * 36e5 }).text;
/** Joins from an invite, or an old `utopia-share:` link: a viewer until the owner adds this device. */
export function joinShare(text: string): Share {
  const i = read(text), [owner, ...code] = i.session.split(".");
  if (i.transport !== needOf("list")) throw new UserError("That is a live-play invite, not an app share");
  if (!i.relay) throw new UserError("This invite has no relay: ask the sender to set one in People");
  if (!owner || !code.length) throw new UserError("That isn't a Utopia share link: the invite is damaged");
  return { relay: i.relay, code: code.join("."), app: i.app, owner, role: "viewer", me: memberId(), key: keygen().secret, ...(!i.legacy && { inv: i.id }) };
}
// ---- guests (ADR 0047): approval turns an invite into a pass: a token for the guest's own key, for this app and session, with what its role may run, for a day.
const capsOf = (role: Role, app: string) => (can(role, "write") ? [`${app}.*`] : [`${app}.view`]);
const passInfo = (key: Uint8Array, sealed?: string): { exp: number; cap: string } => { try { const t = JSON.parse(open(key, sealed!) as string) as { exp: number; att: { with: string }[] }; return { exp: t.exp, cap: t.att[0].with }; } catch { return { exp: 0, cap: "" }; } };
/** The roster with a pass for each guest who has none, whose role changed, or whose pass ends within six hours: signed with `signer` (a device key of the owner's; its public half must be among the roots), sealed to the guest's key so no other member can read it. */
export function passes(c: Share, members: Members, signer: string, now = Date.now()): Members {
  const out: Members = { ...members };
  for (const [id, m] of Object.entries(members)) {
    if (m.role === "owner") continue;
    const k = dh(c.key, m.key), had = passInfo(k, m.pass), caps = capsOf(m.role, c.app);
    if (had.exp - now > 6 * 36e5 && had.cap === caps[0]) continue;
    out[id] = { ...m, pass: seal(k, mint({ secret: signer, to: m.key, caps, scope: { app: c.app, session: sessionId(c) }, now })) };
  }
  return out;
}
/** This device's pass as a guest (the token text to give `run`), once the owner has let it in; null before that. */
export function passOf(part: Slice, c: Share): string | null {
  const sealed = part.members?.[c.me]?.pass;
  try { return sealed ? (open(dh(c.key, c.owner), sealed) as string) : null; } catch { return null; }
}
/** Your role as the roster says; null until the owner adds this device. */
export const roleOf = (part: Slice, c: Share): Role | null => (c.role === "owner" ? "owner" : part.members?.[c.me]?.key === keyOf(c.key) ? (part.members[c.me].role === "owner" ? "editor" : part.members[c.me].role) : null); // a stale roster naming this device owner after a hand-over only makes it an editor

/** Who an app is shared with, as its screens see it (/$apps/$share): on or not, your role, and each person (a picker's options in `options`). */
export type People = { on: boolean; role: Role; count: number; members: { id: string; name: string; role: Role; me: boolean }[]; options: { label: string; value: string }[] };
export function people(part: Slice, c: Share | null): People {
  if (!c) return { on: false, role: "owner", count: 1, members: [], options: [] };
  const members = Object.entries(part.members ?? {}).map(([id, m]) => ({ id, role: m.role, me: id === c.me, name: m.name?.trim() || (id === c.me ? "You" : `Device ${fingerprint(m.key)}`) }));
  return { on: true, role: roleOf(part, c) ?? "viewer", count: Math.max(1, members.length), members, options: members.map((m) => ({ label: m.name, value: m.name })) };
}

const rosterOf = (m: Members) => `roster:${canon(m)}`;
/** One key the owner and a member both derive from their signing keys. */
const dh = (secret: string, key: string) => sha256(x25519.getSharedSecret(ed25519.utils.toMontgomerySecret(hexToBytes(secret)), ed25519.utils.toMontgomery(hexToBytes(key))));
/** A push, signed for the revision it's written at, so an old signed push can't be replayed later. */
const envelope = (c: Share, s: { id: string }, v: unknown, rev: number) => { const signed = JSON.stringify(v); return { signed, by: c.me, sig: sig(c.key, `${s.id}:${rev}:${signed}`) }; };
/** What was pulled if an owner or editor on the owner-signed roster signed it (its members, roster and content); else nothing, so the push is ignored. A signed close ends or moves the share. */
function vet(c: Share, s: { id: string }, t: unknown, rev: number): Slice & { crdt?: unknown } | undefined {
  const e = (t ?? {}) as { signed?: string; by?: string; sig?: string };
  let b: Slice & { crdt?: unknown };
  try { b = JSON.parse(e.signed!) ?? {}; } catch { return undefined; }
  const said = `${s.id}:${rev}:${e.signed}`, m = b.members ?? {}, w = Object.hasOwn(m, e.by ?? "") ? m[e.by!] : undefined;
  if (b.closed && holds(c.owner, e.sig, said)) {
    if (b.next?.[c.me]) { const [code, owner, members] = (open(dh(c.key, c.owner), b.next[c.me]) as string).split("\n"); throw new Moved(code, owner, members ? parseJson<Members>(members) : undefined); }
    throw new Closed("This share was closed, or you were removed from it");
  }
  return w && can(w.role, "write") && holds(c.owner, b.roster, rosterOf(m)) && holds(w.key, e.sig, said) ? b : undefined;
}

const url = (relay: string, id: string) => `${relay.replace(/\/$/, "")}/s/${id}`;
type Space = ReturnType<typeof space>;
/** Where devices ask the owner to add them: a space of its own, derived from the code without another slow key stretch. */
const inbox = (s: Space): Space => ({ id: shaHex(new Uint8Array([...s.key, 2]), 32), key: sha256(new Uint8Array([...s.key, 3])) });
/** The public Nostr relays ("nostr", "nostr:wss://…") are not an HTTP base URL: they have their own transport. */
const nostrOf = (relay: string, s: Space) => (isNostr(relay) ? nostrIo(relay, s) : undefined);
const pull = async (relay: string, s: Space) => {
  const n = nostrOf(relay, s), got = n ? await n.get() : ((await fetch(url(relay, s.id)).then((r) => r.json())) as { rev: number; blob?: string });
  return { rev: got.rev, t: got.blob ? open(s.key, got.blob, s.id, got.rev) : undefined };
};
/** What a store holds, with the vetted roster: the slice. */
const slicing = (store: ReturnType<typeof crdt.load>, b?: Slice, more: crdt.Conflict[] = []) => ({ ...(crdt.snapshot(store) as Slice), conflicts: [...crdt.open(store), ...more], ...(b?.members && { members: b.members }), ...(b?.roster && { roster: b.roster }) }) as Slice;

/**
 * One round for a shared app: pull, merge with this device's slice, push. Owners and editors push; anyone else only pulls and, until
 * added (or with `leave`), asks the owner through the inbox. The owner's round signs the roster (`mine.members` if given: adding
 * someone or changing a role), drops members who left, and returns pending asks. Follows a move to a new code (updating `c.code`);
 * throws Closed when the share is gone.
 */
export async function syncShare(c: Share, base: Slice, mine: Slice, s = space(c.code), seen?: Seen, leave = false): Promise<Slice> {
  try {
    const role = roleOf(base, c), store = crdt.seed(lib(base)), held = enforce(c, base, mine);
    mine = held.mine;
    let got: ReturnType<typeof vet>, out = { members: base.members, roster: base.roster } as Slice; // what the roster says now: the vetted push's, or the one we had
    const round = async (members: Members | undefined, roster: string | undefined) => {
      out = { members, roster };
      const wrap: Wrap = {
        open: (t, rev) => ((got = vet(c, s, t, rev)), got?.members && (out = { members: got.members, roster: got.roster }), got ? content(got) : {}),
        seal: (w, rev) => envelope(c, s, { ...(w as object), members, roster }, rev),
        stale: () => JSON.stringify([got?.members, got?.roster]) !== JSON.stringify([members, roster]), // a new roster is published though the content is the same
      };
      crdt.edit(store, lib(base), lib(mine));
      await syncCrdt(nostrOf(c.relay, s) ?? c.relay, s, store, seen, wrap);
    };
    if (role === "owner") {
      const box = await inboxOf(c, s), asks = (box.asks ?? {}) as Asks, members: Members = { ...demoted(mine.members ?? base.members, c.me), [c.me]: { role: "owner", key: c.owner, ...(c.name && { name: c.name }) } };
      for (const [k, a] of Object.entries(asks)) if (holds(members[k]?.key, a.leave, `leave:${k}`)) delete members[k];
      await round(members, sig(c.key, rosterOf(members)));
      return { ...slicing(store, out, held.conflicts), members, roster: sig(c.key, rosterOf(members)), asks: pick(asks, (k) => !Object.hasOwn(members, k) && !asks[k].leave), ...(box.requests && { requests: box.requests }) };
    }
    if (role && can(role, "write")) { // leaving too: an editor hands in the last edits before asking out, so nothing made here is left only on one device
      await round(base.members, base.roster);
      if (!leave) return slicing(store, out, held.conflicts);
    }
    const pulled = await pull(c.relay, s), v = pulled.t === undefined ? undefined : vet(c, s, pulled.t, pulled.rev);
    if (v) crdt.take(store, content(v));
    const result = v ? slicing(store, v) : base;
    if (!roleOf(result, c) || leave) await postAsk(c, s, { key: keyOf(c.key), ...(c.name && { name: c.name }), ...(c.inv && { inv: c.inv }), ...(leave && { leave: sig(c.key, `leave:${c.me}`) }) });
    return result;
  } catch (e) {
    if (!(e instanceof Moved)) throw e;
    c.code = e.code;
    if (e.owner) Object.assign(c, { owner: e.owner, role: e.owner === keyOf(c.key) ? "owner" : c.role === "owner" ? "editor" : c.role }); // a hand-over (handOver): the signed close names the new owner
    return syncShare(c, e.owner && e.members && c.role === "owner" ? { ...base, members: e.members } : base, mine, space(c.code), undefined, leave); // the new owner signs the roster the old owner handed over
  }
}
/** What a vetted push brings: its content, or (an older Utopia's push) its snapshot fields. */
const content = (b: Slice & { crdt?: unknown }) => (b.crdt ? { crdt: b.crdt } : lib(b));
const lib = (s: Slice): Lib => ({ order: s.order, apps: s.apps, data: s.data, signers: s.signers });
/** What is in the owner's inbox: asks to join and requests for changes. */
async function inboxOf(c: Share, s: Space) {
  const store = crdt.load(), { t } = await pull(c.relay, inbox(s));
  if (t) crdt.take(store, t);
  return crdt.snapshot(store) as Slice;
}
/** Puts this device's ask in the owner's inbox: the other devices' asks there are kept (cells merge). */
async function postAsk(c: Share, s: Space, ask: Asks[string]) {
  const store = crdt.load();
  crdt.edit(store, { asks: {} }, { asks: { [c.me]: ask } }); // (an empty base would only fill gaps)
  await syncCrdt(nostrOf(c.relay, inbox(s)) ?? wholeIo(c.relay, inbox(s).id), inbox(s), store); // the owner reads it as one blob (asked)
}

/** A recipient's request for a change, posted to the owner's inbox on the share's own relay (no new server); the owner's next round returns it in `Slice.requests`. The same id twice is one request. */
export async function sendRequest(c: Share, req: { id: string }, s = space(c.code)) {
  const store = crdt.load();
  crdt.edit(store, { requests: {} }, { requests: { [req.id]: req } });
  await syncCrdt(nostrOf(c.relay, inbox(s)) ?? wholeIo(c.relay, inbox(s).id), inbox(s), store);
}

/** Overwrites a space with a signed {closed: true}: nothing more reaches it, and every device still on it is told. `next` moves the members who stay to a new code. */
export async function close(c: Share, s = space(c.code), next?: { code: string; members: Members; owner?: string }) {
  const to = next && Object.fromEntries(Object.entries(next.members).filter(([k]) => k !== c.me).map(([k, m]) => [k, seal(dh(c.key, m.key), next.owner ? `${next.code}\n${next.owner}\n${JSON.stringify(next.members)}` : next.code)]));
  for (let tries = 0; tries < 4; tries++) {
    const n = nostrOf(c.relay, s), got = n ? await n.get() : ((await fetch(url(c.relay, s.id)).then((r) => r.json())) as { rev: number });
    const blob = seal(s.key, envelope(c, s, { closed: true, ...(to && { next: to }) }, got.rev + 1), s.id, got.rev + 1);
    if (n) { if (await n.put(got.rev, blob)) return; continue; }
    const put = await fetch(url(c.relay, s.id), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev: got.rev, blob }) });
    if (put.ok) return;
    if (put.status !== 409) throw new Error(`Sync relay said ${put.status}`);
  }
  throw new Error("Sync kept colliding: try again");
}

const demoted = (m: Members | undefined, keep: string): Members => Object.fromEntries(Object.entries(m ?? {}).map(([k, v]) => [k, k !== keep && v.role === "owner" ? { ...v, role: "editor" as const } : v]));
/** Owner hands the share to member `to` (it must be on the roster): the share moves to a new code that member owns, and every member, that one included, follows from the signed close. This device stays on as an editor; the new owner's next round signs the roster and pushes. */
export async function handOver(c: Share, part: Slice, to: string): Promise<Share> {
  if (!can(c.role, "manage")) throw new UserError("Only the owner can hand this share over");
  const next = part.members?.[to];
  if (!next || to === c.me) throw new UserError("Pick another person who is on this share");
  const code = newCode(), members = { ...part.members, [c.me]: { ...part.members?.[c.me], role: "editor" as const, key: keyOf(c.key) } };
  await close(c, undefined, { code, members, owner: next.key });
  return { ...c, code, owner: next.key, role: "editor" };
}

/** Removes members by moving the share to a new code without them; those who stay follow on their next sync, no new link needed. */
export async function rotate(c: Share, part: Slice, without: string[]): Promise<{ share: Share; base: Slice }> {
  if (!can(c.role, "manage")) throw new Error("Only the owner can remove people");
  const share = { ...c, code: newCode() }, members = without.reduce((m, k) => left(m, k), part.members ?? {});
  const { asks: _, ...base } = await syncShare(share, {}, { ...part, members });
  await close(c, undefined, { code: share.code, members });
  return { share, base };
}

// ---- per-record roles (ADR 0088, contract data.record-roles): checked when a change merges in.
export type RecordRoles = z.infer<typeof recordRoles>;
type Rows = Record<string, Record<string, unknown>>;
/** The role one member has on one row: the rule's owner is always owner; unlisted members get the rule's default (none = may not edit). */
export const rowRole = (r: RecordRoles, key: string): Role | "none" => (key === r.owner ? "owner" : (r.roles[key] ?? r.default ?? "editor"));
/** Whether `key` may edit (`delete`: remove) the row: editors edit, only owners delete. */
export const rowCan = (r: RecordRoles, key: string, act: "edit" | "delete") => { const x = rowRole(r, key); return act === "delete" ? x === "owner" : x === "owner" || x === "editor"; };
/**
 * `after` (one app's tables, `{table: {rowId: value}}`) as signed by `by`, with every change a row's roles refuse put back to `before`.
 * Each refusal is returned as a conflict (the refused version is `other`, a refused delete is `gone`), so it is kept, never dropped.
 */
export function guardRows(before: Rows, after: Rows, rules: RecordRoles[], by: string, at = Date.now()): { rows: Rows; conflicts: crdt.Conflict[] } {
  const rows: Rows = Object.fromEntries(Object.entries(after).map(([t, v]) => [t, { ...v }])), conflicts: crdt.Conflict[] = [];
  for (const r of rules) {
    const was = before[r.table]?.[r.row], now = after[r.table]?.[r.row];
    if (JSON.stringify(was) === JSON.stringify(now)) continue;
    const gone = now === undefined;
    if (rowCan(r, by, gone ? "delete" : "edit")) continue;
    if (was === undefined) delete (rows[r.table] ??= {})[r.row]; else (rows[r.table] ??= {})[r.row] = was;
    conflicts.push({ app: r.app, path: `${r.table}/${r.row}`, other: (gone ? null : now) as crdt.Conflict["other"], at, by, ...(gone && { gone: true }), keep: (was ?? null) as crdt.Conflict["other"], keepGone: was === undefined });
  }
  return { rows, conflicts };
}

/** One app's rows as `{table: {rowId: value}}`: a list of `{id}` objects becomes a map, anything else is left out (no per-row rules apply). */
const rowsOf = (d: unknown): Rows => Object.fromEntries(Object.entries((d ?? {}) as Record<string, unknown>).flatMap(([t, v]) => Array.isArray(v) && v.every((x) => x && typeof x === "object" && "id" in x) ? [[t, Object.fromEntries(v.map((x) => [String((x as { id: unknown }).id), x]))]] : []));
/** Puts the guarded rows back into the app's data: lists keep their shape, order and any rows the rules did not touch. */
const rowsBack = (d: Record<string, unknown>, rows: Rows, was: Rows) => Object.fromEntries(Object.entries(d).map(([t, v]) => {
  if (!rows[t] || !Array.isArray(v)) return [t, v];
  const have = new Set((v as { id: unknown }[]).map((x) => String(x.id))), keep = (v as { id: unknown }[]).map((x) => rows[t][String(x.id)] ?? x).filter((x) => rows[t][String((x as { id: unknown }).id)] !== undefined);
  return [t, [...keep, ...Object.keys(rows[t]).filter((k) => !have.has(k) && was[t]?.[k] !== undefined).map((k) => rows[t][k])]];
}));
/** What this device pushes, with each change the app's per-record roles refuse put back (the refusal comes back as a conflict, never dropped). */
function enforce(c: Share, base: Slice, mine: Slice): { mine: Slice; conflicts: crdt.Conflict[] } {
  const rules = (mine.rules ?? base.rules)?.filter((r) => r.app === c.app), d = mine.data?.[c.app];
  if (!rules?.length || !d || typeof d !== "object") return { mine, conflicts: [] };
  const was = rowsOf(base.data?.[c.app]), { rows, conflicts } = guardRows(was, rowsOf(d), rules, c.me);
  return { mine: { ...mine, data: { ...mine.data, [c.app]: rowsBack(d as Record<string, unknown>, rows, was) } }, conflicts };
}
