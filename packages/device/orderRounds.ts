// The orders between one's own devices, carried out (ADR 0172). orders.ts says what counts; here they are read from the device list before anything is sent or taken,
// obeyed, answered, and given. A device being erased leaves its unsent changes sealed for the others, and its last word, in a box of its own on the relay.
import { load } from "@utopia/util/loadPort";
import { log } from "@utopia/net/log";
import { holds, relayDay, setHeld } from "@utopia/net/manage";
import { heldBy, type HeldBy } from "@utopia/net/rules";
import * as crdt from "@utopia/runtime/session/crdt";
import type { Json } from "@utopia/a2ui/types";
import { open, seal } from "@utopia/runtime/session/sync";
import { keyOf, keygen } from "@utopia/spec/sign";
import { canCheck } from "@utopia/sync/applock";
import { giveOrders, joining, keep, orders as onRelay, rooms } from "@utopia/sync/devicesync";
import { keepBack } from "@utopia/sync/hold";
import { derive, edit, listOf, ordersOf, read as readBox, tokSecret, unhex, unwrap, wrap, type Signed, type State } from "@utopia/sync/keybox";
import { utcDay } from "@utopia/util/date";
import { isWeb } from "@utopia/util/platform";
import { UserError, w } from "@utopia/util/say";
import { ls, readJson, writeJson } from "@utopia/util/store";
import { isOn, need } from "@utopia/util/switches";
import { counted, type Days } from "@utopia/util/time";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { getHlcFunctions } from "tinybase";
import { notTheirList } from "./notTheirs";
import { library } from "./device";
import { namedOwn } from "./mediaStore";
import { PHONE_FIND } from "@utopia/sync/osSearch";
import { answerWith, lastWord, mayOrder, nextOrder, readEntries, settled, shown, turn, wordIn, type Answer, type Did, type Order, type Said, type Turn, type What } from "./orders";

/** The switch each order belongs to. */
const PART_OF = { lock: "managed", unlock: "managed", erase: "erase" } as const, follows = (o: { what: What }) => isOn(PART_OF[o.what]);
type Cfg = { relay: string; code: string };
type Card = { name: string; sign: string };
/** What this device keeps beside the list, across restarts and in no backup: the highest number it saw or gave, who it ever knew (a removed one's answer still counts), and the last words read. */
type Mine = { top: number; cards: Record<string, Card>; orders: Order[]; answers: Answer[]; words: Record<string, Said>; taken: string[]; no: Record<string, number>; days?: Days & { order: string }; tries?: number; /** orders to this device that came while their kind was switched off: never carried out, also once it is on; giving a new one asks anew */ passed?: string[] };
const AT = "utopia:orders", PACKET = "utopia:packet", NONE: Mine = { top: 0, cards: {}, orders: [], answers: [], words: {}, taken: [], no: {} };
const mine = (): Mine => ({ ...NONE, ...readJson<Partial<Mine>>(AT, {}) });
const save = (m: Mine) => { if (!writeJson(AT, m)) throw new UserError("Couldn't keep a copy on this device"); };
const state = (c: Cfg | null): State | null => { const st = keep.get(); return st && c && st.code === c.code && (st.key || st.old.length) ? st : null; };
const listed = (st: State) => { const on = listOf(st); return (id: string) => on.has(id) && !on.get(id)!.rec; };

/** The orders as they are now, out of the list and what this device kept; those that are over left out. */
function view(st: State, m: Mine, entries: unknown[]) {
  const cards = new Map(Object.entries({ ...m.cards, ...Object.fromEntries([...listOf(st)].filter(([, d]) => d.sign && !d.rec).map(([id, d]) => [id, { name: d.name, sign: d.sign }])) }));
  const got = readEntries([...entries, ...m.orders, ...m.answers], cards), over = settled(got.orders, got.answers, listed(st)), stays = <T extends { id?: string; order?: string }>(x: T) => !over.has((x.id ?? x.order)!);
  const orders = got.orders.filter(stays), answers = got.answers.filter(stays), top = Math.max(m.top, 0, ...got.orders.filter((o) => listed(st)(o.by.id)).map((o) => o.n));
  return { ...m, top, cards: Object.fromEntries(cards), orders, answers };
}
/** Adds one entry to the list, dropping what is over and what nobody listed signed. `make` is asked again when another device wrote meanwhile. */
async function add(c: Cfg, st: State, m: Mine, make: (now: Mine) => Order | Answer): Promise<Mine> {
  let next = m;
  const known = new Set([...m.orders.map((o) => o.signature), ...m.answers.map((a) => a.signature)]), was = new Set(ordersOf(st.orders).map((o) => o.signature));
  const all = await giveOrders(c, (now) => { next = view(st, m, now); return [make(next) as unknown as Signed]; }, (o) => known.has(o.signature) || !was.has(o.signature)); // what is new since this device read stays: it is judged at the next reading
  next = view(st, next, all);
  save(next);
  return next;
}
const say = (c: Cfg, st: State, m: Mine, o: Order, did: Did, now: number) => add(c, st, m, (x) => answerWith(x.answers, o, did, st.id, tokSecret(st.secret), now));

const sameAnswer = (a: Answer | undefined, d: Did) => a?.did === d.did && a.days === d.days && a.why === d.why;
/** What there is to say: about the order in force, and about those that were called off or refused here. */
function replies(me: string, m: Mine, t: Turn): [Order, Did][] {
  const of: Partial<Record<Turn["do"], Did["did"]>> = { lock: "locked", confirm: "confirm", wait: "waits", stay: "stays" }, did = of[t.do];
  const now: [Order, Did][] = "order" in t && did ? [[t.order, { did, ...("days" in t && { days: t.days }), ...("why" in t && { why: t.why }) }]] : [];
  const free = t.do === "open" ? m.orders.filter((o) => o.to === me && (o.what === "unlock" || (o.what === "erase" && o.n <= (m.no[o.by.id] ?? -1)))).map((o): [Order, Did] => [o, { did: o.what === "unlock" ? "opened" : "kept" }]) : [];
  return [...now, ...free].filter(([o, d]) => follows(o) && !sameAnswer(m.answers.find((a) => a.order === o.id), d));
}
/** Nobody else of the person's has everything: this device never finished a round, or no other one is free. */
const onlyCopy = (st: State, m: Mine) => !readJson<number>("utopia:syncAt", 0) || ![...listOf(st).values()].some((d) => !d.rec && d.id !== st.id && !shown(d.id, m.orders, m.answers, listed(st), m.words));

const HOLD: Partial<Record<Turn["do"], HeldBy["why"]>> = { confirm: "confirm", wait: "waits" };
function hold(t: Turn, by: string, now: number) {
  const had = holds();
  if (t.do === "open") return void (had && !had.erase && setHeld(null));
  const h: HeldBy = { by, at: had?.at ?? now, ...(t.do === "stay" ? { why: t.why } : HOLD[t.do] && { why: HOLD[t.do] }), ...(t.do === "wait" && { days: t.days }) };
  if (JSON.stringify(h) !== JSON.stringify(had)) setHeld(h);
}
/** The round just read the list, with the orders in it; the places of removed devices are asked on their own. */
const current = async (c: Cfg, st: State) => view(st, mine(), st.key && !st.ask?.length && Object.keys(mine().cards).every(listed(st)) ? st.orders : await onRelay(c));
/** What counts for this device now, with the days it has been on since an order that waits. */
async function whatNow(c: Cfg, st: State, kept: Mine, now: number): Promise<[Turn, Mine]> {
  const late = kept.orders.filter((o) => o.to === st.id && !follows(o)).map((o) => o.id), m = late.length ? { ...kept, passed: [...new Set([...(kept.passed ?? []), ...late])].slice(-200) } : kept;
  const facts = { me: st.id, orders: m.orders, answers: m.answers, listed: listed(st), question: !!st.ask?.length, no: m.no, unlock: await canCheck(), only: onlyCopy(st, m), passed: m.passed }, t = turn({ ...facts, seen: 0 });
  if (t.do !== "wait" && t.do !== "stay") return [t, m];
  const was = m.days?.order === t.order.id ? m.days : undefined, day = utcDay(now), said = was?.day === day ? null : await relayDay(c.relay);
  const days = was && said === null ? was : { ...counted(was, day, said ?? "", `erase:${st.id}:${t.order.id}`), order: t.order.id };
  return [turn({ ...facts, seen: days.n - 1 }), { ...m, days }];
}
/** Reads the orders and does what they say. Returns whether this device is locked now. */
async function obey(c: Cfg, now: number): Promise<boolean> {
  const st = state(c);
  if (!st || !rooms(c.relay)) return lockedByOwn();
  const was = mine(), [t, seen] = await whatNow(c, st, await current(c, st), now);
  let m = seen;
  save(m);
  tell(st.id, was, m);
  if (t.do === "open" && t.both) crossed(was, m, t.both);
  hold(t, "order" in t ? t.order.by.name : "", now);
  if (t.do === "erase") { await eraseFor(c, st, m, t.order, now); return true; }
  if (t.do !== "open") poll();
  for (const [o, d] of replies(st.id, m, t)) m = await say(c, st, m, o, d, now);
  await lastWords(c, st, m);
  return t.do !== "open";
}
/** The round's first step: follows the device list, then the orders in it, whatever the list says. Nothing is sent or taken by a device that is locked. */
export async function ownOrders(c: Cfg, follow: () => Promise<void>, now = Date.now()): Promise<void> {
  const bad = await follow().then(() => undefined, (e: unknown) => e as Error);
  const locked = await obey(c, now).catch((e) => { log("", "sync", `orders: ${(e as Error).message}`); return lockedByOwn(); });
  if (locked) throw new UserError("This device is locked. Unlock it from any of your other devices");
  if (bad) throw bad;
  notTheirList();
}
/** Locked by one of the person's own devices, not by a workspace's owner (which ends by the owner's word, so that round has to run). */
export const lockedByOwn = () => !!heldBy() && !heldBy()!.ws;
/** Throws while this device is locked by one of its person's own, or was put on its manager's own list: nothing goes out by another way either (nearby, folder, a share). */
export function notHeld() { if (lockedByOwn()) throw new UserError("This device is locked. Unlock it from any of your other devices"); notTheirList(); }

// ---- the packet ----
/** `data`: the changes, sealed in parts; `key` opens the box, `secret` signs the last word there. It stays when everything else goes, and leaves once it was read back. */
type Packet = { v: 1; changes: number; lost: number; files: number; relay: string; key: string; secret: string; order: string; me: string; wraps: Record<string, string>; data: string[]; days?: Days };
const PART = 262_144, STEP = 65_536, ctx = (o: string) => `utopia/packet/${o}`, spot = (key: string, i: number) => derive(unhex(key), `utopia/packet/v1/${i}`), [, , , decode] = getHlcFunctions();
type Cells = Record<string, [Record<string, [Record<string, [unknown, string]>]>]>;
type Cell = [table: string, row: string, key: string, cell: [unknown, string]];
function touched(content: Json, unsent: Set<string>, since: number): Cell[] {
  const [[tables] = [{}]] = content as unknown as [[Cells]];
  const all = ["j", "k"].flatMap((t) => Object.entries(tables[t]?.[0] ?? {}).flatMap(([r, row]) => Object.entries(row?.[0] ?? {}).map(([k, cell]): Cell => [t, r, k, cell])));
  return all.filter(([, r, k, cell]) => unsent.has(`${r}\0${k}`) || decode(cell[1])[0] >= since);
}
/** The cells of a store no finished round has carried, and any touched since a day before the last one: too many do no harm, whoever takes them in sees only what is new there. Newest first, up to `room` characters. */
export function unsentIn(content: Json, unsent: Set<string>, since: number, room: number): { content: Json; changes: number; lost: number } {
  const all = touched(content, unsent, since);
  all.sort((a, b) => (a[3][1] < b[3][1] ? 1 : -1));
  const [[tables] = [{}]] = content as unknown as [[Cells]], out: Cells = { d: tables.d ?? [{}] } as Cells;
  let used = 0, n = 0;
  for (const [t, r, k, cell] of all) {
    used += r.length + k.length + JSON.stringify(cell).length;
    if (used > room) break;
    n++;
    ((out[t] ??= [{}])[0][r] ??= [{}])[0][k] = cell;
  }
  return { content: [[out], [{}], 1] as unknown as Json, changes: n, lost: all.length - n };
}
/** The unsent changes sealed for every own device that is free, put away and read back. Without room or a way to seal them it throws; after three tries it goes on without them and says so. */
function pack(c: Cfg, st: State, m: Mine, o: Order): Packet {
  const had = readJson<Packet | null>(PACKET, null);
  if (had?.order === o.id) return had;
  const last = readJson<number>("utopia:syncAt", 0), cells = readJson<{ cells?: [string, string][] }>("utopia:unsent", {}).cells ?? [], sent = new Set([...readJson<string[]>("utopia:blobs", []), ...readJson<string[]>("utopia:files", [])]);
  const all = (room: number) => unsentIn((library.nearWire() as { crdt: Json }).crdt, new Set(cells.map(([r, k]) => `${r}\0${k}`)), last ? last - 864e5 : 0, room);
  const got = (m.tries ?? 0) < 3 ? all(isWeb() ? 1e6 : 16e6) : { content: null, changes: 0, lost: all(0).lost };
  const one = randomBytes(32), text = JSON.stringify(got.content), full = text.padEnd(Math.ceil(text.length / STEP) * STEP), key = bytesToHex(randomBytes(32));
  const to = [...listOf(st).values()].filter((d) => !d.rec && d.id !== st.id && !shown(d.id, m.orders, m.answers, listed(st), m.words));
  const p: Packet = { v: 1, changes: got.changes, lost: got.lost, files: [...namedOwn()].filter((n) => !sent.has(n)).length, relay: c.relay, key, secret: keygen().secret, order: o.id, me: st.id,
    wraps: got.changes ? Object.fromEntries(to.map((d) => [d.id, wrap(d.pub, one, ctx(o.id))])) : {}, data: got.changes ? Array.from({ length: Math.ceil(full.length / PART) }, (_, i) => seal(one, full.slice(i * PART, (i + 1) * PART), ctx(o.id), i)) : [] };
  if (!writeJson(PACKET, p) || readJson<Packet | null>(PACKET, null)?.data.length !== p.data.length) { ls().removeItem(PACKET); throw new UserError("Couldn't keep a copy on this device"); }
  return p;
}
async function eraseFor(c: Cfg, st: State, m: Mine, o: Order, now: number) {
  let p: Packet;
  try { p = pack(c, st, m, o); } catch (e) { save({ ...m, tries: (m.tries ?? 0) + 1 }); poll(); throw e; }
  if (!m.answers.some((a) => a.order === o.id && a.did === "erasing")) await say(c, st, m, o, { did: "erasing", box: { key: p.key, sign: keyOf(p.secret) } }, now); // it must be there before the keys go
  setHeld({ by: o.by.name, at: heldBy()?.at ?? now, erase: true });
  if (!(await finishErase()).length) await new Promise<never>(() => undefined); // Utopia starts anew now: nothing more of this round may run or write a line
}
/** Erases, or goes on with it, and says so; only when nothing is left does this device call itself erased, and start anew. */
export async function finishErase(): Promise<string[]> {
  const left = await (await load("erase")).eraseAll();
  await sendPacket(left).catch(() => undefined); // not sent: it stays and goes later. No log line here, an erased device holds nothing but the packet
  poll();
  if (left.length) return left;
  for (const k of Array.from({ length: ls().length }, (_, i) => ls().key(i) ?? "")) if (k.startsWith("utopia") && k !== PACKET && k !== "utopia:erased" && k !== "utopia:wiped" && k !== PHONE_FIND) ls().removeItem(k); // what sending it wrote: the relay's address, a log line. The mark is eraseAll's: the next start says "Erased" by it
  (await import("expo")).reloadAppAsync("Erased").catch(() => undefined);
  return left;
}
const WAITS = 90; // days this device was on: after that the packet goes, nobody fetches it any more
/** The sealed changes first, then the word that says how the erase went. */
async function upload(p: Packet, io: NonNullable<ReturnType<typeof rooms>>, left: string[]) {
  const put = async (i: number, v: Json) => { const s = spot(p.key, i), at = io(s); await edit(at, s, () => v); if (JSON.stringify((await readBox(at, s)).v) !== JSON.stringify(v)) throw new UserError("Sync kept colliding: try again"); };
  for (const [i, part] of p.data.entries()) await put(i + 1, part);
  const word = lastWord(p.secret, { order: p.order, did: left.length ? "left" : "erased", ...(left.length && { left: left.slice(0, 20) }), ...(!left.length && ls().getItem(PHONE_FIND) !== null && { searchUnconfirmed: true }), sealed: p.changes, lost: p.lost, files: p.files, at: Date.now() });
  await put(0, { word, wraps: p.wraps, parts: p.data.length } as unknown as Json);
}
/** Puts what is left of an erased device into its box, reads it back, and only then forgets it. */
export async function sendPacket(left: string[] = []): Promise<boolean> {
  const p = readJson<Packet | null>(PACKET, null), io = p && rooms(p.relay);
  if (!p || !io) return false;
  const said = await relayDay(p.relay), days = said === null && p.days ? p.days : counted(p.days, utcDay(), said ?? "", "packet");
  if (days.n > WAITS) { ls().removeItem(PACKET); return false; }
  if (days !== p.days) writeJson(PACKET, { ...p, days });
  await upload(p, io, left);
  if (!left.length) ls().removeItem(PACKET);
  return true;
}
/** Reads the boxes of devices being erased: what they say, and the changes sealed for this device, which wait under "Changes held back". */
async function lastWords(c: Cfg, st: State, m: Mine) {
  for (const a of m.answers.filter((x) => x.did === "erasing" && x.by !== st.id && m.words[x.order]?.did !== "erased")) {
    const io = rooms(c.relay)!, at = (i: number) => { const s = spot(a.box!.key, i); return readBox(io(s), s); }, head = (await at(0)).v as { word?: unknown; wraps?: Record<string, string>; parts?: number } | undefined, word = wordIn(head?.word, a);
    if (!word) continue;
    const mineToo = head!.wraps?.[st.id];
    if (mineToo && !m.taken.includes(a.order)) {
      const one = unwrap(st.secret, mineToo, ctx(a.order)), parts = await Promise.all(Array.from({ length: Math.min(head!.parts ?? 0, 200) }, async (_, i) => open(one, (await at(i + 1)).v as string, ctx(a.order), i) as string));
      keepBack(crdt.load(readJson<crdt.Content | undefined>("utopia:crdt", undefined)), JSON.parse(parts.join("")) as Json);
      m = { ...m, taken: [...m.taken, a.order].slice(-50) };
    }
    m = { ...m, words: { ...m.words, [a.order]: word } };
    save(m);
  }
}

// ---- while locked, or with a packet still here ----
/** This device is held, or something of an erase is left on it: what now? Asked at the start of the shell and by the clock below, nowhere else decided. Names what couldn't be erased. */
export async function heldNow(): Promise<string[]> {
  if (heldBy()?.erase) return finishErase();
  if (lockedByOwn()) await library.sync(); // its round reads the orders
  else {
    await (await load("erase")).goOnErasing(); await sendPacket(); // a workspace half erased; then what an erased device left sealed for the others
    if (heldBy()) await library.sync(); // locked by a workspace's owner: the unlock comes in this round, also for who has no sync of their own
  }
  return [];
}
let timer: ReturnType<typeof setInterval> | undefined;
/** A locked device shows no app that would sync, so it asks by itself, until it is open and nothing is left to send. */
export function poll(every = 30_000) {
  if (timer || !(heldBy() || ls().getItem(PACKET))) return;
  timer = setInterval(() => {
    if (!heldBy() && !ls().getItem(PACKET)) return void (clearInterval(timer), (timer = undefined));
    void heldNow().catch(() => undefined);
  }, every);
}

// ---- giving, and what is shown ----
const WHY = { self: "Orders are for your other devices", locked: "This device was locked from another one, so it can't give orders", unlisted: "This device isn't on your list of devices, so it can't give orders" };
/** Orders one of one's own devices, also one that was removed. The caller has asked for this device's own unlock (proof.ts). */
export async function giveOrder(to: string, what: What, now = Date.now()): Promise<Order> {
  need(PART_OF[what]);
  const c = library.syncConfig(), st = state(c);
  if (!c || !st || !rooms(c.relay)) throw new UserError("Orders need sync with device keys. You can remove the device instead");
  let made: Order | undefined;
  await add(c, st, view(st, mine(), st.orders), (m) => (made = make(st, m, to, what, now)));
  save({ ...mine(), top: Math.max(mine().top, made!.n) });
  return made!;
}
function make(st: State, m: Mine, to: string, what: What, now: number): Order {
  const no = mayOrder(st.id, to, m.orders, listed(st));
  if (no) throw new UserError(WHY[no]);
  if (!Object.hasOwn(m.cards, to)) throw new UserError("That device isn't on the list any more"); // `cards` also has the removed ones, whose erase still counts
  const was = what === "lock" && shown(to, m.orders, m.answers, listed(st), m.words);
  if (was && was.what === "erase" && was.did !== "kept" && was.did !== "left") throw new UserError("An erase is on its way to this device. A lock would take its place.");
  return nextOrder(m.orders, { by: { id: st.id, name: st.name }, to, what, at: now }, m.top, tokSecret(st.secret));
}
/** For `removeDevice`: the orders that go along into the new list, with an erase for each device that goes. */
export const eraseToo = (ids: string[], now = Date.now()) => (need("erase"), (all: Signed[]): Signed[] => {
  const st = state(library.syncConfig())!;
  let m = view(st, mine(), all);
  for (const id of ids) { const o = make(st, m, id, "erase", now); m = { ...m, orders: [...m.orders, o], top: o.n }; }
  save(m);
  return [...m.orders, ...m.answers] as unknown as Signed[];
});
/** "No, keep it", after this device's own unlock: refuses what the giver ordered so far, as long as the question about the removal is open. */
export function keepMine() {
  const m = mine(), st = state(library.syncConfig());
  if (!st || !joining(library.syncConfig()).held.length) throw new UserError("There is nothing to answer here any more");
  save({ ...m, no: { ...m.no, ...Object.fromEntries(m.orders.filter((o) => o.to === st.id).map((o) => [o.by.id, Math.max(...m.orders.filter((x) => x.by.id === o.by.id).map((x) => x.n))])) } });
}
/** What stands about one of the person's devices. */
export function orderOn(id: string) {
  const st = state(library.syncConfig()), m = mine();
  return st ? shown(id, m.orders, m.answers, listed(st), m.words) : undefined;
}
/** The orders between one's own devices that this one knows, newest first. */
export const ownHistory = () => { const m = mine(); return m.orders.filter(follows).sort((a, b) => b.at - a.at).map((o) => ({ what: o.what, at: o.at, by: o.by.name, device: m.cards[o.to]?.name ?? "" })); };
/** Said at once on every other device: which one was locked, unlocked or is being erased, and from where. Not on a device that hears the orders for the first time. */
function tell(me: string, was: Mine, m: Mine) {
  const known = new Set(was.orders.map((o) => o.id));
  if (Object.keys(was.cards).length) m.orders.filter((o) => follows(o) && !known.has(o.id) && o.to !== me && o.by.id !== me).forEach((o) => library.note({ app: "utopia", key: `order:${o.id}`, ...SAID[o.what](m.cards[o.to]?.name ?? "", o.by.name) }));
}
/** Two that locked or erased each other at the same moment: neither order counts, and until one is removed neither gives another. Said once on both. */
function crossed(was: Mine, m: Mine, ids: string[]) {
  const known = new Set(was.orders.map((o) => o.id));
  for (const id of ids) if (m.orders.some((o) => follows(o) && !known.has(o.id) && o.by.id === id)) { const name = m.cards[id]?.name ?? ""; library.note({ app: "utopia", key: `crossed:${id}`, title: w("{name} and this device locked each other", { name }), body: w("Neither lock counts. Remove the one you don't have any more in Settings › Devices.") }); }
}
const SAID: Record<What, (device: string, name: string) => { title: string; body: string }> = {
  lock: (device, name) => ({ title: w("{device} was locked", { device }), body: w("From {name}. If that wasn't you, unlock it in Settings › Devices.", { name }) }),
  unlock: (device, name) => ({ title: w("{device} was unlocked", { device }), body: w("From {name}.", { name }) }),
  erase: (device, name) => ({ title: w("{device} is being erased", { device }), body: w("From {name}. If that wasn't you, remove {name} in Settings › Devices.", { name }) }),
};
/** Devices that were removed and are to be erased: "Removed. Erase: waiting for the device". A lock from before the removal says nothing about an erase. */
export function removedWithOrder(): { id: string; name: string }[] {
  const st = state(library.syncConfig()), m = mine();
  return st ? [...new Set(m.orders.filter((o) => o.what === "erase").map((o) => o.to))].filter((id) => !listed(st)(id)).map((id) => ({ id, name: m.cards[id]?.name ?? "" })) : [];
}
