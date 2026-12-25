import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { bytesToHex as hex, hexToBytes as unhex, utf8ToBytes as enc } from "@noble/hashes/utils.js";
import { canon } from "@utopia/util/json";
import { shaHex } from "@utopia/util/hash";
import { isObj } from "@utopia/util/obj";

/**
 * Who is on the device list (ADR 0168, docs/maintainer/sync-format.md "Device keys"). Only calculates: time and keys come in as values, nothing is read, stored or sent here.
 * Two sets that only grow, notes and removals, each signed by a listed device: the same sets give the same list in whatever order they came. A removal made
 * elsewhere counts for a device only once its person said yes; which ones it follows is a set of its own (`f`), and the content key belongs to that set.
 */
/** A device or recovery key: `pub` seals to it, `sign` checks what it signed. The id is made from both; one from 2.8.7 is made from `pub` alone and may have no `sign`. */
export type Card = { id: string; name: string; pub: string; sign: string; rec?: true };
type By = { v: 1; by: string; at: number; signature: string };
/** A device that joins again under a new key says so with its old one, and with the new one too (`yes`), so nobody can say it of a device that isn't theirs: its old place ends once the new one is let in. */
export type Move = By & { kind: "move"; to: string; yes: By & { kind: "moved"; of: string } };
/** `in`: a device let in. `rec`: a recovery key made (`card.rec`). `typed`: the key `id` was typed in on this device. */
export type Note = By & ({ kind: "in" | "rec"; card: Card; /** `rec`: the removals followed when it was made */ f?: string; was?: Move } | { kind: "typed"; id: string });
/** Someone a removal keeps, and who let it in: kept with that one, or, when that one goes with this removal, on its own. */
export type Kept = Card & { by?: string };
/** `gone`: the ones the person removed; whom those let in and `stay` doesn't name falls with them, so its size doesn't depend on them. `on`: the removals it was made on top of, by hash; following it follows those too. `ends`: the content keys it replaces, by name. */
export type Removal = By & { kind: "out"; gone: string[]; stay: Kept[]; on: string[]; ends?: string[] };
/** The content key for the removals in `f` (`mark`): `k` names it without telling it (`nameKey`). */
export type Link = By & { kind: "key"; f: string; k: string };
/** The key `k`, sealed to one listed device by another that has it. */
export type Give = By & { kind: "give"; k: string; to: string; wrap: string };
/** What a device says of itself, the newest one counts: which removals it follows, that it is there, what it is, and which recovery key was typed back on it. */
export type Here = By & { kind: "here"; f: string; rec?: string; desc?: unknown };
/** Another own device answers for one nobody sits at (a runner). */
export type Answer = By & { kind: "yes"; for: string; outs: string[] };
/** An entry only the content key proves: the first device's, or what 2.8.7 left. */
export type First = { card: Card; at: number; mac: string };
export type Book = { first: First[]; notes: Note[]; outs: Removal[]; links: Link[]; gives: Give[]; here: Here[]; yes: Answer[]; /** the first card this device learned for each id, and who let it in: nothing anyone else signs changes it. Its own, never taken from a shared place */ known: Record<string, Listed> };
export type Listed = Card & { at: number; /** who let it in; none for the first and those a removal kept */ by?: string; /** joined again as this one: it isn't a device any more, what it signed still counts */ moved?: string };
export const EMPTY: Book = { first: [], notes: [], outs: [], links: [], gives: [], here: [], yes: [], known: {} };
const DAY = 864e5, MOST = 50, GIVES = 500, NAMED = 100;

export const idOf = (pub: string, sign: string) => shaHex(unhex(pub + sign), 16);
const oldId = (pub: string) => shaHex(unhex(pub), 16);
export const hashOf = (x: unknown) => shaHex(canon(x));
const said = (x: object) => enc(`utopia/devices/v2/${canon({ ...x, signature: undefined })}`);
export const signed = <T extends By>(secret: string, x: Omit<T, "signature" | "v">): T => { const y = { v: 1, ...x }; return { ...y, signature: hex(ed25519.sign(said(y), unhex(secret))) } as unknown as T; };
const checked = new Map<string, boolean>(); // a signature never changes: each is checked once
const genuine = (x: By, sign?: string) => {
  if (!sign) return false;
  const k = `${sign}${hashOf(x)}`, had = checked.get(k);
  if (had !== undefined) return had;
  let ok = false;
  try { ok = ed25519.verify(unhex(x.signature), said(x), unhex(sign)); } catch { /* not a signature */ }
  if (checked.size > 5000) checked.clear();
  checked.set(k, ok);
  return ok;
};
/** What names a content key without telling it. */
export const nameKey = (key: Uint8Array) => shaHex(hkdf(sha256, key, undefined, enc("utopia/devices/v2/name"), 32));
const macFirst = (key: Uint8Array, card: Card) => hex(hmac(sha256, hkdf(sha256, key, undefined, enc("utopia/devices/v2/first"), 32), enc(canon(card))));
export const first = (key: Uint8Array, card: Card, at: number): First => ({ card, at, mac: macFirst(key, card) });

// ---- what comes in from a relay, checked ----
const str = (x: unknown, most = 200): x is string => typeof x === "string" && x.length <= most;
const hexed = (x: unknown, n: number) => typeof x === "string" && x.length === n && /^[0-9a-f]*$/.test(x);
const isCard = (c: unknown, old = false): c is Card => isObj(c) && str(c.id) && str(c.name) && hexed(c.pub, 64) && (c.sign === "" ? old : hexed(c.sign, 64)) && (c.rec === undefined || c.rec === true)
  && (c.id === idOf(c.pub as string, c.sign as string) || (old && c.id === oldId(c.pub as string)));
const isBy = (x: unknown): x is By & Record<string, unknown> => isObj(x) && x.v === 1 && str(x.by) && typeof x.at === "number" && hexed(x.signature, 128);
const ids = (x: unknown): x is string[] => Array.isArray(x) && x.length <= 500 && x.every((i) => str(i));
export const isMove = (x: unknown): x is Move => isBy(x) && x.kind === "move" && str(x.to) && isBy(x.yes) && x.yes.kind === "moved" && str(x.yes.of);
const SHAPE: { [K in Exclude<keyof Book, "first" | "known">]: (x: By & Record<string, unknown>) => boolean } = {
  notes: (x) => (x.kind === "typed" ? str(x.id) : (x.kind === "in" || x.kind === "rec") && isCard(x.card) && !!x.card.rec === (x.kind === "rec") && (x.was === undefined || isMove(x.was))),
  outs: (x) => x.kind === "out" && ids(x.gone) && ids(x.on) && Array.isArray(x.stay) && x.stay.length <= 500 && x.stay.every((c: Kept) => isCard(c, true) && !c.rec && (c.by === undefined || str(c.by))) && (x.ends === undefined || (Array.isArray(x.ends) && x.ends.length <= NAMED && x.ends.every((k) => hexed(k, 64)))),
  links: (x) => x.kind === "key" && hexed(x.f, 64) && hexed(x.k, 64),
  gives: (x) => x.kind === "give" && hexed(x.k, 64) && str(x.to) && str(x.wrap, 400),
  here: (x) => x.kind === "here" && hexed(x.f, 64) && (x.rec === undefined || str(x.rec)) && JSON.stringify(x).length <= 8000,
  yes: (x) => x.kind === "yes" && str(x.for) && ids(x.outs),
};
/** Anything at all as a book: what is malformed isn't there. */
export function shaped(x: unknown): Book {
  const cards = isObj(x) && isObj(x.known) ? Object.entries(x.known).slice(0, 5000).filter((e): e is [string, Listed] => { const c = e[1]; return isCard(c, true) && c.id === e[0] && typeof (c as Listed).at === "number" && ((c as Listed).by === undefined || str((c as Listed).by)); }) : [];
  const of = (k: keyof Book) => (isObj(x) && Array.isArray(x[k]) ? (x[k] as unknown[]).slice(0, 5000) : []), some = <T>(k: Exclude<keyof Book, "first" | "known">) => of(k).filter((y) => isBy(y) && SHAPE[k](y)) as T[];
  return { first: of("first").filter((y): y is First => isObj(y) && isCard(y.card, true) && typeof y.at === "number" && str(y.mac)), notes: some("notes"), outs: some("outs"), links: some("links"), gives: some("gives"), here: some("here"), yes: some("yes"), known: Object.fromEntries(cards) };
}

// ---- the list ----
/** The removals followed, as one mark: which content key is the current one. */
export const mark = (f: string[]) => hashOf([...f].sort());
const followed = (b: Book, f: string[]) => b.outs.filter((o) => f.includes(hashOf(o)));
/** These removals and all they were made on, or undefined when one of them isn't here. */
export function below(b: Pick<Book, "outs">, from: string[]): string[] | undefined {
  const by = new Map(b.outs.map((o) => [hashOf(o), o])), all = new Set<string>(), next = [...from];
  for (let h = next.pop(); h; h = next.pop()) {
    if (all.has(h)) continue;
    const o = by.get(h);
    if (!o) return undefined;
    all.add(h);
    next.push(...o.on);
  }
  return [...all];
}
/** What a new removal is made on: those followed that no other followed one already names. */
export const tops = (b: Book, f: string[]) => { const under = new Set(followed(b, f).flatMap((o) => o.on)); return f.filter((h) => !under.has(h)).sort(); };
export const goneIn = (b: Book, f: string[]) => new Set(followed(b, f).flatMap((o) => o.gone));
/** The removals followed that no other followed one is made on, as long as nobody put their signer out. */
const newestOf = (did: Removal[], out: Set<string>) => { const under = new Set(did.flatMap((o) => o.on)); return did.filter((o) => !under.has(hashOf(o)) && !out.has(o.by)); };
type LetIn = { by: string; at: number; card: Card; note?: Note };
/** Whom these removals keep: on their own, or hanging on the one that let them in, when that one is kept too. */
function keptBy(top: Removal[]): { own: LetIn[]; hang: LetIn[] } {
  const own: LetIn[] = [], hang: LetIn[] = [];
  for (const o of top) for (const { by = "", id, name, pub, sign } of o.stay) (o.stay.some((x) => x.id === by) ? hang : own).push({ by, at: o.at, card: { id, name, pub, sign } });
  return { own, hang };
}
/** Whether a listed device let this one in: by its note, or as a removal that kept both remembers it. */
const letIn = (on: Map<string, Listed>, n: LetIn) => { const by = on.get(n.by); return !!by && (!n.note || genuine(n.note, by.sign)); };
/** Who let each one in: as this device first learned it; for one it didn't know, or whose inviter is off the list, whoever's note says so, else who kept it. */
function namesInviters(on: Map<string, Listed>, b: Book, top: Removal[]) {
  for (const [id, d] of on) { const k = b.known[id]; if (k) on.set(id, { ...d, by: k.by && on.has(k.by) ? k.by : undefined }); }
  for (const [id, d] of [...on].sort(([a], [c]) => (a < c ? -1 : 1))) if (top.length && !d.by && (!b.known[id] || b.known[id].by)) {
    const by = [...b.notes.filter((n) => n.kind !== "typed" && n.card.id === id), ...top.filter((o) => o.stay.some((c) => c.id === id))].sort((x, y) => (x.kind === y.kind ? (hashOf(x) < hashOf(y) ? -1 : 1) : x.kind === "out" ? 1 : -1)).find((x) => x.by !== id && on.has(x.by) && !inviters(on, x.by).includes(id));
    if (by) on.set(id, { ...d, by: by.by });
  }
}
/** Marks the old places of devices that joined again. */
function movesOn(on: Map<string, Listed>, notes: Note[]) {
  for (const n of notes) {
    const old = n.kind === "in" && n.was?.to === n.card.id && on.has(n.card.id) ? on.get(n.was.by) : undefined;
    if (old && n.kind === "in" && n.was!.yes.of === old.id && n.was!.yes.by === n.card.id && genuine(n.was!.yes, on.get(n.card.id)!.sign) && genuine(n.was!, old.sign) && genuine(n, on.get(n.by)?.sign)) on.set(old.id, { ...old, moved: n.card.id });
  }
}
/**
 * The list: counted outwards from the first entries (until the first removal) or from whom the newest followed removals keep, to everyone let in by someone listed.
 * Out is out for good, and what a removal keeps counts only while its signer isn't out itself. An entry only adds a device or ends one: name, signing key and
 * inviter of one already known stay as they were first learned (`known`).
 */
export function list(b: Book, f: string[]): Map<string, Listed> {
  const did = followed(b, f), out = new Set(did.flatMap((o) => o.gone)), top = newestOf(did, out), { own, hang } = keptBy(top), on = new Map<string, Listed>();
  const add = (c: Card, at: number, by?: string) => { const k = b.known[c.id], had = on.get(c.id); if (!out.has(c.id)) on.set(c.id, had ? { ...had, at: k?.at ?? Math.min(had.at, at) } : { ...c, ...(k && { name: k.name, sign: k.sign }), at: k?.at ?? at, ...(by && { by }) }); };
  for (const e of did.length ? own : b.first) add(e.card, e.at);
  const left = new Set<LetIn>([...b.notes.flatMap((note) => (note.kind === "typed" || on.has(note.card.id) ? [] : [{ by: note.by, at: note.at, card: note.card, note }])), ...hang]);
  for (let more = true; more;) {
    more = false;
    for (const n of left) if (letIn(on, n)) {
      left.delete(n);
      if (n.note?.kind === "rec" && on.get(n.by)!.rec) continue; // a recovery key lets a device in and nothing else
      add(n.card, n.at, n.note && n.by);
      more = true;
    }
  }
  namesInviters(on, b, top);
  movesOn(on, b.notes);
  return on;
}
export const devicesOf = (on: Map<string, Listed>) => [...on.values()].filter((d) => !d.rec && !d.moved);
export const recoveryOf = (on: Map<string, Listed>) => [...on.values()].filter((d) => d.rec).sort((a, b) => b.at - a.at)[0];

/** Whether an id is from 2.8.7: made from the sealing key alone, so it doesn't say which signing key is right. */
export const isOld = (c: Card) => c.id === oldId(c.pub);
/** `b` once the device `id` itself, in the box only it and this one can open, said what it signs with. Taken once. */
export const spoken = (b: Book, id: string, sign: string): Book => (b.known[id] && !b.known[id].sign && hexed(sign, 64) ? { ...b, known: { ...b.known, [id]: { ...b.known[id], sign } } } : b);
/** The first entries as they lie at the shared place: for each id the same one, whoever writes. */
export const sharedFirst = (key: Uint8Array, had: First[], mine: First[]): First[] => { const all = new Map<string, First>(); for (const e of [...mine, ...had.filter((h) => mine.some((m) => m.card.id === h.card.id) && h.mac === macFirst(key, h.card))]) { const o = all.get(e.card.id); if (!o || hashOf(e) < hashOf(o)) all.set(e.card.id, e); } return [...all.values()]; };
/** First entries for ids not known yet, one each. One with an id from 2.8.7 comes without its signing key: that is for the device itself to say (`spoken`). */
function newFirsts(b: Book, more: First[], key: Uint8Array): First[] {
  const has = new Set([...Object.keys(b.known), ...b.first.map((e) => e.card.id)]);
  return more.filter((e) => e.mac === macFirst(key, e.card) && !has.has(e.card.id) && !!has.add(e.card.id)).slice(0, Math.max(0, MOST - b.first.length)).map((e) => (isOld(e.card) && e.card.sign ? first(key, { ...e.card, sign: "" }, e.at) : e));
}
const newest = (all: Here[], on: Map<string, Listed>) => { const at = new Map<string, Here>(); for (const h of all) if (genuine(h, on.get(h.by)?.sign) && h.at > (at.get(h.by)?.at ?? -1)) at.set(h.by, h); return [...at.values()]; };
/** `b` with what is new in `more`. What counts for nobody goes, and of one signer at most 50 of a kind are taken in; what is already here is never dropped for being too much. `key`: the one the first entries are proven with, until the first removal. */
export function take(b: Book, more: Book, f: string[], key?: Uint8Array): Book {
  const has = new Set([...b.notes, ...b.outs, ...b.links, ...b.gives, ...b.yes].map(hashOf)), count = new Map<string, number>();
  const isNew = (x: object) => { const h = hashOf(x); return !has.has(h) && !!has.add(h); };
  const room = (x: { kind: string; by: string }) => { const k = x.kind + x.by, n = (count.get(k) ?? 0) + 1; count.set(k, n); return n <= (x.kind === "give" ? GIVES : MOST); };
  const first = f.length || !key ? b.first : [...b.first, ...newFirsts(b, more.first, key)];
  const out = goneIn(b, f), living = (n: Note) => !out.has(n.by) && (n.kind === "typed" || !out.has(n.card.id)), notes = b.notes.filter(living);
  [...notes, ...b.outs.filter((x) => !f.includes(hashOf(x)))].forEach(room);
  let on = list({ ...b, first, notes }, f);
  for (let add: Note[] = [], left = more.notes.filter(living); ;) { // a note may come before the one that lists its signer
    add = left.filter((n) => genuine(n, on.get(n.by)?.sign) && isNew(n) && room(n));
    if (!add.length) break;
    notes.push(...add);
    left = left.filter((n) => !add.includes(n));
    on = list({ ...b, first, notes }, f);
  }
  const ours = <T extends By & { kind: string }>(had: T[], now: T[]) => [...had, ...now.filter((x) => genuine(x, on.get(x.by)?.sign) && !on.get(x.by)!.rec && isNew(x) && room(x))];
  const outs = ours(b.outs.filter((o) => f.includes(hashOf(o)) || on.has(o.by) || b.outs.some((x) => x.on.includes(hashOf(o)))), more.outs), all = { outs: [...outs, ...more.outs] }, under = outs.flatMap((o) => below(all, [hashOf(o)]) ?? []), now = mark(f), at = (l: Link) => l.f === now;
  outs.push(...more.outs.filter((o) => under.includes(hashOf(o)) && isNew(o))); // made on one this device doesn't know: whoever signed the later one stands for it
  const keys = ours(b.links.filter(at), more.links.filter(at)), ofKeys = (g: Give) => keys.some((l) => l.k === g.k) && on.has(g.to);
  const known = { ...Object.fromEntries([...on].map(([id, { moved: _, ...d }]) => [id, d])), ...b.known };
  for (const id of out) delete known[id];
  return { known, first: f.length ? [] : first, notes: notes.filter((n) => on.has(n.by)), outs, links: keys, gives: ours(b.gives.filter(ofKeys), more.gives.filter(ofKeys)), here: newest([...b.here, ...more.here], on), yes: ours(b.yes, more.yes) };
}
/** Devices that let in more than a person does: what they sign beyond that isn't taken in. */
export const overfull = (b: Book) => { const n = new Map<string, number>(); b.notes.forEach((x) => n.set(x.kind + x.by, (n.get(x.kind + x.by) ?? 0) + 1)); return [...new Set([...n].filter(([, c]) => c >= MOST).map(([k]) => k.replace(/^(in|rec|typed)/, "")))]; };

// ---- a removal made elsewhere ----
/** One device's removals this one doesn't follow yet: one line, whatever number it made. `outs` is what a yes counts for. */
export type Question = { by: string; name: string; gone: { id: string; name: string }[]; at: number; /** this device is among them */ me: boolean; outs: string[]; /** its person said no: it isn't asked again, sync stays stopped */ no?: true };
/** Who let `id` in, and who let that one in. */
export const inviters = (on: Map<string, Listed>, id: string): string[] => { const up: string[] = []; for (let d = on.get(id)?.by; d && !up.includes(d); d = on.get(d)?.by) up.push(d); return up; };
/** The removals not followed yet: those to ask about, and those followed without asking because the ones they put out are no listed device here. */
export function questions(b: Book, f: string[], me: string, no: string[] = []): { ask: Question[]; quiet: string[] } {
  const on = list(b, f), ask = new Map<string, Question>(), quiet: string[] = [];
  for (const o of b.outs) {
    const h = hashOf(o), by = on.get(o.by), all = below(b, [h])?.filter((x) => !f.includes(x));
    if (f.includes(h) || !by || by.rec || !all || !genuine(o, by.sign)) continue;
    const then = list(b, [...f, ...all]), gone = devicesOf(on).filter((d) => !then.has(d.id)).map((d) => d.id); // whoever would fall off, named or not
    if (!gone.length) { if (b.outs.some((x) => x.gone.length && all.includes(hashOf(x)))) quiet.push(...all); continue; } // one that names nobody and takes nobody off is nothing
    const q = ask.get(o.by) ?? { by: o.by, name: by.name, gone: [], at: o.at, me: false, outs: [], ...([o.by, ...inviters(on, o.by)].some((id) => no.includes(id)) && { no: true as const }) };
    q.gone.push(...gone.filter((id) => !q.gone.some((g) => g.id === id)).map((id) => ({ id, name: on.get(id)!.name })));
    ask.set(o.by, { ...q, at: Math.max(q.at, o.at), me: q.me || gone.includes(me), outs: [...new Set([...q.outs, ...all])].sort() });
  }
  return { ask: [...ask.values()], quiet: [...new Set(quiet)] };
}
/** Whether what another own device answered counts for this one, which nobody sits at: known here for 14 days, no part in the removal, no second version, and it follows it itself. */
export function answeredFor(b: Book, f: string[], me: string, saw: Record<string, number>, now: number): string[] {
  const { ask } = questions(b, f, me), q = ask[0], on = list(b, f);
  if (ask.length !== 1 || q.me) return [];
  return b.yes.some((y) => y.for === me && on.has(y.by) && y.by !== q.by && !q.gone.some((g) => g.id === y.by) && now - (saw[y.by] ?? now) >= 14 * DAY && genuine(y, on.get(y.by)!.sign) && q.outs.every((o) => y.outs.includes(o))) ? q.outs : [];
}

// ---- making a removal ----
export type Along = { id: string; name: string; at: number; /** let in by it within 14 days of this device's count: goes along unless the person takes the tick away */ ticked: boolean };
/** Whom the removed ones let in, also through others. `saw`: when this device first saw each; unknown counts as recent. */
export function goesAlong(on: Map<string, Listed>, me: string, gone: string[], saw: Record<string, number>, now: number): Along[] {
  return devicesOf(on).filter((d) => d.id !== me && !gone.includes(d.id) && inviters(on, d.id).some((id) => gone.includes(id))).map((d) => ({ id: d.id, name: d.name, at: d.at, ticked: !(now - (saw[d.id] ?? now) >= 14 * DAY) }));
}
/** Whether one of `out` made this recovery key, had it typed in or came with it; one 2.8.7 made ends with any removal. */
const knew = (b: Book, d: Listed, out: Set<string>) => !d.by || out.has(d.by) || b.notes.some((n) => (n.kind === "typed" ? n.id === d.id && out.has(n.by) : n.by === d.id && out.has(n.card.id)));
/** The recovery keys still listed that someone who fell off the list with the removals `f` knew. */
export function knownTo(b: Book, was: string[], f: string[]): string[] {
  const on = list(b, f), fell = new Set([...list(b, was).keys()].filter((id) => !on.has(id)));
  return fell.size ? [...on.values()].filter((d) => d.rec && knew(b, d, fell)).map((d) => d.id) : [];
}
/**
 * What a removal of `ids` says: with them go the recovery keys they made or knew, and whoever they let in that wasn't on the screen (`shown`; none given: everyone
 * was, and the ticks decide). Named are the ones the rest hangs on and whoever would stay listed otherwise; more only as long as it stays short.
 */
export function removal(b: Book, f: string[], me: string, ids: string[], saw: Record<string, number>, now: number, shown?: string[]): Pick<Removal, "gone" | "stay" | "on"> & { along: Along[] } {
  const on = list(b, f), along = goesAlong(on, me, ids, saw, now).filter((d) => (shown ? !shown.includes(d.id) : d.ticked)), out = new Set([...ids, ...along.map((d) => d.id)]);
  for (const d of on.values()) if (d.moved && out.has(d.moved)) out.add(d.id);
  for (const d of on.values()) if (d.rec && knew(b, d, out)) out.add(d.id);
  const stay = devicesOf(on).filter((d) => !out.has(d.id)).map(({ id, name, pub, sign, by }) => ({ id, name, pub, sign, ...(by && { by }) })), under = tops(b, f);
  const roots = [...out].filter((id) => !out.has(on.get(id)?.by ?? "")), o = { v: 1, kind: "out", by: me, at: now, gone: roots, stay, on: under, signature: "" } as Removal, then = list({ ...b, outs: [...b.outs, o] }, [...f, hashOf(o)]);
  const must = new Set([...roots, ...[...out].filter((id) => then.has(id))]), rest = [...out].filter((id) => !must.has(id));
  return { gone: [...must, ...rest.slice(0, Math.max(0, NAMED - must.size))], stay, on: under, along };
}
/** The content keys for what this device follows, the one that counts first: the smallest hash, so all choose alike. A key a followed removal replaced, or this device itself has left (`past`, by name), never counts again. */
export const links = (b: Book, f: string[], past: string[]) => { const on = list(b, f), now = mark(f), dead = new Set([...past, ...followed(b, f).flatMap((o) => o.ends ?? [])]); return b.links.filter((l) => l.f === now && !dead.has(l.k) && genuine(l, on.get(l.by)?.sign)).sort((x, y) => (hashOf(x) < hashOf(y) ? -1 : 1)); };
/** Listed devices that haven't said they follow what this one does, with when they last said anything. */
export const behind = (b: Book, f: string[], me: string) => { const now = mark(f); return devicesOf(list(b, f)).filter((d) => d.id !== me && !b.here.some((h) => h.by === d.id && h.f === now)).map((d) => ({ id: d.id, name: d.name, pub: d.pub, at: b.here.find((h) => h.by === d.id)?.at ?? 0 })); };

// ---- an order to erase ----
/** What an erase order does here now. `listed`: its giver was on the list this device last followed; `unlock`: this device has one of its own; `only`: it may hold the only complete copy; `seen`: days this device has really been on since the order locked it. */
export function eraseStep(o: { listed: boolean; no: boolean; unlock: boolean; only: boolean; seen: number }): { do: "ignore" | "erase" } | { do: "wait"; days: number } | { do: "stay"; why: "unlock" | "only" } {
  if (!o.listed || o.no) return { do: "ignore" };
  if (!o.unlock) return { do: "stay", why: "unlock" };
  if (o.only) return { do: "stay", why: "only" };
  return o.seen >= 3 ? { do: "erase" } : { do: "wait", days: 3 - Math.max(0, Math.floor(o.seen)) };
}
