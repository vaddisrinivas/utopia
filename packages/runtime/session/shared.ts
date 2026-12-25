import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { shaHex } from "@utopia/util/hash";
import { bytesToHex, hexToBytes, randomBytes } from "@noble/curves/utils.js";
import { canon, parseJson } from "@utopia/util/json";
import { UserError } from "@utopia/util/say";
import { sha256 } from "@noble/hashes/sha2.js";
import { fingerprint, keygen, keyOf } from "@utopia/spec/sign";
import { mint } from "@utopia/spec/tokens";
import { holds, make, read, sign as sig } from "@utopia/runtime/session/invite";
import { needOf, type Need } from "@utopia/runtime/session/carrier";
import { can, type Members, type Role } from "./session";
import { certain, countUnsent, dueOrder, followed, leadsAway, lostWriting, mustMoveOn, noticeCounts, peopleAfter, staying, stillOpen, waiting } from "./shareRules";
import * as crdt from "@utopia/runtime/session/crdt";
import { partsOf, screenOf } from "@utopia/runtime/session/forms";
import { newCode, open, seal, httpIo, latePush, space as derive, syncCrdt, wholeIo, type Wrap } from "@utopia/runtime/session/sync";
import { netFetch } from "@utopia/net/fetch";
import { log } from "@utopia/net/log";
import { isNostr, nostrIo } from "./nostrPort";
const fetch = netFetch("sync", { gate: "relays" });
const spaces = new Map<string, ReturnType<typeof derive>>();
/** A code's space; kept, as the key takes long to derive and a round may ask for several. */
export const space = (code: string) => spaces.get(code) ?? spaces.set(code, derive(code)).get(code)!;

/**
 * Live shared data (docs/roadmap/design/shared-data.md): one app's data shared between people through its own share code on the
 * encrypted relay. The space holds a slice, a library snapshot with just that app plus its members, so mergeSnapshots merges it as is.
 * Roles (P32): the code only reads. Every push is signed by the device that wrote it, and every device ignores a push unless its signer
 * is an owner or editor on the member list (the roster), which the owner signs with the key pinned in the link. A device that joins asks
 * the owner through the space's inbox; the owner adds its key as editor or viewer. Removing someone moves the share to a new code and
 * closes the old space with that code sealed to each member who stays (x25519 from their signing keys), so no new link is needed. The new code is
 * computed from the owner's key, who stays and the old code (ADR 0167), so one that was cut off ends on the same one; of two of the
 * owner's devices, the first to close the old space decides, and the other follows, or moves once more if somebody it removed was handed that code.
 * The member list only moves forward (ADR 0116): each change is numbered and signed, a device keeps the highest it has seen, and the
 * owner also leaves it in a space only the owner and that one member can address, which the member reads before anything else.
 */
/** This device's membership: where, the code (it reads), which app, its role, its random member id, its signing key and the owner's public key; `name` is what the others see. Kept as a secret. */
export type Share = { relay: string; code: string; app: string; role: Role; me: string; key: string; owner: string; name?: string; /** the invite this device joined by (its owner counts uses) */ inv?: string;
  /** 2: made or moved by 2.8.8 or later. The owner's share without it waits for "Move now" */ v?: 2; /** the owner said "Move now": every round goes on with it until it is done */ moving?: true;
  /** asked to join and not let in yet: the code of the invite's own space. `code` is empty until then */ ask?: string; /** nobody looks there after that */ askUntil?: number; /** what its request says of this device */ from?: From; /** the owner's live invites: where people ask */ invites?: Invited[];
  /** the owner, for an hour after a move: the space it left, who was in it, and who had to go */ prev?: { code: string; members: Members; without: string[]; until: number };
  /** the owner: orders to managed devices that no answer has come to yet */ open?: Open[];
  /** a member: the highest number of a word from the owner it has read */ no?: number;
  /** someone took the share over: what is known of both sides (shareVoices.ts) */ was?: Was; /** two words stand against each other: nothing is sent or taken until this person chose */ both?: Choice; /** the keys of those this person didn't go with */ refused?: string[] };
/** The owner before: its key, the number of its last list when the share was taken over, and who else could have taken it. */
export type Was = { owner: string; code: string; n: number; by: string; heirs: Members };
/** Somebody who says the share is theirs now. `heir`: a device of the owner's own, else the stand-in. */
export type Choice = { by: string; key: string; name?: string; code: string; at: number; n: number; heir: boolean; heirs: Members; /** not a take-over: this person's own removed device handed the share to them */ handed?: true };
export type Open = { member: string; key: string; order: string; since: number; /** last looked for an answer */ asked?: number };
export type Invited = { id: string; code: string; until: number; /** what the link carries, to show it again */ text: string };
/** Devices asking the owner to add them (with the name they go by), or saying (signed) that they left. */
/** Which device asks, by a mark made for this one share that says nothing elsewhere, and since when by its clock: of one device only the newest request counts (shareRules.ts `waiting`). */
export type From = { dev: string; at: number };
export type Asks = Record<string, { key: string; leave?: string; name?: string; inv?: string; from?: From; /** a managed device's report (ADR 0172), sealed for the owner */ report?: string; /** in an invite's own place: the ask itself, sealed for the owner */ box?: string }>;
export type Lib = { order?: string[]; apps?: Record<string, unknown>; data?: Record<string, unknown>; signers?: Record<string, string> };
export type Slice = Lib & { members?: Members; /** the unnumbered signature of a list made before 2.8.8: only read */ roster?: string; head?: Head; closed?: true; next?: Record<string, string>; asks?: Asks; /** requests recipients made on the owner's records (K18, WR6): read from the same inbox as asks, handed to the owner's Requests list */ requests?: Record<string, unknown>; /** the owner's: what managed devices reported, by member */ reports?: Record<string, string>; /** the owner's: answers to orders, by order */ answers?: Record<string, { from: string; text: string }>;
  /** how many changes made here will never be sent, as this device may no longer edit */ dropped?: number; /** the share with those on top */ over?: Lib; /** this person may edit again: of those, what the share lacks. `over` holds it, and a person is asked first */ asked?: crdt.Conflict[]; /** it isn't certain yet that this device may no longer edit */ doubt?: true; /** nothing came that may be put over what is here: the changes made here wait */ waits?: true; /** the share's place holds nothing of this share */ nothing?: true; conflicts?: crdt.Conflict[]; /** the same with every cell's stamp: what this device's own store holds of the app (on the way in), or what the share holds (on the way out) */ cells?: () => crdt.Content | undefined; /** when this person last changed a cell, if that is known */ typed?: (row: unknown[], cell: string) => number | undefined; /** those of the share that somebody answered */ settled?: crdt.Conflict[]; }; // `conflicts`: clashes this round found, for the library to keep (ADR 0022); on the way in, those answered here
type Seen = NonNullable<Parameters<typeof syncCrdt>[3]> & { /** what a round sent whose answer never came: kept until one has ended */ out?: { get(): unknown; set(content: unknown): void } };

/** The number of an owner-signed member list: `n` only goes up, `prev` is the signature of the list before it. */
export type Head = { n: number; prev: string; sig: string };
type List = { members: Members; roster?: string; head?: Head };

/** The share was handed on, and somebody else took it over: this person is asked before anything goes there. */
export class Asked extends Error { constructor() { super("asked"); } }
/** The share closed, or (`removed`) you were taken out: it went on without you. */
export class Closed extends Error { constructor(m: string, readonly removed = false) { super(m); } }
/** The share moved to `code`, sealed to you. */
export class Moved extends Error { constructor(readonly code: string, readonly owner?: string, readonly members?: Members, readonly head?: Head) { super("moved"); } }
/** A share an older Utopia made, on its owner's device: it moves to a new code after a yes, and rests until then (ADR 0167). */
export class ToMove extends UserError { constructor(/** the people in it, as this device knows them now */ readonly members?: Members) { super("This share is paused. Go to Settings, Workspaces to move it"); } }

const pick = <T>(o: Record<string, T> | undefined, f: (k: string) => boolean) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => f(k)));
const ofApp = (id: string) => (k: string) => k === id || k.startsWith(`${id}/`); // "app" and its "app/list/id" markers

/** One app's part of a library snapshot. */
export function slice(s: Lib, id: string): Slice {
  const f = ofApp(id);
  return { order: [id], apps: pick(s.apps, f), data: offScreen(pick(s.data, f), id, s.apps?.[id]), signers: pick(s.signers, f) };
}
/** An app's data without this device's screen (half-typed text in any of the forms of `pkg`, the view, best scores): nobody else gets it. */
export const offScreen = <T extends Record<string, unknown>>(data: T, id: string, pkg: unknown): T => (data[id] && typeof data[id] === "object" ? { ...data, [id]: crdt.onMyScreen(data[id], undefined, screenOf(pkg)) } : data);
/** Another copy of an app's data with this device's screen. A form over an entry somebody deleted becomes a new entry (crdt.ts). */
const landed = <T>(theirs: T, mine: unknown, pkg: unknown): T => crdt.keepScreens({ a: crdt.onMyScreen(theirs, mine, screenOf(pkg)) }, { a: mine }, () => partsOf(pkg)).a;
/** The whole library with that app's part replaced by a merged slice. An empty slice (a fresh space) changes nothing. */
export function within<T extends Lib>(s: T, id: string, part: Slice): T {
  if (!part.apps?.[id]) return s;
  const d = part.data?.[id] && landed(part.data[id], s.data?.[id], part.apps[id]);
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
  return { relay: relay.trim() || DEFAULT_RELAY, code: newCode(), app, role: "owner", me: memberId(), key: k.secret, owner: k.key, v: 2 };
}
/** The session a share is: the owner and the code it lives on (a new code, after someone is removed, is a new session, so old passes stop). */
export const sessionId = (c: Pick<Share, "owner" | "code">) => `${c.owner}.${c.code}`;
/** What a QR or a copied link carries (ADR 0044): the one invite, signed by this device and sealed with its code. It reads the data through the code it holds, so only send it to people you share with; changing it takes the owner adding you. */
export const shareText = (c: Share, need: Need = needOf("list")) => make({ secret: c.key, session: sessionId(c), app: c.app, role: "viewer", transport: need, relay: c.relay, ...(c.name && { name: c.name }), ttl: 24 * 36e5 }).text;
/** An invite that only lets someone ask: it names the owner and a space of its own, never the share's code. The owner's device looks there until `until`. */
export function askInvite(c: Share, now = Date.now(), ttl = 24 * 36e5): { invited: Invited; text: string } {
  const code = newCode(), { invite, text } = make({ v: 2, secret: c.key, session: `${c.owner}.${code}`, app: c.app, role: "viewer", transport: needOf("list"), relay: c.relay, now, ttl, ...(c.name && { name: c.name }) });
  return { invited: { id: invite.id, code, until: invite.exp, text }, text };
}
/** The owner who signed this invite, or "" when somebody else made it. */
export const signedByOwner = (text: string): string => { const i = read(text); return i.from && i.session.split(".")[0] === i.from ? i.from : ""; };
/** Joins from an invite: a viewer until the owner adds this device. */
export function joinShare(text: string): Share {
  const i = read(text), [owner, ...code] = i.session.split(".");
  if (i.transport !== needOf("list")) throw new UserError("That is a live-play invite, not an app share");
  if (!i.relay) throw new UserError("This invite has no relay: ask the sender to set one in People");
  if (!owner || !code.length) throw new UserError("That isn't a Utopia share link: the invite is damaged");
  const c: Share = { relay: i.relay, code: code.join("."), app: i.app, owner, role: "viewer", me: memberId(), key: keygen().secret, inv: i.id };
  return i.v === 2 ? { ...c, code: "", ask: c.code, askUntil: i.exp } : c;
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
export const dh = (secret: string, key: string) => sha256(x25519.getSharedSecret(ed25519.utils.toMontgomerySecret(hexToBytes(secret)), ed25519.utils.toMontgomery(hexToBytes(key))));
const headText = (n: number, prev: string, m: Members) => `head:v1:${n}:${prev}:${canon(m)}`;
/** The list after `last`, signed. The number is never below the clock, so a device that lost its own count still signs a later one. */
const numbered = (key: string, members: Members, last?: Head): List => {
  const n = Math.max((last?.n ?? 0) + 1, Date.now()), prev = last?.sig ?? "";
  return { members, head: { n, prev, sig: sig(key, headText(n, prev, members)) } };
};
/** The list a push or notice carries, if the owner signed it (one from before 2.8.8 may have no number). */
export function listOf(owner: string, b: Partial<List>): List | undefined {
  const members = b.members ?? {};
  return (b.head ? holds(owner, b.head.sig, headText(b.head.n, b.head.prev, members)) : holds(owner, b.roster, rosterOf(members))) ? { members, roster: b.roster, head: b.head } : undefined;
}
/** Forward only: a list replaces the held one when its number is higher; one without a number replaces none. */
const newer = (held?: List, got?: List) => (got && (!held || (got.head?.n ?? 0) > (held.head?.n ?? 0)) ? got : held);
/**
 * The list that counts for a push that came with the list `got`, and the one that says whether its writer might. Lists from before 2.8.8 have no
 * number, and a member writes back whichever it last knew: people come from the held one, unless the owner's own device wrote `got` there, which
 * is as new or newer. What a member wrote under such a list stays in the share, also when the held one doesn't name them.
 */
const judged = (held: List | undefined, got: List | undefined, by = ""): { list?: List; writers?: List } => {
  if (!got || got.head || held?.head) { const list = newer(held, got); return { list, writers: list }; }
  return { list: held && got.members[by]?.role !== "owner" ? held : got, writers: got };
};
export const heldBy = (s: Slice): List | undefined => (s.members ? { members: s.members, roster: s.roster, head: s.head } : undefined);
/** A push, signed for the revision it's written at, so an old signed push can't be replayed later. */
const envelope = (c: Share, s: { id: string }, v: unknown, rev: number) => { const signed = JSON.stringify(v); return { signed, by: c.me, sig: sig(c.key, `${s.id}:${rev}:${signed}`) }; };
/**
 * What was pulled, under the newest member list known (the held one, or the push's own if the owner gave it a higher number), if that list
 * makes its signer an owner or editor; else nothing, so the push is ignored. `carried` is the list as the push had it. A signed close ends or moves the share.
 */
function vet(c: Share, s: { id: string }, t: unknown, rev: number, held?: List): (Slice & { crdt?: unknown; by: string; carried: string }) | undefined {
  const e = (t ?? {}) as { signed?: string; by?: string; sig?: string };
  let b: Slice & { crdt?: unknown };
  try { b = JSON.parse(e.signed!) ?? {}; } catch { return undefined; }
  const said = `${s.id}:${rev}:${e.signed}`;
  if (b.closed && holds(c.owner, e.sig, said)) {
    if (b.next?.[c.me]) {
      const [code, owner, members, head] = (open(dh(c.key, c.owner), b.next[c.me]) as string).split("\n");
      throw new Moved(code, owner, members ? parseJson<Members>(members) : undefined, head ? parseJson<Head>(head) : undefined);
    }
    throw new Closed("This share was closed, or you were removed from it", !!b.next);
  }
  const { list, writers } = judged(held, listOf(c.owner, b), e.by), w = writers && Object.hasOwn(writers.members, e.by ?? "") ? writers.members[e.by!] : undefined;
  return w && can(w.role, "write") && holds(w.key, e.sig, said) ? { ...b, members: list!.members, roster: list!.roster, head: list!.head, by: e.by!, carried: canon([b.members, b.head]) } : undefined;
}

/** Where the owner and one member leave word for each other: nobody else, a removed member included, can derive it. */
const box = (c: Share, key: string): Space => { const k = dh(c.key, key); return { id: shaHex(new Uint8Array([...k, 4]), 32), key: sha256(new Uint8Array([...k, 5])) }; };
/** What the owner of a managed device leaves for it beside the list (ADR 0172). Carried and signed here, judged by the devices' own code. */
export type Orders = { orders?: unknown[]; rulesText?: string };
type Word = Partial<List> & Orders & { v?: 2; code?: string; owner?: string; /** no longer in the share */ out?: true; /** rises with every word, whatever it says (the list has a number of its own) */ no?: number };
/** Writes the owner's word to one member over the one that is there; two of the owner's devices never overwrite each other unread. */
async function say(c: Share, id: string, key: string, next: (had?: Word) => Word | undefined) {
  const to = box(c, key);
  for (let tries = 0; tries < 5; tries++) {
    const got = await pull(c.relay, to), e = got.t as { signed?: string; sig?: string } | undefined;
    const had = e?.signed && holds(keyOf(c.key), e.sig, `move:${id}:${e.signed}`) ? parseJson<Word>(e.signed) : undefined, w = next(had);
    if (!w) return;
    const signed = JSON.stringify({ ...w, no: Math.max((had?.no ?? 0) + 1, Date.now()) });
    if (await put(c.relay, to, () => ({ signed, sig: sig(c.key, `move:${id}:${signed}`) }), got.rev)) return;
  }
  throw new UserError("Sync kept colliding: try again");
}
/** The owner tells each member the list, and where the share lives now, in that member's own space; after a move (`self`) also itself, for its other devices. */
export async function tell(c: Share, list: List, code = c.code, owner?: string, self = false) {
  for (const [id, m] of Object.entries(list.members)) {
    if (id === c.me && !self) continue;
    await say(c, id, id === c.me ? c.owner : m.key, (had) => ((had?.head?.n ?? 0) > (list.head?.n ?? 0) ? undefined // another of the owner's devices said something later
      : { v: 2, code, owner, members: list.members, head: list.head, orders: had?.orders, rulesText: had?.rulesText }));
  }
}
/** The owner leaves orders or rules for one device; `change` gets what lies there now. Someone who was removed can be told too: they learn neither the code nor the list. Each order stays in `c.open` until it is answered or dropped here. */
export async function order(c: Share, part: Slice, who: { id: string; key: string }, change: (had: Orders) => Orders) {
  let left: Orders = {};
  await say(c, who.id, who.key, (had) => {
    left = change({ orders: had?.orders, rulesText: had?.rulesText });
    return { ...(part.members?.[who.id]?.key === who.key ? { v: 2, code: c.code, members: part.members, head: part.head, ...had } : { v: 2, ...had, out: true }), ...left };
  });
  c.open = stillOpen(c.open ?? [], who, left.orders ?? [], Date.now());
}
/** Where one person answers one order: only they and the owner can find or open it, whatever code the share is on by then. */
const reply = (c: Share, key: string, order: string): Space => { const k = dh(c.key, key), id = new TextEncoder().encode(order); return { id: shaHex(new Uint8Array([...k, 8, ...id]), 32), key: sha256(new Uint8Array([...k, 9, ...id])) }; };
/** This device's answer to an order, also after it was removed. */
export const answer = (c: Share, order: string, text: string) => put(c.relay, reply(c, c.owner, order), () => ({ text, sig: sig(c.key, `answer:${c.owner}:${order}:${text}`) }));
/** One look for the answer to one open order. Anything but that person's signed answer to it counts as nothing. */
async function answers(c: Share): Promise<NonNullable<Slice["answers"]>> {
  const now = Date.now(), o = dueOrder(c.open ?? [], now);
  if (!o) return {};
  const e = (await pull(c.relay, reply(c, o.key, o.order))).t as { text?: string; sig?: string } | undefined, ok = typeof e?.text === "string" && holds(o.key, e.sig, `answer:${c.owner}:${o.order}:${e.text}`);
  c.open = c.open!.flatMap((x) => (x !== o ? [x] : ok ? [] : [{ ...x, asked: now }]));
  return ok ? { [o.order]: { from: o.member, text: e!.text! } } : {};
}
/** The owner's last word to this device. One with a lower number than a word it has read already is an old one shown again. */
export async function lastWord(c: Share): Promise<Word | "old" | undefined> {
  const e = (await pull(c.relay, box(c, c.owner))).t as { signed?: string; sig?: string } | undefined;
  if (!e?.signed || !holds(c.owner, e.sig, `move:${c.me}:${e.signed}`)) return undefined;
  const b = parseJson<Word>(e.signed), no = b.no ?? 0;
  if (no < (c.no ?? 0)) return "old";
  if (no) c.no = no;
  return b;
}
/** What the owner left for this device; still there after a removal, so a device reads it before anything else. `old`: the relay shows an earlier word, so what the device knows still holds. */
export async function ordered(c: Share): Promise<Orders & { out?: true; old?: true }> {
  const b = await lastWord(c);
  return b === "old" ? { old: true } : { orders: b?.orders, rulesText: b?.rulesText, out: b?.out };
}
/** This device's report to the owner, sealed so that only the owner reads it and only this device can have written it. */
export const report = (c: Share, text: string) => postAsk(c, space(c.code), { key: keyOf(c.key), ...(c.name && { name: c.name }), report: seal(dh(c.key, c.owner), text) });
/** The reports in the owner's inbox, of the people on the list; one that doesn't open with that person's key is somebody else's and is left out. */
const reportsIn = (c: Share, asks: Asks, members: Members) => Object.fromEntries(Object.entries(asks).flatMap(([k, a]) => { try { return a?.report && members[k] ? [[k, open(dh(c.key, members[k].key), a.report) as string]] : []; } catch { return []; } }));
/** The owner's last word to this device, if there is one. */
async function word(c: Share): Promise<(List & { v?: 2; code: string; owner?: string }) | undefined> {
  const b = await lastWord(c), list = b && b !== "old" ? listOf(c.owner, b) : undefined;
  if (!b || b === "old") return undefined;
  return list && b.code ? { ...list, v: b.v, code: b.code, owner: b.owner } : undefined;
}
const toWord = (b: List & { code: string; owner?: string }) => new Moved(b.code, b.owner, b.owner ? b.members : undefined, b.owner ? b.head : undefined);
/** A member's first step of a round: the owner's word, if it is newer than what is held. Throws `Moved` when the share is elsewhere now. */
async function noticed(c: Share, base: Slice): Promise<Slice> {
  const b = await word(c);
  if (!b || !noticeCounts(!!c.v, base.head, b)) return base;
  if (b.code !== c.code) throw toWord(b);
  return { ...base, members: b.members, head: b.head };
}
/** The code after this one, for the people in `members`. Only the owner's key gives it, so nobody who was removed can work it out; others in it, another code. */
export const nextCode = (c: Share, members: Members) => { const who = canon(Object.entries({ ...members, [c.me]: { key: c.owner } }).map(([k, m]) => [k, m.key]).sort()); return shaHex(new TextEncoder().encode(`move:v1:${c.key}:${c.code}:${who}`), 24).match(/.{4}/g)!.join("-"); };
/** Where another of the owner's devices moved the share: what it left for itself, or the next code when that has a list the owner signed. */
async function elsewhere(c: Share, base: Slice): Promise<Moved | undefined> {
  const b = await word(c);
  if (b && leadsAway(c, base.head, b)) return toWord(b);
  const code = nextCode(c, base.members ?? {}), s = space(code), got = await pull(c.relay, s);
  if (got.t === undefined || got.late) return undefined;
  try { return vet({ ...c, code }, s, got.t, got.rev) && new Moved(code); } catch (e) { return e instanceof Moved ? e : undefined; }
}

/** The owner this share was handed on to, if this device's place for it, or the owner's word, says so. */
export async function handedOn(c: Share, base: Slice): Promise<{ key: string; name?: string; by: string; /** by the clock of the one who did it, when they left word */ at?: number } | undefined> {
  c = { ...c };
  const b = await word(c), m = b && leadsAway(c, base.head, b) ? toWord(b) : await readAll(c, space(c.code), heldBy(base), []).then(() => undefined, (e) => { if (e instanceof Moved) return e; if (e instanceof Closed) return undefined; throw e; });
  if (!m?.owner || m.owner === c.owner) return undefined;
  const [by, x] = Object.entries(m.members ?? {}).find(([, x]) => x.key === m.owner) ?? [];
  return { key: m.owner, name: x?.name, by: by ?? "", ...(b?.owner === m.owner && { at: c.no }) };
}

const url = (relay: string, id: string) => `${relay.replace(/\/$/, "")}/s/${id}`; // for the write; reads go through httpIo, which knows a refusal from an empty space
export type Space = ReturnType<typeof space>;
/** Where devices ask the owner to add them: a space of its own, derived from the code without another slow key stretch. */
const inbox = (s: Space): Space => ({ id: shaHex(new Uint8Array([...s.key, 2]), 32), key: sha256(new Uint8Array([...s.key, 3])) });
/** The public Nostr relays ("nostr", "nostr:wss://…") are not an HTTP base URL: they have their own transport. */
const nostrOf = (relay: string, s: Space) => (isNostr(relay) ? nostrIo(relay, s) : undefined);
/** What a space holds. An answer that is no answer throws; whole content that doesn't open here is a stranger's (anyone who had a link can write one), so it counts as nothing said. */
export const pull = async (relay: string, s: Space) => {
  const got = await (nostrOf(relay, s) ?? httpIo(relay, s.id)).get();
  const read = () => { try { return open(s.key, got.blob!, s.id, got.rev); } catch (e) { if (e instanceof crdt.Newer) throw e; return undefined; } };
  return { rev: got.rev, late: !!got.blob && latePush(got.blob), t: got.blob ? read() : undefined };
};
/** What a store holds, with the vetted roster: the slice. */
const slicing = (store: ReturnType<typeof crdt.load>, b?: Partial<List>) => ({ ...(crdt.snapshot(store) as Slice), cells: () => store.getMergeableContent() as crdt.Content, conflicts: crdt.open(store), settled: crdt.conflicts(store).filter((x) => x.done), ...(b?.members && { members: b.members }), ...(b?.head && { head: b.head }) }) as Slice;
/** A space an older Utopia wrote (ADR 0173): its owner takes it over in the first round of this version. Anyone else neither takes from it nor writes there, and keeps what they made until then. */
function ownerFirst(c: Share, b: Partial<List>) { if (c.role !== "owner") throw new crdt.Behind(Object.values(b.members ?? {}).flatMap((m) => (m.role === "owner" && m.name ? [m.name] : []))); }
/** This device may no longer write: a newer list arrived in the middle of its round. */
class Demoted extends Error {}

/** `apps`: those of a workspace, on its owner's device (their spaces follow the list); `quiet`: a move, which tells the members itself; `from`: what the old space held, with its times and deletions; `hops`: moves followed in this round; `heard`: before it, this device knew already that it may not edit. */
type Inner = { /** before this device goes along with a hand-over: true when somebody else says it is theirs, so a person is asked first */ handed?: () => Promise<boolean>; quiet?: boolean; /** the owner says the list again though it is the same: the members see that it is still there */ again?: boolean; from?: unknown; hops?: number; apps?: string[]; heard?: boolean; /** the list by which this device could only read, when that is the last it knew */ read?: List };
/** This device asks to be let in, or (`leave`) says that it goes. Where an invite says, everyone with its link can look: who asks lies there sealed for the owner, under a key made for that alone. */
const askIn = (c: Share, s: Space, leave: boolean) => {
  const ask = { key: keyOf(c.key), ...(c.name && { name: c.name }), ...(c.inv && { inv: c.inv }), ...(c.from && { from: c.from }), ...(leave && { leave: sig(c.key, `leave:${c.me}`) }) }, once = shaHex(new TextEncoder().encode(`ask:v1:${c.key}`), 64);
  return postAsk(c, s, c.ask ? { key: keyOf(once), inv: c.inv, box: seal(dh(once, c.owner), JSON.stringify(ask)) } : ask);
};
/** What such an ask says, on the owner's device; nothing when it isn't one. */
const unboxed = (c: Share, a: Asks[string]): Asks[string] | undefined => { try { const x = parseJson<Asks[string]>(open(dh(c.key, a.key), a.box!) as string); return typeof x.key === "string" ? x : undefined; } catch { return undefined; } };
const HOUR = 36e5;
/** How many changes made here since the last round aren't in the share (`now`; without it, in what was last seen of it). */
export function unsent(base: Slice, mine: Slice, app: string, now: Slice = base): number {
  const side = (x: Slice) => { const d = (x.data?.[app] ?? {}) as Record<string, unknown>; return { d, rows: rowsOf(d) }; };
  return base.apps?.[app] && mine.apps?.[app] ? countUnsent(side(base), side(mine), side(now), (k) => crdt.DEVICE_STATE.has(k) || k === "$version") : 0;
}
/** Not every relay can say who closed a space first (the public Nostr ones can't). So for an hour the owner looks back: if another of its devices' close won, this one goes there with all it has. Then apps whose old space is still open are brought along. */
async function lookBack(c: Share, base: Slice, mine: Slice, apps: string[]): Promise<Slice | undefined> {
  const p = c.prev!, to = await closedTo(c, p);
  if (to && !to.owner && to.code !== c.code) return goOver(c, base, mine, to.code, apps);
  for (const app of apps) await bring(c, base, app);
  if (p.until < Date.now()) delete c.prev;
  return undefined;
}
/** Where the close that won leads. */
async function closedTo(c: Share, p: NonNullable<Share["prev"]>): Promise<Moved | undefined> {
  const s = space(p.code), got = await pull(c.relay, s);
  try { if (got.t !== undefined && !got.late) vet({ ...c, code: p.code }, s, got.t, got.rev, { members: p.members }); } catch (e) {
    if (e instanceof Moved) return e;
    if (!(e instanceof Closed)) throw e;
  }
  return undefined;
}
/** This device's own move lost: everything written since goes to the code that won, and this one's space closes with that as its next. */
async function goOver(c: Share, base: Slice, mine: Slice, code: string, apps: string[]): Promise<Slice> {
  const p = c.prev!, here = space(c.code), { v, old } = await readAll(c, here, heldBy(base), apps), next: Share = { ...c, code, prev: undefined }; // (closed meanwhile: throws, and the round follows)
  const now = await writeAll(next, lib(base), lib(mine), v, old), end = mustMoveOn(p.without, now.members) ? await rotate(next, now, p.without, now, apps) : { share: { ...next, prev: { ...p, without: [] } }, base: now };
  await close(c, here, { code: end.share.code, members: end.base.members! });
  await tell(end.share, end.base as List, end.share.code, undefined, true).catch(untold);
  Object.assign(c, end.share);
  return end.base;
}
export type Old = [app: string, content: unknown][];
/** What a share holds under its present code, its apps' spaces too: all of it is read before anything is written. */
export async function readAll(c: Share, s: Space, held: List | undefined, apps: string[]) {
  const got = await pull(c.relay, s), v = got.t === undefined ? undefined : vet(c, s, got.t, got.rev, held), list = (v && heldBy(v)) ?? held ?? { members: {} }, old: Old = [];
  for (const app of apps) old.push([app, await take(c, app, list)]);
  return { v, rev: got.rev, list, old };
}
/** The same under a new code. What was read goes in with its times and deletions: values alone would bring back, for whoever was away, what others deleted. */
export async function writeAll(next: Share, base: Slice, mine: Slice, v: ReturnType<typeof vet>, old: Old, from: unknown = moved(v)): Promise<Slice> {
  const { asks: _, ...now } = await syncShare(next, base, mine, undefined, undefined, false, { quiet: true, from });
  for (const [app, x] of old) if (x) await syncApp(next, now, app, {}, {}, undefined, x);
  return now;
}
/** What an app's space under the share's present code holds, for another one. A space closed by a move that was cut off points to where its content went. */
export async function take(c: Share, app: string, list: List, hops = 0): Promise<unknown> {
  const s = sub(space(c.code), app), got = await pull(c.relay, s);
  try { return got.t === undefined ? undefined : moved(vet(c, s, got.t, got.rev, list)); } catch (e) {
    if (e instanceof Moved && hops < 8) return take({ ...c, code: e.code }, app, list, hops + 1);
    if (e instanceof Closed) return undefined;
    throw e;
  }
}
/** After a move: what still came into an app's old space is taken along, until that space is closed. */
async function bring(c: Share, list: Slice, app: string) {
  const p = c.prev!, was = { ...c, code: p.code }, s = sub(space(p.code), app);
  for (let tries = 0; tries < 5; tries++) {
    const got = await pull(c.relay, s);
    if (got.t === undefined) return;
    let v: ReturnType<typeof vet>;
    try { v = vet(was, s, got.t, got.rev, { members: p.members }); } catch (e) { if (e instanceof Moved || e instanceof Closed) return; throw e; }
    if (v) await syncApp(c, list, app, {}, {}, undefined, moved(v));
    if (await close(was, s, { code: c.code, members: list.members ?? {} }, got.rev)) return;
  }
}
/** Before (and right after) a list in which someone may no longer write: what they sent last in an app of the workspace is signed by the owner, or nobody would read it any more. */
async function keepLast(c: Share, list: List, apps: string[], lost: string[]) {
  for (const app of lost.length ? apps : []) {
    const s = sub(space(c.code), app), got = await pull(c.relay, s), v = got.t === undefined ? undefined : vet(c, s, got.t, got.rev, list);
    if (v && lost.includes(v.by)) await syncApp(c, list, app, {}, {}, undefined, undefined, true);
  }
}
/** The owner's round on a share from before 2.8.8: it rests until the owner says "Move now", then it moves. Another device of the owner that did it already is followed. */
async function fromOld(c: Share, base: Slice, mine: Slice, s: Space): Promise<Slice> {
  const gone = await elsewhereOld(c, base, s);
  if (gone) throw gone;
  if (!c.moving) throw new ToMove(base.members);
  const { share, base: now } = await rotate(c, { ...mine, members: mine.members ?? base.members, head: base.head, roster: base.roster }, [], base);
  delete c.moving;
  Object.assign(c, share);
  return now;
}
/** The same question for a share that may be un-moved: its own word, then a closed space. The next code alone is no answer here: a move that was cut off before the close is still to be finished. */
async function elsewhereOld(c: Share, base: Slice, s: Space) {
  const b = await word(c), old = b?.v && b.code !== c.code ? undefined : await pull(c.relay, s);
  if (!old) return toWord(b!);
  if (old.t !== undefined) vet(c, s, old.t, old.rev, heldBy(base)); // closed: throws
  return undefined;
}

/** This device's edits, before they leave. Should no answer come, the next round goes on from what this one sent: whether it arrived isn't known, and what was undone since has to be undone there too. */
function edited(store: ReturnType<typeof crdt.load>, base: Slice, mine: Slice, seen: Seen | undefined) {
  const left = seen?.out?.get();
  if (left) crdt.take(store, left, undefined, { own: true });
  const own = mine.cells?.();
  if (own) crdt.carry(store, own); // what came by the person's own sync, or was noted there, goes on as it was made
  // an edit has the time it was typed at, not the time it is sent: or one typed before somebody's answer, and sent after it, would undo that answer
  // (a month old at most: a deletion's marker is kept for 180 days, and everybody else only begins to hear of this one now)
  const early = Date.now() - crdt.MONTH, answered = crdt.answeredAt(mine.conflicts, lib(mine)), { times, unsent } = crdt.edit(store, left ? lib(crdt.snapshot(store) as Slice) : lib(base), lib(mine), (row, cell) => { const at = [answered(row, cell), mine.typed?.(row, cell)].filter((t) => t !== undefined); return at.length ? Math.max(...at, early) : undefined; }); // (the text an answer chose, typed again later, is a new edit)
  if (!own) crdt.confirm(store, mine.conflicts, lib(base), lib(mine)); // (the own store has it so already)
  if (times.length || (!left && !base.apps)) seen?.out?.set(crdt.own(store));
  return own ? [] : unsent;
}
/** When this device heard of an answer about a cell, by its own clock. */
const heardIn = (mine: Slice) => (row: string, cell: string) => { const at = (mine.conflicts ?? []).flatMap((x) => (x.done && x.row === row && x.cell === cell ? [x.done.at] : [])); return at.length ? Math.max(...at) : undefined; };
/** This device's copy on its way through the share's space: `send` merges both ways under the newest list, `held`. */
type Round = { store: ReturnType<typeof crdt.load>; held?: List; send(publish: () => List): Promise<void> };
function roundOn(c: Share, base: Slice, mine: Slice, s: Space, seen: Seen | undefined, from: unknown): Round {
  let carried: string | undefined, made: crdt.Unsent[] = [];
  const r: Round = {
    store: crdt.seed(lib(base)), held: heldBy(base),
    async send(publish) {
      const wrap: Wrap = {
        open: (t, rev, late) => {
          const got = vet(c, s, t, rev, r.held);
          carried = got?.carried;
          if (!got) return {};
          if (late) ownerFirst(c, got); else c.v = 2;
          r.held = heldBy(got);
          crdt.tellAnswers(r.store, content(got), mine.conflicts);
          crdt.overSeen(r.store, content(got), lib(base), made, heardIn(mine), mine.typed);
          return content(got);
        },
        seal: (w, rev) => envelope(c, s, { ...(w as object), ...publish() }, rev),
        stale: () => { const l = publish(); return carried !== canon([l.members, l.head]); }, // a newer list is published though the content is the same
      };
      made = edited(r.store, base, mine, seen);
      if (from) crdt.take(r.store, from);
      await syncCrdt(nostrOf(c.relay, s) ?? c.relay, s, r.store, seen, wrap);
    },
  };
  return r;
}
/** The asks in the share's inbox and where its live invites point. */
async function asksOf(c: Share, box: Slice): Promise<Asks> {
  const asks = { ...box.asks } as Asks, now = Date.now();
  for (const i of c.invites ?? []) {
    if (i.until <= now) continue;
    for (const [k, a] of Object.entries((await inboxOf(c, space(i.code))).asks ?? {})) { const x = a?.inv === i.id && a.box ? unboxed(c, a) : undefined; if (x) asks[k] ??= x; }
  }
  return asks;
}
/** The owner's list for this round, signed once per change: a second number for the same list would be one more write for everyone. A move (`quiet`) always signs a new number: the members follow only to a later list. */
function listMaker(c: Share, base: Slice, mine: Slice, r: Round, asks: Asks, quiet: boolean): () => List {
  const had = base.members ?? {}, owner = { id: c.me, key: c.owner, name: c.name };
  let made: List | undefined;
  return () => {
    const held = r.held, next = (gone: string[]) => peopleAfter({ had, want: mine.members ?? had, held: held?.members ?? had, gone, owner }), all = next([]);
    const members = next(Object.keys(asks).filter((k) => holds(all[k]?.key, asks[k].leave, `leave:${k}`)));
    if (held?.head && !quiet && canon(members) === canon(held.members)) return held;
    if (made?.head?.prev !== (held?.head?.sig ?? "") || canon(members) !== canon(made.members)) made = numbered(c.key, members, held?.head);
    return made;
  };
}
async function ownerRound(c: Share, base: Slice, mine: Slice, r: Round, s: Space, { quiet = false, apps = [], again }: Inner): Promise<Slice> {
  const box = await inboxOf(c, s), asks = await asksOf(c, box), list = listMaker(c, base, mine, r, asks, quiet), was = heldBy(base) ?? { members: {} }, reports = reportsIn(c, box.asks ?? {}, was.members);
  const lost = quiet ? [] : lostWriting(was.members, list().members, c.me);
  await keepLast(c, was, apps, lost); // what they sent last would stop counting with the new list
  await r.send(list);
  await keepLast(c, was, apps, lost); // sent meanwhile
  const out = list();
  if (!quiet && (again || out.head!.n > (base.head?.n ?? 0))) await tell(c, out); // a round that fails here is told again: its number was not kept
  return { ...slicing(r.store, out), asks: waiting(asks, out.members), reports, answers: quiet ? {} : await answers(c), ...(box.requests && { requests: box.requests }) };
}
const mayWrite = (list: Slice, c: Share) => can(roleOf(list, c) ?? "viewer", "write");
/** An editor's push; false when a newer list says that this device may no longer write. */
async function pushed(c: Share, r: Round): Promise<boolean> {
  try {
    await r.send(() => { if (!mayWrite(r.held!, c)) throw new Demoted(); return r.held!; });
    return true;
  } catch (e) { if (e instanceof Demoted) return false; throw e; }
}
/** What the share holds, taken into this device's copy; nothing when what is there isn't the share's. */
async function takeIn(c: Share, s: Space, r: Round) {
  const got = await pull(c.relay, s), v = got.t === undefined ? undefined : vet(c, s, got.t, got.rev, r.held);
  if (!v) return undefined;
  if (got.late) ownerFirst(c, v);
  c.v = 2;
  crdt.take(r.store, content(v));
  return v;
}
/** `heard`: an earlier round already knew that this device may not edit. */
async function memberRound(c: Share, base: Slice, mine: Slice, r: Round, s: Space, leave: boolean, { heard = false, read }: Inner): Promise<Slice> {
  const old = unsentAs(read, base, mine, c.app); // made here while this device could only read, or before: it goes nowhere unasked
  const sent = !old && mayWrite(base, c) && (await pushed(c, r)); // leaving too: an editor hands in the last edits before asking out, so nothing made here is left only on one device
  if (sent && !leave) return slicing(r.store, r.held);
  const v = await takeIn(c, s, r), list = v ? heldBy(v) : r.held, doubt = !sent && !(v && certain(heard, v.carried, v)), now = slicing(r.store, list);
  if (!roleOf(now, c) || leave) await askIn(c, s, leave);
  const sees: Slice = v ? readerSees(base, mine, c.app, now, doubt, content(v)) : { ...base, ...list, waits: true, doubt: true, nothing: true };
  return old && mayWrite(now, c) ? askFirst(sees, now, old) : sees;
}
/** The list by which this device could only read, when changes made here are still unsent. */
const unsentAs = (read: List | undefined, base: Slice, mine: Slice, app: string) => (read && unsent(base, mine, app) ? read : undefined);
/** This person may edit again: what is unsent is asked about. While nothing certain came, the device goes on as a reader (`old`). */
const askFirst = (sees: Slice, now: Slice, old: List): Slice => (sees.waits ? { ...sees, ...old } : { ...sees, ...(sees.over && { asked: crdt.offered(sees.over, lib(now)) }) });
/** What a device that may only read shows: the share, with what was changed here on top (how much that is goes along), or, in doubt, everything as it is until it is certain. */
function readerSees(base: Slice, mine: Slice, app: string, now: Slice, doubt: boolean, theirs: unknown): Slice {
  const n = unsent(base, mine, app, now);
  return n && doubt ? { ...base, members: now.members, head: now.head, conflicts: [], waits: true, doubt } : { ...now, ...(n && { dropped: n, ...withUnsent(base, mine, now, theirs) }), ...(doubt && { doubt }) };
}
/** The share with what was changed here and never sent on top. Where others changed the same since (`base`: as it was last seen), theirs stands, and it is asked about. */
function withUnsent(base: Slice, mine: Slice, now: Slice, theirs: unknown): Pick<Slice, "over" | "conflicts"> {
  const [B, M, N] = [base, mine, now].map((x) => crdt.flatten(lib(x))) as [Flat, Flat, Flat], s = crdt.seed(lib(base));
  const news = (r: string, k: string) => N.get(r)?.[k] !== B.get(r)?.[k], anyNews = (r: string) => Object.keys({ ...B.get(r), ...N.get(r) }).some((k) => news(r, k));
  crdt.edit(s, lib(base), lib(mine), (row, k) => { const r = JSON.stringify(row); return (M.has(r) ? news(r, k) : anyNews(r)) ? LONG_AGO : undefined; }); // a row deleted here is one change
  crdt.take(s, theirs as Parameters<typeof crdt.take>[1]);
  const both = crdt.offered(lib(mine), lib(now), crdt.bothChanged(lib(base), lib(mine), lib(now)));
  for (const c of both) c.keepBy = "else"; // not a device: somebody else in the share (the note and the Conflicts screen say so, on all of this person's devices)
  return { over: lib(crdt.snapshot(s) as Slice), conflicts: [...(now.conflicts ?? []), ...both] };
}
type Flat = ReturnType<typeof crdt.flatten>;
/** The list, when by it this device may only read. */
const readBy = (list: Slice, c: Share): List | undefined => (roleOf(list, c) === "viewer" ? heldBy(list) : undefined);
/** That and no more of the list, kept with what was last seen of an app of a workspace: once this person may edit again, what was never sent there is asked about first. */
export const readerMark = (list: Slice, c: Share): List | undefined => { const x = readBy(list, c); return x && { members: { [c.me]: x.members[c.me] } }; };
/** What this device knew before the first of a round's hops: that it may not edit, and the list that said it could only read. */
const before = (base: Slice, c: Share, { heard, read }: Inner) => ({ heard: heard ?? !mayWrite(base, c), read: read ?? readBy(base, c) });
const LONG_AGO = 2; // an edit's time, just after the oldest there is
/** `over` with the share's version (`now`) of what is still asked about. */
export function untilAsked(over: Lib, now: Slice, asked: crdt.Conflict[]): Lib {
  const O = crdt.flatten(over), N = crdt.flatten(lib(now));
  for (const { row = "", cell = "" } of asked) {
    const { [cell]: _, ...rest } = O.get(row) ?? {}, v = N.get(row)?.[cell];
    O.set(row, v === undefined ? rest : { ...rest, [cell]: v });
  }
  return crdt.unflatten(Object.fromEntries([...O].filter(([, x]) => Object.keys(x).length))) as Lib;
}
/** What the space holds (`part`), as the base for the next round, when somebody typed while this one was out (`sent` → `mine`): where both changed the same, it stays as it was before, so the next round finds the two and asks everybody. */
export const unseenKept = (part: Slice, sent: Slice, mine: Slice): Slice => ({ ...part, ...untilAsked(lib(part), sent, crdt.offered(lib(mine), lib(part), crdt.bothChanged(lib(sent), lib(mine), lib(part)))) });
/** What the owner's device settles before its round: a share from before 2.8.8, and a move whose close may not have been the first. */
async function ownerFirstOff(c: Share, base: Slice, mine: Slice, s: Space, { quiet, apps = [] }: Inner): Promise<Slice | undefined> {
  if (!c.v) return fromOld(c, base, mine, s);
  return c.prev && !quiet ? lookBack(c, base, mine, apps) : undefined;
}
/**
 * One round for a shared app: pull, merge with this device's slice, push. A member first reads the owner's word to it. Owners and editors
 * push; anyone else only pulls and, until added (or with `leave`), asks the owner through the inbox. The owner's round signs the member list
 * (what `mine.members` changes from `base.members` is applied to the newest list, so two of the owner's devices don't undo each other), drops
 * members who left, and returns pending asks. Follows a move to a new code (updating `c.code`); throws Closed when the share is gone.
 */
export async function syncShare(c: Share, base: Slice, mine: Slice, at?: Space, seen?: Seen, leave = false, inner: Inner = {}): Promise<Slice> {
  const { heard, read } = before(base, c, inner), hops = inner.hops ?? 0;
  try {
    if (c.role !== "owner") base = await noticed(c, base);
    if (c.ask) return await askIn(c, space(c.ask), leave).then((): Slice => ({ ...base, waits: true })); // not let in yet: asks where the invite says. Nothing is noted as what the share holds: what this device has only fills gaps once it is in
    if (!c.code) return base; // one of the owner's own devices: its code comes in the owner's word
    const s = at ?? space(c.code), done = c.role === "owner" ? await ownerFirstOff(c, base, mine, s, inner) : undefined;
    if (done) return done;
    const r = roundOn(c, base, mine, s, seen, inner.from);
    return await (c.role === "owner" ? ownerRound(c, base, mine, r, s, inner) : memberRound(c, base, mine, r, s, leave, { heard, read }));
  } catch (e) {
    if (leave && e instanceof crdt.Behind) return { ...base, waits: true }; // leaving a share whose owner isn't updated: nothing can be said there, and this device goes
    const on = seen && { get: () => 0, set: () => undefined, out: seen.out }; // the new place is read anew, but what was sent without an answer is noted there as well
    return syncShare(c, await follow(c, base, e, hops, inner.handed), mine, undefined, on, leave, { ...inner, hops: hops + 1, heard, read });
  }
}
/** A round that ended in `e`: when the share has moved, `c` goes along, and the next round starts from what this returns. Else `e` stands. */
async function follow(c: Share, base: Slice, e: unknown, hops: number, handed?: Inner["handed"]): Promise<Slice> {
  const to = e instanceof Closed && c.role === "owner" ? await elsewhere(c, base) : e;
  if (!(to instanceof Moved) || hops > 8) throw e;
  if (to.owner && ![c.owner, keyOf(c.key)].includes(to.owner) && (await handed?.())) throw new Asked(); // (not the one it was handed to: they own it, and hear of a take-over as its owner)
  Object.assign(c, followed(c, to, keyOf(c.key), base.members ?? {}, Date.now() + HOUR));
  return to.members && c.role === "owner" ? { ...base, members: to.members, head: to.head } : base; // a hand-over: the new owner signs the list the old owner handed over
}

/** An app of a shared workspace has a space of its own under the workspace's code, and no list: the workspace's says who may write. */
const sub = (s: Space, app: string): Space => { const id = new TextEncoder().encode(app); return { id: shaHex(new Uint8Array([...s.key, 6, ...id]), 32), key: sha256(new Uint8Array([...s.key, 7, ...id])) }; };
/** One round for an app of a workspace, right after the workspace's own (`list`: what that brought). */
export async function syncApp(c: Share, list: Slice, app: string, base: Slice, mine: Slice, seen?: Seen, from?: unknown, sign = false): Promise<Slice> {
  const s = sub(space(c.code), app), held = heldBy(list), role = roleOf(list, c), store = crdt.seed(lib(base));
  if (!role) return base;
  let by = "";
  const said = (t: unknown, rev: number, late: boolean) => {
    try { const v = late ? undefined : vet(c, s, t, rev, held); by = v?.by ?? ""; return v ? content(v) : undefined; } catch (e) {
      throw e instanceof Moved || e instanceof Closed ? new Error("This workspace is moving to a new code: the next sync goes on with it") : e; // only the workspace's own space says that a share ended
    }
  };
  const old = unsentAs(readBy(base, c), base, mine, app);
  if (old || !can(role, "write")) {
    const got = await pull(c.relay, s), t = got.t === undefined ? undefined : said(got.t, got.rev, got.late);
    if (!t) return { ...base, waits: true };
    crdt.take(store, t);
    const now = slicing(store, readerMark(list, c)), sees = readerSees(base, mine, app, now, !!list.doubt, t);
    return old && can(role, "write") ? askFirst(sees, now, old) : sees;
  }
  const made = edited(store, base, mine, seen);
  if (from) crdt.take(store, from);
  await syncCrdt(nostrOf(c.relay, s) ?? c.relay, s, store, seen, { open: (t, rev, late) => { const got = said(t, rev, !!late) ?? {}; crdt.tellAnswers(store, got, mine.conflicts); crdt.overSeen(store, got, lib(base), made, heardIn(mine)); return got; }, seal: (w, rev) => envelope(c, s, w, rev), stale: () => sign && by !== c.me });
  return slicing(store);
}
/** What a vetted push brings: its content, or (an older Utopia's push) its snapshot fields. */
const content = (b: Slice & { crdt?: unknown }) => (b.crdt ? { crdt: b.crdt } : lib(b));
export const lib = (s: Slice): Lib => ({ order: s.order, apps: s.apps, data: s.data, signers: s.signers });
/** What is in the owner's inbox: asks to join and requests for changes. */
async function inboxOf(c: Share, s: Space) {
  const store = crdt.load(), { t } = await pull(c.relay, inbox(s));
  if (t) crdt.take(store, t, undefined, { mirror: true });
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
  if (!c.v) { const at = await pull(c.relay, s); if (at.late) ownerFirst(c, vet(c, s, at.t, at.rev) ?? {}); } // an owner on 2.8.7 couldn't read it
  const store = crdt.load();
  crdt.edit(store, { requests: {} }, { requests: { [req.id]: req } });
  await syncCrdt(nostrOf(c.relay, inbox(s)) ?? wholeIo(c.relay, inbox(s).id), inbox(s), store);
}

/** Overwrites a space with a signed {closed: true}: nothing more reaches it, and every device still on it is told. `next` moves the members who stay to a new code. */
export async function close(c: Share, s = space(c.code), next?: { code: string; members: Members; owner?: string; head?: Head }, at?: number) {
  const to = next && Object.fromEntries(Object.entries({ ...next.members, [c.me]: { key: c.owner } }).map(([k, m]) => [k, seal(dh(c.key, m.key), next.owner ? `${next.code}\n${next.owner}\n${JSON.stringify(next.members)}${next.head ? `\n${JSON.stringify(next.head)}` : ""}` : next.code)])); // the owner too: its other devices would take the move for the end
  return put(c.relay, s, (rev) => envelope(c, s, { closed: true, ...(to && { next: to }) }, rev), at);
}
/** Writes a space's one blob over whatever is there; with `at`, only over that revision (false: something came in between). */
export async function put(relay: string, s: Space, value: (rev: number) => unknown, at?: number): Promise<boolean> {
  for (let tries = 0; tries < 4; tries++) {
    const n = nostrOf(relay, s), got = await (n ?? httpIo(relay, s.id)).get();
    if (at !== undefined && got.rev !== at) return false;
    const blob = seal(s.key, value(got.rev + 1), s.id, got.rev + 1, "share");
    if (n) { if (await n.put(got.rev, blob)) return true; continue; }
    const res = await fetch(url(relay, s.id), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev: got.rev, blob }) });
    if (res.ok) return true;
    if (res.status !== 409) throw new Error(`Sync relay said ${res.status}`);
  }
  throw new UserError("Sync kept colliding: try again");
}

/** After the move itself: the closed space already carries it, so a word that doesn't get out must not undo it here. */
export const untold = (e: unknown) => log("", "sync", `a member wasn't told where the share moved: ${e instanceof Error ? e.message : String(e)}`);
/** Owner hands the share to member `to` (it must be on the roster): the share moves, with all it holds (`apps`: a workspace's), to a new code that member owns, and every member, that one included, follows from the signed close. This device stays on as an editor; the new owner's next round signs the roster. */
export async function handOver(c: Share, part: Slice, to: string, base: Slice = {}, apps: string[] = []): Promise<Share> {
  if (!can(c.role, "manage")) throw new UserError("Only the owner can hand this share over");
  const next = part.members?.[to];
  if (!next || to === c.me) throw new UserError("Pick another person who is on this share");
  const members = plain({ ...part.members, [c.me]: { ...part.members?.[c.me], role: "editor" as const, key: keyOf(c.key) } }), code = nextCode(c, members), s = space(c.code);
  const list = numbered(c.key, members, part.head), { prev: _p, invites: _i, open: _o, moving: _m, ...rest } = c, share: Share = { ...rest, code, owner: next.key, role: "editor", v: 2, no: undefined };
  for (let tries = 0; tries < 8; tries++) {
    const { v, rev, old } = await readAll(c, s, heldBy(part), apps);
    await writeAll({ ...share }, { ...lib(base), ...list }, { ...part, members }, v, old);
    if (!(await close(c, s, { code, members, owner: next.key, head: list.head }, rev))) continue; // something came in between: all is read again
    await tell(c, list, code, next.key, true).catch(untold);
    return share;
  }
  throw new UserError("Sync kept colliding: try again");
}
/** The people without what the owner before promised or named: an offer, a stand-in, heirs. The next owner names their own. */
export const plain = (members: Members): Members => Object.fromEntries(Object.entries(members).map(([k, { pass: _, offer: _o, standIn: _s, heir: _h, ...m }]) => [k, m]));

/** What the old space holds, for the new one: without the text an older version left there that was only ever on someone's screen (WS-2). Undefined when nothing there is this share's. */
function moved(v: ReturnType<typeof vet>) {
  if (!v) return undefined;
  const store = crdt.load();
  crdt.take(store, content(v));
  const all = crdt.snapshot(store) as Lib, data = Object.keys(all.data ?? {}).reduce((d, id) => offScreen(d, id, all.apps?.[id]), all.data ?? {});
  crdt.edit(store, all as never, { ...all, data } as never);
  return crdt.wire(store);
}
/** What this device last saw of a share whose place is gone (`was`), as changes to what another place holds (`v`), made at `at`: what is newer there stays. */
export function sliceSince(v: ReturnType<typeof vet>, was: Slice, at: number) {
  const there = crdt.load(), store = crdt.load();
  crdt.take(there, moved(v));
  crdt.edit(store, lib(crdt.snapshot(there) as Slice), lib(was), () => at);
  return crdt.wire(store);
}
/**
 * Moves the share to a new code, without the members in `without` if any; those who stay follow on their next sync, no new link needed. `apps`: a workspace's.
 * Every old space is read before anything is written: one that can't be read stops the move, one with a stranger's content counts as empty, so this device's own
 * copy goes on and nothing reads as deleted. Then the new spaces, then the close that everyone follows, which only goes over what was read: if something came in
 * between, all is read again. Cut off anywhere, the next try ends on the same code.
 */
export async function rotate(c: Share, part: Slice, without: string[], base: Slice = {}, apps: string[] = []): Promise<{ share: Share; base: Slice }> {
  if (!can(c.role, "manage")) throw new UserError("Only the owner can remove people");
  for (let tries = 1; tries <= 8; tries++) {
    try {
      const done = await moveOnce(c, part, without, base, apps, tries > 3);
      if (done) return done;
    } catch (e) {
      if (!(e instanceof Moved || e instanceof Closed)) throw e;
      const share = { ...c }, now = await syncShare(share, { ...base, members: part.members, head: part.head }, part, undefined, undefined, false, { apps }); // another of the owner's devices was first: go where it went (or learn that the share ended)
      return mustMoveOn(without, now.members) ? rotate(share, { ...now, asks: undefined }, without, now, apps) : { share, base: now };
    }
  }
  throw new UserError("Sync kept colliding: try again");
}
/** One try; nothing when something came into the old space between the reading and the close. `last`: someone who is to go can't put it off by writing on and on. */
async function moveOnce(c: Share, part: Slice, without: string[], base: Slice, apps: string[], last: boolean): Promise<{ share: Share; base: Slice } | undefined> {
  const s = space(c.code), { moving: _m, ...rest } = c, { v, rev, list, old } = await readAll(c, s, heldBy(part), apps), { requests, asks = {} } = await inboxOf(c, s);
  const members = staying(list.members, [...without, ...Object.keys(list.members).filter((k) => holds(list.members[k].key, (asks as Asks)[k]?.leave, `leave:${k}`))]); // who left since the owner's last round doesn't come along
  const share: Share = { ...rest, code: nextCode(c, members), v: 2, prev: { code: c.code, members: list.members, without, until: Date.now() + HOUR } };
  const now = await writeAll(share, { ...lib(base), ...list }, { ...part, members }, v, old), over = last && !!v && without.includes(v.by);
  if (!(await close(c, s, { code: share.code, members: pick(now.members, (k) => k === c.me || Object.hasOwn(members, k)) }, over ? undefined : rev))) return undefined;
  for (const app of apps) await bring(share, now, app).catch(untold); // else the next rounds do (lookBack)
  const told = await tell(share, now as List, share.code, undefined, true).then(() => true, (e) => { untold(e); return false; });
  return { share, base: { ...now, ...(requests && { requests }), ...(!told && { head: undefined }) } }; // no number kept: the next round tells again
}

type Rows = Record<string, Record<string, unknown>>;
/** One app's rows as `{table: {rowId: value}}`: a list of `{id}` objects becomes a map, anything else is left out. Rows repeating an id are one value, the array of them. */
const rowsOf = (d: unknown): Rows => Object.fromEntries(Object.entries((d ?? {}) as Record<string, unknown>).flatMap(([t, v]) => {
  if (!Array.isArray(v) || !v.every((x) => x && typeof x === "object" && "id" in x)) return [];
  const by = new Map<string, unknown[]>();
  for (const x of v) { const id = String((x as { id: unknown }).id), g = by.get(id); if (g) g.push(x); else by.set(id, [x]); }
  return [[t, Object.fromEntries([...by].map(([id, g]) => [id, g.length > 1 ? g : g[0]]))]];
}));
