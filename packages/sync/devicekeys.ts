import { bytesToHex as hex, randomBytes } from "@noble/curves/utils.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import * as crdt from "@utopia/runtime/session/crdt";
import type { DeviceDescriptor as Desc } from "@utopia/runtime/descriptor";
import { canon, tryParse } from "@utopia/util/json";
import { openDelta } from "@utopia/runtime/session/deltas";
import { openFor, seal, setRoot, type Io, type Space } from "@utopia/runtime/session/sync";
import { isObj } from "@utopia/util/obj";
import { UserError } from "@utopia/util/say";
import { cardOf, cat, check, dec, edit, enc, fresh, hexKeys, keyOf, known, listOf, macOf, ordered, ordersOf, others, pair, place, read, room, six, tokSecret, unhex, unwrap, wrap, type Keep, type Pend, type Request, type Rooms, type Signed, type State, type Status } from "./keybox";
import { carried, current, isRing } from "./keys287";
import { answeredFor, behind, below, devicesOf, EMPTY, first, goesAlong, hashOf, idOf, isMove, isOld, knownTo, links, list, mark, nameKey, overfull, questions, recoveryOf, removal, shaped, sharedFirst, signed, spoken, take, type Along, type Answer, type Book, type Card, type Give, type Here, type Link, type Move, type Note, type Removal } from "./members";
import { Doubt, found287, isRecovery, newSeed, NO_PROOF, note, openNote, recMac, recOf, recSecret, recSign, recSpace, seedOf, UNSURE } from "./recoverynote";

export { check, listOf, ordered, ordersOf, type Keep, type Request, type Rooms, type Signed, type State, type Status } from "./keybox";
export { current } from "./keys287";
export { Doubt, hasRecovery, isRecovery, openNote, recoveryNote, recoveryStale } from "./recoverynote";

/**
 * Per-device keys (docs/maintainer/sync-format.md, "Device keys"). Without them every device holds the sync code, and the code is the key: one lost
 * device means a new code on all the others. With them the relay copy is sealed under a random content key K that no code derives, and each device holds K
 * sealed to its own key. Who is listed, what a removal made elsewhere asks and who goes along is worked out in members.ts; here it is read, stored and sent.
 *   place   the list and the orders lie at an address made from K, so two versions never overwrite each other. The place of an earlier key, and a box only
 *           two devices can open, keep the removals for whoever hasn't followed yet.
 *   join    a new device asks at an address made from the code; an enrolled one answers there with K sealed to it, and both show the same number.
 *   remove  a fresh K, first here, then for the others. Each of them asks its person before it follows, and sends nothing until then.
 *   recover a printed key opens a sealed note with the code, K and the list, and lets one new device in.
 * Removing protects what is written after it: a removed device keeps whatever it already read.
 */
const SEEN = 6 * 36e5, ASK = 7 * 864e5, DAY = 864e5, KEEP = 6e5;

/** What lies at a place or in a box: the list, and at the current place what only holders of K may have. */
type Packet = { book: Book; old: string[]; orders: Signed[]; mk: Record<string, string>; /** from a box of one device: what it says it signs with */ self?: { id: string; sign: string } };
const packet = (v: unknown): Packet => { const o = isObj(v) ? v : {}; return { book: shaped(o.book), old: hexKeys(o.old), orders: ordersOf(o.orders), mk: isObj(o.mk) ? (Object.fromEntries(Object.entries(o.mk).filter(([, m]) => hexKeys([m]).length)) as Record<string, string>) : {} }; };
const sign = <T extends Note | Removal | Link | Give | Here | Answer>(st: State, x: Omit<T, "v" | "by" | "signature">) => signed<T>(tokSecret(st.secret), { ...x, by: st.id } as never);
/** Puts K to work: from now on this code's relay space is derived from it (sync.ts space2). */
const apply = (st: State) => (setRoot(st.code, st.key && !st.revoked ? keyOf(st) : undefined), st);
/** `st` with what the packets hold, and when it first saw each device. */
function taken(st: State, got: Packet[], now: number): State {
  const own = got.reduce((b, p) => (p.self ? spoken(b, p.self.id, p.self.sign) : b), take(st.book, EMPTY, st.f)); // first what each says it signs with: the rest is checked with that
  const book = got.reduce((b, p) => take(b, p.book, st.f, st.key ? keyOf(st) : undefined), own), saw = { ...st.saw };
  for (const d of list(book, st.f).values()) saw[d.id] ??= now;
  return { ...st, book, saw };
}
/** `st` following these removals. The recovery keys the removed ones knew end with them, also when the remover didn't know that. */
function follow(st: State, outs: string[], now: number): State {
  const f = [...new Set([...st.f, ...outs])], next = { ...st, f }, rest = listOf(next).has(st.id) ? knownTo(st.book, st.f, f) : [];
  return rest.length ? { ...next, ...signedOut(next, rest, now, [...listOf(next).keys()]) } : next;
}
/** The book and what is followed after this device's own removal of `ids`. */
function signedOut(st: State, ids: string[], now: number, shown?: string[]): Pick<State, "book" | "f"> {
  const { gone, stay, on } = removal(st.book, st.f, st.id, ids, st.saw, now, shown), o = sign<Removal>(st, { kind: "out", at: now, gone, stay, on, ends: [...st.past.slice(-50), nameKey(keyOf(st))] });
  if (!shaped({ outs: [o] }).outs.length) throw new UserError("Too many devices would stay for one removal. Remove the ones you don't know along with it");
  return { book: { ...st.book, outs: [...st.book.outs, o] }, f: [...st.f, hashOf(o)] };
}
const linksOf = (st: State) => links(st.book, st.f, st.past);
/** The key for what this device follows, from what the packets hand it. */
function handed(st: State): string | undefined {
  for (const l of linksOf(st)) {
    const had = known(st).find((k) => nameKey(unhex(k)) === l.k);
    if (had) return had;
    for (const g of st.book.gives) if (g.k === l.k && g.to === st.id) try { const k = hex(unwrap(st.secret, g.wrap, `give:${g.k}:${g.to}`)); if (nameKey(unhex(k)) === l.k) return k; } catch { /* another's, or spoiled */ }
  }
  return undefined;
}
/** The current key for every listed device that lacks it (N5). Before the first removal everyone has the first one. */
function giving(st: State, now: number): State {
  if (!st.f.length) return st;
  const k = nameKey(keyOf(st)), had = new Set(st.book.gives.filter((g) => g.k === k).map((g) => g.to)), more = [...listOf(st).values()].filter((d) => d.id !== st.id && !d.moved && !had.has(d.id)).map((d) => sign<Give>(st, { kind: "give", at: now, k, to: d.id, wrap: wrap(d.pub, keyOf(st), `give:${k}:${d.id}`) }));
  return more.length ? { ...st, book: { ...st.book, gives: [...st.book.gives, ...more] } } : st;
}
/** The key in use is one this device has left. */
const leaving = (st: State) => ({ past: [...new Set([...st.past, nameKey(keyOf(st))])] });
/** `st` under a fresh content key of its own. */
function renewed(st: State, now: number): State {
  const K = randomBytes(32), next = { ...st, ...leaving(st), old: known(st), key: hex(K) };
  return giving({ ...next, book: { ...next.book, links: [...next.book.links, sign<Link>(next, { kind: "key", at: now, f: mark(st.f), k: nameKey(K) })] } }, now);
}
/** `st` after its own removal of `ids`, under a new key. */
function without(st: State, ids: string[], now: number, shown?: string[]): State {
  const { book, f } = signedOut(st, ids, now, shown), { ask } = questions(book, f, st.id, st.no);
  return here(renewed({ ...st, f, book: take(book, EMPTY, f), ask: ask.length ? ask : undefined, kept: 0 }, now), now);
}
/** Says that this device is here and follows what it follows, when that is news. */
function here(st: State, now: number, desc?: Desc): State {
  const had = st.book.here.find((h) => h.by === st.id), f = mark(st.f), was = had?.desc as Desc | undefined, d = desc && !(was && facts(was) === facts(desc)) ? desc : was;
  if (had && had.f === f && d === was && had.rec === st.typed && now - had.at <= SEEN) return st;
  const h = sign<Here>(st, { kind: "here", at: Math.max(now, (had?.at ?? 0) + 1), f, ...(st.typed && { rec: st.typed }), ...(d && { desc: d }) });
  return { ...st, book: { ...st.book, here: [...st.book.here.filter((x) => x.by !== st.id), h] } };
}
const by = <T extends object>(all: T[]) => all.map((x) => [hashOf(x), x] as const).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, x]) => x);
/** What lies at the current place, always in the same order, so two devices that hold the same write the same. */
const sendable = (p: Packet): Packet => ({ book: { ...(Object.fromEntries(Object.entries(p.book).map(([k, l]) => [k, k === "known" ? l : by(l as object[])])) as Book) }, old: [...p.old].sort(), orders: by(p.orders), mk: p.mk });
/** What a device that hasn't followed yet needs: the removals, the key for them and who gives it. */
const forward = (st: State, notes: boolean) => ({ book: { ...EMPTY, ...(notes && { notes: st.book.notes }), outs: st.book.outs.filter((o) => st.f.includes(hashOf(o))), links: linksOf(st), gives: st.book.gives, yes: st.book.yes } });

/** Writes this device's list to its place and takes in what others wrote there meanwhile. */
async function write(st: State, io: Rooms, now: number, orders?: (now: Signed[]) => Signed[], keepIt?: (o: Signed) => boolean): Promise<State> {
  const s = place(st.key!);
  let out = st;
  await edit(io(s), s, (v) => {
    const cur = packet(v);
    out = taken({ ...st, old: [...new Set([...st.old, ...cur.old])].filter((k) => k !== st.key), mk: { ...cur.mk, ...st.mk } }, [cur], now);
    out = { ...out, orders: ordersOf(st.orders, cur.orders) };
    if (orders) out = { ...out, orders: ordered(out.orders, orders, keepIt) };
    const next = sendable({ ...out, book: { ...out.book, first: sharedFirst(keyOf(st), cur.book.first, out.book.first), known: {} } });
    return canon(next) === canon(cur) ? undefined : next;
  });
  return out;
}
/** `f` for each, six at a time: one after another, every step waited for the slowest relay, and a removal took minutes. */
async function each<T, R>(l: T[], f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < l.length; i += 6) out.push(...(await Promise.all(l.slice(i, i + 6).map(f))));
  return out;
}
/** Keeps what was worked out from `was`, unless a step of this device's person (a removal, a yes) went in meanwhile: that one stands, and the next round goes on from it. */
const keeps = (keep: Keep, was: string, next: State) => canon(keep.get()) === was && (keep.set(apply(next)), true);
/** The state of a device that is on the list. */
const enrolled = (keep: Keep) => { const st = current(keep.get()); if (!st?.key) throw new Error("The device list isn't there: try again"); return st; };
/** A step of this device's person that goes to the relay: `make` says what it changes. What went in here while it was sent (a removal) stands, and the step is made again on top of it: a state read before a wait is never written back. */
async function step(keep: Keep, io: Rooms, now: number, make: (st: State) => State): Promise<State> {
  for (;;) {
    const st = enrolled(keep), was = canon(keep.get()), next = await write(make(st), io, now);
    if (keeps(keep, was, next)) return next;
  }
}
/** Looks after what others need from this device: that keys are on here, the recovery note, the answer to each new device, and the removals for whoever hasn't said it follows. */
async function upkeep(st: State, io: Rooms, now: number): Promise<Record<string, number>> {
  const on = room(st.code, "keys2"), late = behind(st.book, st.f, st.id);
  await each<() => Promise<unknown>, unknown>([
    () => edit(io(on), on, (v) => (isObj(v) ? undefined : { v: 2 })), () => note(st, io),
    ...(isOld(cardOf(st)) ? others(st) : st.f.length ? late : []).map((d) => () => box(st, io, pair(st, d.pub, st.id, d.id), true)), // one from 2.8.7 says there what it signs with
    ...late.filter((d) => !d.at).map((d) => () => welcome(st, io, d)),
    ...(st.f.length && (late.length || st.orders.length || !st.kept) ? st.old : []).map((k) => () => box(st, io, place(k), false)),
  ], (f) => f());
  const inbox = room(st.code, "inbox2"), saw: Record<string, number> = {}; // a request is as old as this device has known it: the other one's clock may be wrong
  await edit(io(inbox), inbox, (all) => {
    if (!isObj(all)) return undefined;
    for (const id of Object.keys(all)) saw[`ask:${id}`] = st.saw[`ask:${id}`] ?? now;
    const live = Object.entries(all).filter(([id]) => now - saw[`ask:${id}`]! < ASK && !listOf(st).has(id));
    return live.length < Object.keys(all).length ? Object.fromEntries(live) : undefined;
  });
  return saw;
}
/** Puts the removals this device follows into a box, beside what listed devices left there. An old place keeps its notes: whoever comes from there needs them to check who signed a removal. */
async function box(st: State, io: Rooms, s: Space, notes: boolean) {
  const mine = forward(st, notes), self = notes ? cardOf(st).sign : undefined;
  await edit(io(s), s, (v) => {
    const cur = packet(v), has = new Set([...cur.book.notes, ...cur.book.outs, ...cur.book.links, ...cur.book.gives, ...cur.book.yes].map(hashOf)), more = [...mine.book.notes, ...mine.book.outs, ...mine.book.links, ...mine.book.gives, ...mine.book.yes].filter((x) => !has.has(hashOf(x)));
    if (!more.length && (isObj(v) ? v.self : undefined) === self && ordersOf(cur.orders, st.orders).length === cur.orders.length) return undefined;
    const kept = take(st.book, cur.book, st.f), add = <T extends object>(a: T[], b: T[]) => [...new Map([...a, ...b].map((x) => [hashOf(x), x])).values()];
    return { ...(self && { self }), book: { ...cur.book, notes: notes ? mine.book.notes : cur.book.notes, outs: add(mine.book.outs, kept.outs), links: add(mine.book.links, cur.book.links.filter((l) => listOf(st).has(l.by))), gives: add(mine.book.gives, cur.book.gives.filter((g) => listOf(st).has(g.by))), yes: mine.book.yes }, orders: ordersOf(cur.orders, st.orders), ...(isObj(v) && v.late !== undefined && { late: v.late }) };
  });
}
/** Whether this library has device keys: said at an address made from the code, or by the list 2.8.7 left. */
async function present(io: Rooms, code: string) {
  const s = room(code, "keys2"), r = room(code, "ring");
  return isObj((await read(io(s), s)).v) || isRing((await read(io(r), r)).v);
}

/** The check code of this device's own key: what the approving device shows too. */
export const ownCheck = (st: State) => { const c = cardOf({ ...st, ...st.next }); return check(c.pub + c.sign); };
export const status = (raw: State | null): Status => { const st = current(raw); return !st ? "off" : st.revoked || (st.ask?.length && st.ask.every((q) => q.me)) ? "revoked" : !st.key ? "waiting" : st.ask?.length || st.lacks ? "held" : "on"; };
/** The second number, on both screens (ADR 0124): from the content key and the joining device's keys, so a list made by anyone else shows another one. */
const matchOf = (key: Uint8Array, keys: string) => six(sha256(cat(enc.encode("utopia/devices/v2/match"), key, unhex(keys)))).replace(/^.../, "$&-");
/** On the approving device: the number for a device it let in. */
export const matchFor = (st: State, id: string) => { const d = listOf(st).get(id)!; return matchOf(keyOf(st), d.pub + d.sign); };
/** On the joining device: the number for the key waiting to be used, or "". */
export const pendMatch = (raw: State) => { const st = current(raw)!, p = st.next?.pend ?? st.pend, c = cardOf({ ...st, ...st.next }); return p ? matchOf(unhex(p.key), c.pub + c.sign) : ""; };
/** The person compared the numbers (`shown` is the one they saw): the key is put to work. */
export function confirm(keep: Keep, shown: string, now = Date.now()): State {
  const st = current(keep.get()), p = st?.next?.pend ?? st?.pend;
  if (!st || !p || pendMatch(st) !== shown) throw new UserError("The number changed or there is nothing to confirm: sync again and compare");
  const { id, secret } = st.next ?? st, old = [...new Set([...p.old, ...(st.key ? known(st) : st.old)])].filter((k) => k !== p.key);
  keep.set(apply({ ...fresh(st.code, st.name), id, secret, key: p.key, old, past: old.map((k) => nameKey(unhex(k))), book: p.book, f: p.f, orders: p.orders, mk: p.mk, saw: Object.fromEntries([...list(p.book, p.f).keys()].map((k) => [k, now])), ...(st.ended && { ended: true as const }) }));
  return current(keep.get())!;
}
/** "They don't match": the key is dropped and this device stays out. */
export const refuse = (keep: Keep) => { const st = current(keep.get()); if (st) keep.set(st.next ? { ...st, next: undefined } : { ...st, pend: undefined, refused: true }); };
/** This device asks to join under a new key of its own, whatever happened to its place on the list. That place stays until another device has let it in; its data and changes stay in any case. */
export function joinAgain(keep: Keep) {
  const st = current(keep.get());
  if (!st) return;
  const { id, secret } = fresh(st.code, st.name), at = Date.now(), yes = signed<Move["yes"]>(tokSecret(secret), { kind: "moved", by: id, at, of: st.id });
  keep.set(st.key && !st.revoked ? { ...st, next: { id, secret, was: signed<Move>(tokSecret(st.secret), { kind: "move", by: st.id, at, to: id, yes }) } } : { ...fresh(st.code, st.name), id, secret, old: st.key ? known(st) : st.old, ...(st.ended && { ended: true as const }) });
}

/** Turns device keys on for this code: a new random K, a list with this device on it. Nothing else changes until the next sync writes the library into the new space. */
export async function enable(keep: Keep, code: string, io: Rooms, name: string, now = Date.now()): Promise<State> {
  const st = fresh(code, name), K = randomBytes(32), s = room(code, "keys2"), [{ rev }, on] = await Promise.all([read(io(s), s), present(io, code)]);
  if (on) throw new Error("Device keys are already on for this code: approve this device from one that has them");
  const next = here({ ...st, key: hex(K), saw: { [st.id]: now }, book: { ...EMPTY, first: [first(K, cardOf(st), now)] } }, now), had = keep.get();
  keep.set(next); // before the relay hears of it: with the key lost here, nobody could ever let a device in
  const blob = seal(s.key, { v: 2 }, s.id, rev + 1), back = (e: unknown) => { keep.set(had); throw e; };
  const sent = await io(s).put(rev, blob).catch(async (e) => (await io(s).get().then((g) => g.blob === blob, () => true)) || back(e)); // no answer: the relay may have it all the same, and where that can't be seen the key stays
  if (!sent) back(new Error("Another device changed the device list: try again"));
  apply(next);
  const kept = canon(keep.get());
  keeps(keep, kept, await write(next, io, now));
  return keep.get()!;
}

/** The answer to a device this one let in: the key and the list, sealed to it, where only its request says to look. */
async function welcome(st: State, io: Rooms, d: { id: string; pub: string }) {
  const s = room(st.code, `in/${d.id}`), k = nameKey(keyOf(st));
  await edit(io(s), s, (v) => (isObj(v) && v.k === k && v.by === st.id ? undefined : { k, by: st.id, sealed: wrap(d.pub, enc.encode(JSON.stringify({ key: st.key, f: st.f, ...sendable(st) })), `in:${d.id}`) }));
}
/** A device without a key: takes the one sent to it, which waits until its person compared the number, or asks to join. */
async function asking(st: State, me: { id: string; secret: string; was?: Move }, io: Rooms, now: number): Promise<Pend | undefined> {
  const s = room(st.code, `in/${me.id}`), v = (await read(io(s), s)).v, card = cardOf({ ...me, name: st.name });
  try {
    const got = tryParse<unknown>(dec.decode(unwrap(me.secret, (v as { sealed: string }).sealed, `in:${me.id}`)), null), p = packet(got), { key, f } = got as { key: string; f: string[] };
    if (hexKeys([key]).length && Array.isArray(f) && below(p.book, f) && list(p.book, f).get(me.id)?.sign === card.sign) return { key, f, ...p };
  } catch { /* not for us (yet) */ }
  const inbox = room(st.code, "inbox2");
  await edit(io(inbox), inbox, (all) => {
    const had = isObj(all) ? (all as Record<string, Request>) : {}, live = { ...had, [me.id]: { name: st.name, pub: card.pub, sign: card.sign, at: now, ...(me.was && { was: me.was }) } };
    return had[me.id] ? undefined : live;
  });
  return undefined;
}

/** What the others left: at this key's place, and in the box from each listed device. */
async function gather(st: State, io: Rooms): Promise<Packet[]> {
  return each([null, ...others(st)], async (d) => { const b = d ? pair(st, d.pub, d.id, st.id) : place(st.key!), v = (await read(io(b), b)).v; return { ...packet(v), ...(d && isObj(v) && typeof v.self === "string" && { self: { id: d.id, sign: v.self } }) }; });
}
/** Follows as far as no person is needed. `ask`: what is left for one. */
function settled(was: State, got: Packet[], now: number, alone: boolean): State {
  let st = was;
  for (let i = 0; i < 100; i++) {
    st = taken(st, got, now);
    const { ask, quiet } = questions(st.book, st.f, st.id, st.no), answered = ask.length && alone ? answeredFor(st.book, st.f, st.id, st.saw, now) : [];
    if (ask.length && !answered.length) return { ...st, ask };
    if (!quiet.length && !answered.length) break;
    st = follow(st, [...quiet, ...answered], now);
  }
  const rest = { ...st, ...(st.f.length > was.f.length && leaving(st)), ask: undefined, lacks: undefined };
  if (!listOf(st).has(st.id)) return { ...rest, lacks: "join" };
  const key = st.f.length ? handed(rest) : st.key;
  if (key) return key === st.key ? rest : { ...rest, ...leaving(st), key, old: known(st).filter((k) => k !== key), orders: st.orders.filter((o) => [o.by, (o.by as { id?: unknown } | undefined)?.id].includes(st.id)) }; // the others that go along lie at the new place; one given here meanwhile lies only at the old one
  return linksOf(rest).length ? { ...rest, lacks: true } : renewed(rest, now);
}
/** A removal made here that hasn't gone out for a day. */
const stuck = (st: State, now: number) => !!st.late && !st.late.ok && now - st.late.since > DAY;
/** A device without a key: asks to join, or holds the one it was sent until its person has compared the number. */
async function newcomer(keep: Keep, st: State, io: Rooms, now: number): Promise<Status> {
  const was = canon(keep.get());
  if (!st.refused) keeps(keep, was, { ...st, pend: await asking(st, st, io, now) });
  return status(keep.get());
}
/** The state for this code; undefined when device keys aren't on here or for this library. */
async function mine(keep: Keep, code: string, io: Rooms, name: string) {
  const st = current(keep.get());
  if (st?.code === code) return st;
  if (st) { apply({ ...st, key: undefined }); keep.set(null); }
  const on = await present(io, code), now = current(keep.get()), next = fresh(code, name);
  if (now?.code === code) return now; // turned on here while a slow relay answered: that key stands
  if (!on) return undefined;
  keep.set(next);
  return next;
}
/** After writing: what the others need. A key or list that is new here is looked after once more at the next round. */
async function cared(st: State, was: State, io: Rooms, now: number, due: boolean): Promise<State> {
  const sameAccount = st.key === was.key && !was.late;
  if (!due && sameAccount && st.f.length === was.f.length) return st;
  const saw = await upkeep(st, io, now).catch(() => undefined); // the next round tries again; it must not stop sync
  return saw ? { ...st, saw: { ...st.saw, ...saw }, kept: sameAccount ? now : 0, late: undefined } : st;
}

/**
 * Once per sync: take in what the others left, follow it or ask, and leave what they need. A device that never enrolled posts a request when this library has
 * device keys, then waits. `alone`: nobody sits at this device, another own one may answer for it.
 */
export async function round(keep: Keep, code: string, io: Rooms, name: string, now = Date.now(), alone = false): Promise<Status> {
  if (!(await mine(keep, code, io, name))) return "off";
  const was = canon(keep.get()), had = current(keep.get())!;
  if (had.revoked) return "revoked";
  if (!had.key) return newcomer(keep, had, io, now);
  const st = had.next ? { ...had, next: { ...had.next, pend: await asking(had, had.next, io, now) } } : had, away = now - (st.kept ?? 0), due = away >= KEEP || away < 0;
  if (stuck(st, now)) return keeps(keep, was, st), "held"; // its person says once more that it should go out
  const next = settled(st, await gather(st, io), now, alone);
  if (!keeps(keep, was, next)) return status(keep.get()); // the key is kept before anything is sent under it
  if (next.ask || next.lacks) return status(next);
  const kept = canon(keep.get());
  keeps(keep, kept, await cared(await write(giving(here(next, now), now), io, now), st, io, now, due));
  return status(keep.get());
}

/** The person's answer about the removals `by` made: a yes counts for exactly the ones that were on the screen (`shown`), a no for that device. */
export function answer(keep: Keep, by: string, yes: boolean, shown: string[], now = Date.now()): void {
  const st = current(keep.get()), q = st?.ask?.find((x) => x.by === by);
  if (!st || !q) throw new UserError("Nothing is waiting for a choice");
  if (!yes) return keep.set({ ...st, no: [...new Set([...st.no, by])], ask: st.ask!.map((x) => (x.by === by ? { ...x, no: true } : x)) });
  if (q.outs.some((h) => !shown.includes(h))) throw new UserError("That list changed: look again");
  if (q.me) return keep.set(apply({ ...st, revoked: true, ask: undefined, key: undefined, old: known(st) }));
  const next = follow({ ...st, no: st.no.filter((x) => x !== by) }, q.outs, now), { ask } = questions(take(next.book, EMPTY, next.f), next.f, next.id, next.no);
  keep.set({ ...next, ask: ask.length ? ask : undefined, ...(!ask.length && { lacks: true as const }) }); // the next round brings the key
}
/** Answers for a device nobody sits at, about removals this one follows itself. */
export async function answerFor(keep: Keep, io: Rooms, id: string, now = Date.now()) {
  const st = current(keep.get())!, d = others(st).find((x) => x.id === id);
  if (!d || st.ask) throw new UserError("Nothing is waiting for a choice");
  const yes = sign<Answer>(st, { kind: "yes", at: now, for: id, outs: [...st.f].sort() }), say = (x: State) => ({ ...x, book: { ...x.book, yes: [...x.book.yes, yes] } });
  await box(say(st), io, pair(st, d.pub, st.id, id), true);
  await step(keep, io, now, say);
}

/** Devices asking to join, with the check code to compare. */
export async function requests(raw: State, io: Rooms) {
  const st = current(raw)!, s = room(st.code, "inbox2"), all = (await read(io(s), s)).v, on = st.key ? listOf(st) : new Map();
  return Object.entries(isObj(all) ? (all as Record<string, Request>) : {}).filter(([id, r]) => isObj(r) && !on.has(id) && hexKeys([r.pub, r.sign]).length === 2 && idOf(r.pub, r.sign) === id).map(([id, r]) => ({ id, name: String(r.name).slice(0, 40), check: check(r.pub + r.sign), pub: r.pub }));
}
/** `st` with a device or recovery key on its list, and the current key for it. One already there is not added twice. */
const listed = (st: State, card: Card, note: object, now: number) => giving(listOf(st).has(card.id) ? st : { ...st, saw: { ...st.saw, [card.id]: now }, book: { ...st.book, notes: [...st.book.notes, sign<Note>(st, note as never)] } }, now);
/** Lets a waiting device in. The check code is what you compared; a request whose keys don't match it is refused. */
export async function approve(keep: Keep, io: Rooms, id: string, now = Date.now()): Promise<State> {
  const s = room(enrolled(keep).code, "inbox2"), all = (await read(io(s), s)).v, r = isObj(all) ? (all as Record<string, Request>)[id] : undefined;
  if (!r || hexKeys([r.pub, r.sign]).length !== 2 || idOf(r.pub, r.sign) !== id) throw new Error("That device is no longer asking");
  const card: Card = { id, name: String(r.name).slice(0, 40), pub: r.pub, sign: r.sign };
  const next = await step(keep, io, now, (st) => {
    if (st.ask) throw new UserError("One of your devices removed another. Answer that first, in Settings › Devices");
    if (overfull(st.book).includes(st.id)) throw new UserError("This device has let in 50 devices: approve this one on another");
    return listed(st, card, { kind: "in", at: now, card, ...(isMove(r.was) && { was: r.was }) }, now);
  });
  if (!listOf(next).has(id)) throw new Error("That device is no longer asking"); // removed while it was let in: it gets no key
  await welcome(next, io, card);
  await edit(io(s), s, (v) => (isObj(v) && id in v ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== id)) : undefined));
  return next;
}

/** Every content key this device knows for `code`, current first. */
export function contentKeys(raw: State | null, code: string): Uint8Array[] {
  const st = current(raw);
  return st && st.code === code && st.key ? known(st).map(unhex) : [];
}
/** Whom the devices `ids` let in: what the screen shows beside a removal. */
export const alongWith = (raw: State | null, ids: string[], now = Date.now()): Along[] => { const st = current(raw); return st?.key ? goesAlong(listOf(st), st.id, ids, st.saw, now) : []; };
/**
 * Removes devices: a fresh K, first on this device, then for the others. With them go the recovery keys they knew and whoever they let in that wasn't on the
 * screen (`shown`: every id that was). `stay`: the orders that go along (all of them). Returns the state; `late` in it says the relay hasn't got it yet.
 */
export async function revoke(keep: Keep, io: Rooms, id: string | string[], now = Date.now(), stay = (all: Signed[]) => all, shown?: string[]): Promise<State> {
  const ids = [id].flat();
  if (ids.includes(current(keep.get())!.id)) throw new Error("This device can't remove itself: remove it from another one");
  const got = await gather(enrolled(keep), io).catch((): Packet[] => []), was = enrolled(keep); // with what was done here meanwhile: another removal, an order
  const at = taken(was, got, now);
  if (!ids.length || ids.some((x) => !listOf(was).has(x) && !listOf(at).has(x))) throw new UserError("That device isn't on the list any more"); // a new key for the ones still there would look like a removal
  const orders = stay(ordersOf(was.orders, ...got.slice(0, 1).map((p) => p.orders)));
  const next = without({ ...at, orders, late: { since: now } }, ids, now, shown);
  keep.set(apply(next));
  const kept = canon(keep.get()), sent = await write(next, io, now).then(async (s) => (await upkeep(s, io, now), { ...s, late: undefined })).catch(() => next);
  keeps(keep, kept, sent);
  return sent;
}
/** The person says once more that a removal the relay hasn't got should go out. */
export const stillRemove = (keep: Keep) => { const st = current(keep.get()); if (st?.late) keep.set({ ...st, late: { ...st.late, ok: true } }); };

/** The orders on the relay now: at this device's place, and what a removed device answered at the earlier ones (`late`). Also for a device that was removed. */
export async function ordersAt(raw: State | null, io: Rooms) {
  const st = current(raw);
  if (!st) return [];
  const all: unknown[] = [];
  for (const [i, k] of [...(st.key ? [st.key] : []), ...st.old].entries()) { const s = place(k), { v } = await read(io(s), s); if (isObj(v)) all.push(...(i ? [] : [v.orders]), v.late); }
  return ordersOf(st.orders, ...all);
}
/** Adds orders or answers: `more` gets what is there, and is asked again when another device wrote meanwhile and what it made isn't there yet. Nothing takes one out but a removal (`revoke`). */
export async function addOrders(keep: Keep, io: Rooms, more: (now: Signed[]) => Signed[], keepIt?: (o: Signed) => boolean): Promise<Signed[]> {
  const st = current(keep.get())!, key = st.key ?? st.old[0];
  if (!key) throw new Error("The device list isn't there: try again");
  let made: Signed[] = [];
  const once = (all: Signed[]) => (made.length && ordersOf(all, made).length === ordersOf(all).length ? made : (made = more(all))); // a removal may have taken it along already
  if (st.key && !st.ask) {
    const was = canon(keep.get()), next = await write(st, io, Date.now(), once, keepIt);
    return !current(keep.get()) || keeps(keep, was, { ...next, kept: 0 }) ? next.orders : addOrders(keep, io, once, keepIt); // the list moved on: it goes to the new place too
  }
  const s = place(key), orders = (v: unknown) => (isObj(v) ? ordersOf(v.orders, v.late) : []);
  return orders(await edit(io(s), s, (v) => ({ ...(isObj(v) && v), late: ordered(orders(v), once, keepIt) })));
}

const groups = (h: string) => h.match(/.{4}/g)!.join("-");
/** A new printable recovery key (128 bits as 8 groups of 4 hex). An earlier one ends with it, and the content key it opened. Shown once: it is not kept on this device, and it counts for the screens once part of it was typed back (`typedBack`). */
export async function addRecovery(keep: Keep, io: Rooms, now = Date.now()): Promise<string> {
  const was = current(keep.get())!, had = [...listOf(was).values()].filter((d) => d.rec).map((d) => d.id);
  if (was.ask) throw new UserError("One of your devices removed another. Answer that first, in Settings › Devices");
  if (had.length) await revoke(keep, io, had, now, undefined, [...listOf(was).keys()]);
  const seed = newSeed(), card = recOf(seed), next = await step(keep, io, now, (st) => listed({ ...st, typed: undefined, mk: { ...st.mk, [card.id]: hex(recMac(seed)) } }, card, { kind: "rec", at: now, card, f: mark(st.f) }, now));
  if (!listOf(next).has(card.id)) throw new Error("Another device changed the device list: try again"); // ended while it was made
  await note(next, io);
  return groups(hex(seed));
}
/** The end of a new recovery key, typed back on the device that made it: from now on the screens say there is one. */
export async function typedBack(keep: Keep, io: Rooms, printed: string, now = Date.now()) {
  if (!isRecovery(current(keep.get())!, printed)) return false;
  return isRecovery(await step(keep, io, now, (st) => (isRecovery(st, printed) ? here({ ...st, typed: recoveryOf(listOf(st))!.id }, now) : st)), printed);
}
/** The recovery key typed in instead of an unlock: right or wrong. This device knew it from now on, so it ends when this device goes. */
export async function typedIn(keep: Keep, io: Rooms, text: string, now = Date.now()) {
  const st = current(keep.get())!, id = recoveryOf(listOf(st))?.id;
  if (!id || !isRecovery(st, text)) return false;
  const said = (x: State) => x.book.notes.some((n) => n.kind === "typed" && n.by === x.id && n.id === id);
  if (!said(st)) await step(keep, io, now, (x) => (said(x) ? x : { ...x, book: { ...x.book, notes: [...x.book.notes, sign<Note>(x, { kind: "typed", at: now, id } as never)] } }));
  return true;
}

const ENDED = "This recovery key has ended. Approve this device from one that still works, or start over with a new sync code";
/** What the note at the recovery key's own address gives: the code, the keys, and the list with this device let in. */
async function byNote(seed: Uint8Array, n: { code: string; keys: string[]; list: { book: Book; f: string[] } }, io: Rooms, name: string, now: number): Promise<State> {
  const card = recOf(seed), secret = hex(recSecret(seed)), me = fresh(n.code, name), start: State = { ...me, key: n.keys[0]!, old: n.keys.slice(1), book: shaped(n.list.book), f: n.list.f, mk: { [card.id]: hex(recMac(seed)) } };
  const got = await gather(start, io), st = taken(start, got, now), on = listOf(st), unread = got.some((p) => p.book.outs.some((o) => on.get(o.by)?.sign === "")); // a removal whose signer hasn't said its signing key yet
  if (unread || !on.has(card.id) || st.book.outs.some((o) => { const all = below(st.book, [hashOf(o)]); return !!all && !list(st.book, [...new Set([...st.f, ...all])]).has(card.id); })) throw new UserError(ENDED);
  const lets = signed<Note>(recSign(seed), { kind: "in", by: card.id, at: now, card: cardOf(me) } as never), given = st.book.gives.filter((g) => g.to === card.id).flatMap((g) => { try { return [hex(unwrap(secret, g.wrap, `give:${g.k}:${g.to}`))]; } catch { return []; } });
  return { ...st, old: [...new Set([...st.old, ...given])].filter((k) => k !== st.key), book: { ...st.book, notes: [...st.book.notes, lets] } };
}
/** The same from what 2.8.7 left. */
async function by287(seed: Uint8Array, io: Rooms, name: string, now: number, anyway: boolean): Promise<State> {
  const f = await found287(seed, io, anyway), s = place(f.key);
  if (packet((await read(io(s), s)).v).book.outs.length) throw new UserError(ENDED); // it ends with the first removal, and nothing here could check who made one
  if (!anyway) throw new Doubt(UNSURE);
  return { ...carried(fresh(f.code, name), f.key, f.ring, now), unchecked: true };
}
/**
 * All devices lost: the recovery key finds its sealed note on the relay (code, K, the list), and lets this device in. The relay is blind: it sees an address made
 * from the key's public half. Returns the code to sync with; remove the lost devices afterwards so a new K replaces the one they know.
 */
export async function recover(keep: Keep, text: string, io: Rooms, name: string, now = Date.now(), anyway = false): Promise<string> {
  const seed = seedOf(text);
  if (!seed) throw new Error("That isn't a recovery key: 32 letters and digits (a–f, 0–9) in groups of four");
  const s = recSpace(recOf(seed).pub), v = (await read(io(s), s)).v, n = isObj(v) && typeof v.sealed === "string" ? openNote(text, v.sealed) : undefined, list = n?.list;
  if (v !== undefined && !list) throw new Doubt(NO_PROOF);
  const st = list ? await byNote(seed, { ...n!, list }, io, name, now) : await by287(seed, io, name, now, anyway);
  const next = await write(here({ ...st, saw: { ...st.saw, [st.id]: now } }, now), io, now);
  keep.set(apply(next));
  return next.code;
}

/** What the Devices screen lists: this device first, then the rest by when they joined; the recovery key shown apart. */
export const devices = (raw: State | null) => {
  const st = current(raw), now = Date.now(), on = st ? listOf(st) : new Map<string, never>(), seen = new Map(st?.book.here.map((h) => [h.by, h.at]));
  return devicesOf(on).sort((x, y) => (x.id === st!.id ? -1 : y.id === st!.id ? 1 : x.at - y.at)).map((d) => ({ id: d.id, name: d.name, seen: seen.get(d.id) ?? 0, me: d.id === st!.id, by: on.get(d.by ?? "")?.name ?? "", fresh: now - d.at < 6e5, match: st!.key && d.by === st!.id && now - d.at < DAY ? matchFor(st!, d.id) : "" }));
};
/** Devices that haven't said they follow the last removal, with when they were last heard from: until they do, the removed one can read what they send. */
export const waiting = (raw: State | null) => { const st = current(raw); return st?.key && st.f.length && !st.ask ? behind(st.book, st.f, st.id).map(({ id, name, at }) => ({ id, name, at })) : []; };
export const tooMany = (raw: State | null) => { const st = current(raw); return st?.key ? overfull(st.book).filter((id) => id !== st.id).map((id) => listOf(st).get(id)?.name ?? "") : []; };
const facts = (d: Desc) => canon({ ...d, at: undefined, id: undefined });
/** Each device's descriptor by its id, as it signed it. */
export const descriptors = (raw: State | null): Record<string, Desc> => { const st = current(raw); return st?.key ? Object.fromEntries(st.book.here.filter((h) => h.desc && listOf(st).has(h.by)).map((h) => [h.by, h.desc as Desc])) : {}; };
/** Says what this device is, only when its facts differ from what it said. Returns whether it wrote. */
export async function publish(keep: Keep, io: Rooms, d: Desc, now = Date.now()): Promise<boolean> {
  const was = canon(keep.get()), st = current(keep.get());
  if (!st?.key || st.ask || st.lacks) return false;
  const next = here(st, now, { ...d, id: cardOf(st).pub, at: now });
  if (next === st) return false;
  return keeps(keep, was, await write(next, io, now));
}
/** The secret this device signs passes with (ADR 0047), the one it signs the list with. */
export const signer = (raw: State | null): string | null => { const st = current(raw); return st?.key ? tokSecret(st.secret) : null; };
/** The keys that may start a chain of passes: this person's devices. */
export const roots = (raw: State | null): string[] => { const st = current(raw); return st?.key ? devicesOf(listOf(st)).flatMap((d) => (d.sign ? [d.sign] : [])) : []; };

/**
 * Overwrites an old code-derived relay copy so the code no longer opens a readable copy of the library, but only when the new space provably holds
 * everything the old copy did (merging the old into the new changes nothing). Anything else leaves the old copy alone: nothing is ever lost.
 * Returns whether it was overwritten.
 */
export async function retire(old: Io, from: Space, now: Io, to: Space): Promise<boolean> {
  try {
    const g = await old.get(); // before it is read: what a device puts there meanwhile makes the write below fail
    if (g.blob?.startsWith(SPENT) && g.blob.length === SPENT.length + 32) return true; // done before, and the answer was lost
    const [theirs, mine] = [await content(old, from), await content(now, to)];
    if (!theirs) return true;
    if (!mine) return false;
    const alone = crdt.load(), both = crdt.load();
    const w = crdt.wire(mine), v = { ...w, crdt: crdt.withHeld(theirs) }; // the old copy as it lies there: `wire` would put this month and this device's name in it, later than the new space has them
    for (const [into, c] of [[alone, w], [both, w], [both, v]] as const) crdt.take(into, c, undefined, { mirror: true });
    for (const s of [alone, both]) crdt.compact(s); // old marks of deletes that only the old copy still has are no content
    if (!crdt.equal(alone, both)) return false;
    return await old.put(g.rev, SPENT + hex(randomBytes(16)));
  } catch { return false; }
}
const SPENT = "75743400"; // "ut4\0", then noise: an old build opens it as "update this device"
/** Everything a space holds (snapshot and deltas on a log relay, else its one blob) as a store; null when empty. */
async function content(io: Io, s: Space) {
  const st = crdt.load();
  if (io.pull) {
    const got = await io.pull(0);
    if (!got.rev) return null;
    if (got.snap) crdt.take(st, openFor(s, got.snap.blob, got.snap.rev), undefined, { mirror: true });
    for (const d of got.deltas ?? []) crdt.take(st, { crdt: openDelta(s.key, d.blob, s.id, d.rev) }, undefined, { mirror: true });
    return st;
  }
  const g = await io.get();
  if (!g.blob) return null;
  crdt.take(st, openFor(s, g.blob, g.rev), undefined, { mirror: true });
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

// Jobs (ADR 0046) ride the list: a value sealed to ONE device's key (only it can open it), and MACed with K (only a device on the list could have made it).
/** Whether `id` is a listed device (a recovery key is not a device). */
export const inRing = (raw: State, id: string) => { const d = listOf(current(raw)!).get(id); return !!d && !d.rec; };
export const sealFor = (raw: State, to: string, v: unknown): string => {
  if (!inRing(raw, to)) throw new Error("That isn't one of your devices");
  return wrap(listOf(current(raw)!).get(to)!.pub, enc.encode(JSON.stringify(v)), `job:${to}`);
};
/** Throws when `sealed` was made for another device or was changed. */
export const openOwn = (st: State, sealed: string): unknown => JSON.parse(dec.decode(unwrap(st.secret, sealed, `job:${st.id}`)));
export const ringMac = (st: State, v: unknown) => macOf(keyOf(st), v);

// A paired watch that holds its own key but is not in the ring (ADR 0057): the same seal (x25519, HKDF, AES-GCM), to a bare public key.
export const newKey = () => { const secret = hex(randomBytes(32)); return { secret, pub: hex(x25519.getPublicKey(unhex(secret))) }; };
export const sealToKey = (pub: string, v: unknown, ctx: string): string => wrap(pub, enc.encode(JSON.stringify(v)), ctx);
/** Throws when `sealed` was made for another key or was changed. */
export const openWithKey = (secret: string, sealed: string, ctx: string): unknown => JSON.parse(dec.decode(unwrap(secret, sealed, ctx)));
