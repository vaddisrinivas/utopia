// Orders between one's own devices (ADR 0172): which one counts, what the device it is for does, and what the giver may say about it. Only calculated: lists, numbers and
// times come in as values, so every device works out the same from the same orders, whatever the order of arrival.
import { holds, sign } from "@utopia/runtime/session/invite";
import { eraseStep } from "@utopia/sync/members";
import { shaHex } from "@utopia/util/hash";
import { canon } from "@utopia/util/json";

export type What = "lock" | "unlock" | "erase";
/** `n`: one more than the highest number the giver had seen. `knows`: the orders it had seen. `at` is shown and decides nothing. The id is made from the rest, so nobody can take another's. */
export type Order = { v: 1; kind: "order"; id: string; to: string; what: What; by: { id: string; name: string }; n: number; knows: string[]; at: number; signature: string };
/** What a device says about an order it got. `confirm`: locked, waits for a second yes. `waits`: `days` more until it erases. `stays`: locked until someone answers there. `left`: places it could not empty. `erasing`: from here on it speaks through `box`, for its keys go with the rest. */
export type Did = { did: "locked" | "opened" | "confirm" | "waits" | "stays" | "kept" | "erasing" | "left" | "erased"; days?: number; why?: "unlock" | "only"; left?: string[]; /** unsent changes sealed for the others, and what did not fit */ sealed?: number; lost?: number; files?: number; box?: Box; /** erased, but its system search never answered the delete (a reader that doesn't know this shows "Erased") */ searchUnconfirmed?: boolean };
/** Where an erased device leaves its last word and its unsent changes: what the address is made from, and the key made for this one erase that signs there. */
export type Box = { key: string; sign: string };
/** The last word itself, in the box. */
export type Said = Pick<Did, "left" | "sealed" | "lost" | "files" | "searchUnconfirmed"> & { did: "left" | "erased"; order: string; at: number; signature: string };
export type Answer = Did & { v: 1; kind: "answer"; order: string; by: string; no: number; at: number; signature: string };
type Card = { name: string; sign: string };
type Listed = (id: string) => boolean;

const EACH = 20;
const said = (x: object) => `utopia/orders/v1/${canon({ ...x, signature: undefined })}`;
const idOf = (o: Omit<Order, "id" | "signature">) => shaHex(canon({ ...o, id: undefined, signature: undefined }), 20);
const text = (x: unknown, most = 80): x is string => typeof x === "string" && x.length <= most;
const count = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;
const isOrder = (x: Record<string, unknown>): boolean => x.kind === "order" && text(x.id) && text(x.to) && ["lock", "unlock", "erase"].includes(x.what as string) && count(x.n) && typeof x.at === "number"
  && text((x.by as Order["by"] | undefined)?.id) && text((x.by as Order["by"]).name, 200) && Array.isArray(x.knows) && x.knows.every((k) => text(k));
const DIDS: Did["did"][] = ["locked", "opened", "confirm", "waits", "stays", "kept", "erasing"]; // "left" and "erased" stand in the box only
const isBox = (b: unknown): b is Box => /^[0-9a-f]{64}$/.test((b as Box | undefined)?.key ?? "") && /^[0-9a-f]{64}$/.test((b as Box).sign ?? "");
const isAnswer = (x: Record<string, unknown>): boolean => x.kind === "answer" && text(x.order) && text(x.by) && count(x.no) && typeof x.at === "number" && DIDS.includes(x.did as Did["did"]) && (x.did === "erasing") === isBox(x.box);

/** The entries of the device list that are orders signed by a device in `cards`, and the newest answer to each, signed by the one it is for. Anything else takes no room and no part. */
export function readEntries(entries: unknown[], cards: Map<string, Card>): { orders: Order[]; answers: Answer[] } {
  const all = entries.filter((x): x is Record<string, unknown> => !!x && typeof x === "object"), key = (id: string) => cards.get(id)?.sign ?? "";
  const genuine = all.filter((x) => isOrder(x) && x.id === idOf(x as Order) && holds(key((x as Order).by.id), x.signature, said(x))) as Order[], mine: Record<string, number> = {};
  const orders = [...new Map(genuine.map((o) => [o.id, o])).values()].sort((a, b) => a.n - b.n || (a.id < b.id ? -1 : 1)).filter((o) => (mine[o.by.id] = (mine[o.by.id] ?? 0) + 1) <= EACH);
  const to = new Map(orders.map((o) => [o.id, o.to])), newest = new Map<string, Answer>();
  for (const a of all.filter((x) => isAnswer(x) && to.get(x.order as string) === x.by && holds(key(x.by as string), x.signature, said(x))) as Answer[]) if (a.no > (newest.get(a.order)?.no ?? -1)) newest.set(a.order, a);
  return { orders, answers: [...newest.values()] };
}

const against = (o: Order, id: string) => o.to === id && o.what !== "unlock" && o.by.id !== id;
/**
 * The fixed rule. An order counts when its giver is listed now, its number is higher than all it knows, and its giver was free: every lock or erase against the giver was
 * ended by an unlock the order knows, or was given after this order and knows it. One the order doesn't know makes it worthless, so leaving something out helps nobody.
 */
export function judge(orders: Order[], listed: Listed) {
  const live = orders.filter((o) => listed(o.by.id) && o.by.id !== o.to), n = new Map(orders.map((o) => [o.id, o.n])), had = new Map<string, boolean>();
  /** An unlock that counts and knows `h`; `within`: one that this order knew. */
  const opened = (h: Order, within?: Order): boolean => live.some((u) => u.what === "unlock" && u.to === h.to && u.knows.includes(h.id) && (!within || within.knows.includes(u.id)) && counts(u));
  const free = (o: Order) => live.every((h) => !against(h, o.by.id) || (o.knows.includes(h.id) ? opened(h, o) : h.knows.includes(o.id)));
  /** Ends: whatever it asks about has a lower number. */
  function counts(o: Order): boolean {
    if (!had.has(o.id)) had.set(o.id, listed(o.by.id) && o.by.id !== o.to && o.knows.every((k) => (n.get(k) ?? -1) < o.n) && free(o));
    return had.get(o.id)!;
  }
  /** The locks and erases in force on `id`, the newest last. */
  const on = (id: string) => live.filter((o) => against(o, id) && counts(o) && !opened(o)).sort((a, b) => a.n - b.n || (a.id < b.id ? -1 : 1));
  /** Whoever `id` ordered while they ordered it: neither counts. */
  const both = (id: string) => [...new Set(live.flatMap((a) => (a.by.id === id && a.what !== "unlock" ? live.filter((b) => against(b, id) && b.by.id === a.to && !a.knows.includes(b.id) && !b.knows.includes(a.id) && !counts(a) && !counts(b)).map(() => a.to) : [])))];
  return { counts, on, both, opened, bound: (id: string) => live.some((h) => against(h, id) && !opened(h)) };
}

type Facts = { me: string; orders: Order[]; answers: Answer[]; listed: Listed; /** a removal waits for an answer here */ question: boolean; /** by giver: the highest number refused here with "No, keep it" */ no: Record<string, number>; unlock: boolean; only: boolean; /** days this device was really on since the erase locked it */ seen: number; /** orders nothing here follows, now or later: they came while their kind was switched off */ passed?: string[] };
export type Turn = { do: "open"; both?: string[] } | { do: "lock" | "confirm" | "erase"; order: Order } | { do: "wait"; order: Order; days: number } | { do: "stay"; order: Order; why: "unlock" | "only" };
/** This device's own orders that nobody answered. */
export const openOf = (me: string, orders: Order[], answers: Answer[]) => orders.filter((o) => o.by.id === me && !answers.some((a) => a.order === o.id));
/**
 * What this device does now. When in doubt it locks and waits: an erase whose giver didn't know of an order this device has open may come from a relay that shows each a
 * different list, so it needs ordering again (that one knows it).
 */
export function turn(f: Facts): Turn {
  const j = judge(f.orders, f.listed), refused = (o: Order) => f.question && o.n <= (f.no[o.by.id] ?? -1), on = j.on(f.me).filter((o) => !refused(o) && !f.passed?.includes(o.id)), erase = on.filter((o) => o.what === "erase");
  if (!on.length) { const both = j.both(f.me); return { do: "open", ...(both.length && { both }) }; }
  if (!erase.length) return { do: "lock", order: on.at(-1)! };
  if (f.question) {
    const s = eraseStep({ listed: true, no: false, unlock: f.unlock, only: f.only, seen: f.seen }), order = erase[0]!;
    if (s.do === "wait") return { ...s, order };
    if (s.do === "stay") return { ...s, order };
  }
  const open = openOf(f.me, f.orders, f.answers), sure = erase.find((o) => open.every((x) => o.knows.includes(x.id)));
  return sure ? { do: "erase", order: sure } : { do: "confirm", order: erase.at(-1)! };
}

/** The next order from this device. `top`: the highest number it ever saw or gave, across restarts and restores. */
export function nextOrder(all: Order[], o: Pick<Order, "to" | "what" | "by" | "at"> & Partial<Order>, top: number, secret: string): Order {
  const body = { v: 1 as const, kind: "order" as const, n: Math.max(top, 0, ...all.map((x) => x.n)) + 1, knows: all.map((x) => x.id), ...o }, whole = { ...body, id: idOf(body) };
  return { ...whole, signature: sign(secret, said(whole)) };
}
export function answerWith(answers: Answer[], o: Order, did: Did, by: string, secret: string, at: number): Answer {
  const no = (answers.find((a) => a.order === o.id)?.no ?? 0) + 1, whole = { v: 1 as const, kind: "answer" as const, order: o.id, by, no, at, ...did };
  return { ...whole, signature: sign(secret, said(whole)) };
}
export const lastWord = (secret: string, s: Omit<Said, "signature">): Said => ({ ...s, signature: sign(secret, said(s)) });
/** Whether what lies in the box is the last word about this order, from the one that announced it. */
export function wordIn(x: unknown, a: Answer): Said | undefined {
  const s = x as Said | undefined, some = (n: unknown) => n === undefined || count(n);
  return s && a.box && s.order === a.order && (s.did === "left" || s.did === "erased") && some(s.sealed) && some(s.lost) && some(s.files) && (s.left === undefined || (Array.isArray(s.left) && s.left.every((n) => text(n)))) && holds(a.box.sign, s.signature, said(s)) ? s : undefined;
}
/** Why `me` can't order `to`; "" when it can. A device someone locked gives none, also when that lock doesn't count: nobody would follow it. */
export const mayOrder = (me: string, to: string, orders: Order[], listed: Listed): "" | "self" | "locked" | "unlisted" => (me === to ? "self" : !listed(me) ? "unlisted" : judge(orders, listed).bound(me) ? "locked" : "");
/** The last order for `id` that counts, with what `id` itself said about it. `did` is "" until it has: nothing is ever called locked or erased before that. */
export function shown(id: string, orders: Order[], answers: Answer[], listed: Listed, words: Record<string, Said> = {}): ({ order: Order; what: What } & Omit<Did, "did" | "box"> & { did: Did["did"] | "" }) | undefined {
  const j = judge(orders, listed), mine = orders.filter((o) => o.to === id && j.counts(o)).sort((a, b) => a.n - b.n), ends = mine.find((o) => words[o.id]?.did === "erased" || answers.some((a) => a.order === o.id && a.did === "erasing")), order = ends ?? j.on(id).at(-1) ?? mine.at(-1);
  if (!order) return undefined;
  const a = answers.find((x) => x.order === order.id), end = words[order.id];
  return { order, what: order.what, did: end?.did ?? a?.did ?? "", ...(a && { days: a.days, why: a.why }), ...(end && { left: end.left, sealed: end.sealed, lost: end.lost, files: end.files, searchUnconfirmed: end.searchUnconfirmed }) };
}

/**
 * The orders that are over and may leave the list, once a device has more than `most` there. An order goes only if every one that stays knows it or was known to it, an
 * unlock only with the lock it ended; and if anything that stays would be judged differently afterwards, nothing goes.
 */
export function settled(orders: Order[], answers: Answer[], listed: Listed, most = EACH / 2): Set<string> {
  const each: Record<string, number> = {};
  for (const o of orders) each[o.by.id] = (each[o.by.id] ?? 0) + 1;
  if (!Object.values(each).some((x) => x > most)) return new Set();
  const j = judge(orders, listed), ids = [...new Set(orders.flatMap((o) => [o.to, o.by.id]))], force = new Set(ids.flatMap((x) => j.on(x).map((o) => o.id)));
  const later = (o: Order) => orders.some((x) => x.to === o.to && x.knows.includes(o.id) && j.counts(x));
  const go = new Set(orders.filter((o) => !force.has(o.id) && (!j.counts(o) || later(o) || answers.some((a) => a.order === o.id))).map((o) => o.id));
  for (let was = -1; was !== go.size;) {
    was = go.size;
    const stay = orders.filter((o) => !go.has(o.id));
    for (const o of orders) if (go.has(o.id) && stay.some((s) => (!s.knows.includes(o.id) && !o.knows.includes(s.id)) || (o.what === "unlock" && s.what !== "unlock" && s.to === o.to))) go.delete(o.id);
  }
  const stay = orders.filter((o) => !go.has(o.id)), k = judge(stay, listed);
  return stay.every((o) => k.counts(o) === j.counts(o)) && ids.every((x) => k.bound(x) === j.bound(x) && canon(k.on(x).map((o) => o.id)) === canon(j.on(x).map((o) => o.id))) ? go : new Set();
}
