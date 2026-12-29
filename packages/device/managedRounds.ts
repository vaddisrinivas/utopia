// Devices managed through a workspace (ADR 0172), both ends. A managed device reads its owner's word before anything else, takes the limits, does the order and answers; the
// owner's device keeps the groups and what each device said. Everything travels in the workspace's own share: the owner's signed box for each member, and that member's answer.
import { load } from "@utopia/util/loadPort";
import { log } from "@utopia/net/log";
import { dropRules, heard, holds, onlineOn, relayDay, setHeld, shutApps, takeRules, wasErased } from "@utopia/net/manage";
import { appsOf, heardHere, kept, limitsProblem, managedIn, unheard, type Rules } from "@utopia/net/rules";
import { workspaces } from "@utopia/runtime/perms";
import { answer, close, order as leaveOrder, ordered, report, type From, type Share, type Slice } from "@utopia/runtime/session/shared";
import { fingerprint, keyOf, sign, verify } from "@utopia/spec/sign";
import { utcDay } from "@utopia/util/date";
import { shaHex } from "@utopia/util/hash";
import { newId } from "@utopia/util/id";
import { tryParse } from "@utopia/util/json";
import { since } from "@utopia/util/time";
import Constants from "expo-constants";
import { UserError, w } from "@utopia/util/say";
import { ls } from "@utopia/util/store";
import { isOn, need } from "@utopia/util/switches";
import { library, read, whoAmI, write } from "./device";
import { heardLog, myReport, type Group, type Report } from "./deviceDesk";
import { deviceLog, logDevice, type LogEntry } from "./deviceLog";
import { notAmong, ownIds } from "./notTheirs";
import { leaveNote, noteAt } from "./ownNotes";
import { door } from "./shareDoor";
import { lossOf, unmanage } from "./shareRounds";
import { drop, goingApps, indexId, indexOf, isIndex, nameIn, share, shareOf } from "./workspaceShare";

/** One order for one managed device. The box it lies in is signed by the owner, so it carries no signature of its own. `n` rises; only the highest counts. */
export type Word = { v: 1; id: string; ws: string; to: string; what: "agree" | "lock" | "unlock" | "erase"; n: number; at: number; by: string };
export type Told = { did: "yes" | "no" | "locked" | "opened" | "left" | "erased"; left?: string[]; dropped?: number; /** published pages that may still be public */ pages?: number; /** the person has the workspace on another device of their own too */ also?: true };
type Here = { n: number; id?: string; what?: Word["what"]; /** the answer, until the relay has it */ say?: Told; ask?: { rules: Rules; id: string }; /** orders that came while their kind was switched off: never carried out, also once it is on */ passed?: string[]; /** last report */ at?: number; said?: string };
export type Dev = { group: string; key: string; name: string; /** what its request said */ from?: From; inv?: string; in?: true; gone?: true; seen?: number; report?: Report; /** when it was last told that its owner is back */ again?: number; order?: { id: string; what: Word["what"]; at: number; put: number; told?: Told } };
export type Place = { n: number; groups: Group[]; devices: Record<string, Dev>; invites: Record<string, string> };
type Kept = { here?: Record<string, Here>; mine?: Record<string, Place>; /** by workspace: what its owner left for this device, should it own the workspace one day */ given?: Record<string, Place> };
/** The owner's list of managed devices for the next owner. It lies among the orders, where only the one it is for can read it and only the owner can write. */
type Given = { v: 1; ws: string; to: string; what: "owner"; /** none: this device isn't to own it any more */ place?: Place };
const AT = "utopia:manage", HOLDS = "utopia:manageHolds", HOUR = 36e5, all = () => read<Kept>(AT, {});
const text = (x: unknown, most = 200): x is string => typeof x === "string" && x.length <= most, count = (x: unknown) => x === undefined || (Number.isSafeInteger(x) && (x as number) >= 0);

// ---- on a managed device
const here = (ws: string): Here => all().here?.[ws] ?? { n: 0 };
const setHere = (ws: string, h: Here | null) => { const a = all(), { [ws]: _, ...rest } = a.here ?? {}; write(AT, { ...a, here: h ? { ...rest, [ws]: h } : rest }); };
const WHAT: Word["what"][] = ["agree", "unlock", "lock", "erase"];
const isWord = (o: unknown): o is Word => { const x = o as Word | null; return !!x && typeof x === "object" && x.v === 1 && text(x.id) && WHAT.includes(x.what) && Number.isSafeInteger(x.n) && typeof x.at === "number" && text(x.by); };
/** The order in the owner's word that is for this device in this workspace: the one with the highest number, of two alike the stricter. */
export const wordFor = (orders: unknown, ws: string, me: string): Word | undefined =>
  (Array.isArray(orders) ? orders : []).filter((o): o is Word => isWord(o) && o.ws === ws && o.to === me).sort((a, b) => b.n - a.n || WHAT.indexOf(b.what) - WHAT.indexOf(a.what) || (a.id < b.id ? -1 : 1))[0];
/** Limits for some apps never turn into limits for the whole of Utopia by themselves: the person is asked again. */
const wider = (ws: string, r: Rules) => { const k = kept(ws); return !!k && k.rules.limits.scope === "workspace" && r.limits.scope === "all"; };
/** The limits as the workspace's owner signed them for this device, or null. */
const signedFor = (ws: string, c: Share, raw: string) => { const r = tryParse<Rules | null>(raw, null); return r && r.ws === ws && r.to === c.me && verify(r) === c.owner && !limitsProblem(r.limits) ? r : null; };
/** Whether the person is asked before these limits count: "" for wider ones, the id of the owner's question for the first ones and for a device that lost its place there and asked to be let in once more. */
function toAsk(ws: string, r: Rules, o: Word | undefined): string | undefined {
  const h = here(ws), k = kept(ws), fresh = o?.what === "agree" && o.id !== h.id;
  if (fresh && (k === undefined || o.n > h.n)) return o.id;
  return wider(ws, r) ? "" : undefined;
}
function takeText(ws: string, c: Share, raw: string | undefined, o: Word | undefined) {
  if (raw === undefined) return;
  const r = signedFor(ws, c, raw), h = here(ws);
  if (!r) return log("", "sync", "limits from a workspace's owner didn't pass the check");
  const id = toAsk(ws, r, o), known = JSON.stringify(h.ask?.rules) === JSON.stringify(r);
  if (id !== undefined) {
    if (known || (!id && h.passed?.includes(`limits/${r.n}`))) return; // asked already, or answered with no: these limits are not asked about again
    setHere(ws, { ...h, ask: { rules: r, id } });
    return library.note({ app: "utopia", key: `asked/${ws}/${r.n}`, title: w("{name} will manage this device", { name: r.by }), body: w("Settings › Devices says what is left to do.") }); // whoever waits on another page finds the question
  }
  if (kept(ws) === undefined) return;
  const bad = takeRules(r, c.owner, c.me);
  if (bad) log("", "sync", bad);
}
/** What was not sent goes with an erase: the owner is told how much that was. */
const unsentOf = (ws: string) => goingApps(indexId(ws)).reduce((n, a) => n + (library.get(a) ? lossOf(a) : 0), 0);
/** The sync's marks for a shared app carry its name (`utopia:syncRev:<space>/<app>@<relay>`): gone with it. */
const dropMarks = (apps: string[]) => Array.from({ length: ls().length }, (_, i) => ls().key(i) ?? "").filter((k) => k.startsWith("utopia:sync") && apps.some((a) => k.includes(`/${a}@`))).forEach((k) => ls().removeItem(k));
async function eraseHere(ws: string, o: Word): Promise<Told> {
  if (kept(ws)) shutApps(ws, o.by); // first, so that nothing opens when the erase stops halfway or leaves something
  const dropped = unsentOf(ws), apps = goingApps(indexId(ws)), name = kept(ws)?.rules.wsName ?? workspaces.get(ws)?.name ?? "", also = kept(ws)?.elsewhere, again = here(ws).id === o.id, left = await (await load("erase")).eraseWorkspace(ws);
  if (!again) library.note({ app: "utopia", key: `erased/${o.id}`, title: w("This device was removed from {workspace}.", { workspace: name }), body: w("Changes that weren't sent are deleted.") });
  dropMarks(apps);
  const n = await (await import("@utopia/sync/publish")).pagesLeft(ws), pages = n ? { pages: n } : {};
  if (left.length) return { did: "left", left: left.slice(0, 12), dropped, ...pages };
  if (holds(ws)) setHeld(null, ws);
  return { did: "erased", dropped, ...pages, ...(also && { also }) };
}
async function carryOut(ws: string, o: Word): Promise<Told> {
  if (o.what === "erase") return eraseHere(ws, o);
  const lock = o.what === "lock";
  shutApps(ws, lock ? o.by : "");
  if (lock && kept(ws)?.rules.limits.scope === "all") setHeld({ by: o.by, at: o.at, ws }); else if (holds(ws)) setHeld(null, ws);
  return { did: lock ? "locked" : "opened" };
}
/** Sends the answer that waits. Only after "erased" arrived does the last thing go that could sign it: the share itself. */
async function sayIt(ws: string, c: Share) {
  const h = here(ws);
  if (!h.say || !h.id) return;
  await answer(c, h.id, JSON.stringify(h.say));
  if (h.say.did !== "erased") return setHere(ws, { ...h, say: undefined, ...(h.say.did === "left" && { what: undefined }) });
  setHere(ws, null);
  drop(ws);
  dropMarks([indexId(ws)]);
}
/** Erased here, or that has begun, and the owner doesn't know yet: the share is kept for that answer alone, no round of it runs, nor of an app in it (`ws`: the one it is in). */
export const ending = (id: string, ws = isIndex(id) ? id.slice(3) : "") => !!ws && (here(ws).say?.did === "erased" || wasErased(ws, library.shareOf(indexId(ws))?.me));
/** An order not done yet: a new one, or an erase that left something behind. */
const toDo = (h: Here, o: Word) => o.what !== "agree" && !h.passed?.includes(o.id) && (o.n > h.n && o.id !== h.id ? true : o.id === h.id && h.what === undefined);
const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const isPlace = (p: unknown): p is Place => isRecord(p) && count(p.n) && isRecord(p.devices) && isRecord(p.invites) && Array.isArray(p.groups) && p.groups.every((g) => isRecord(g) && text(g.id) && text(g.name) && !limitsProblem(g.limits))
  && Object.values(p.devices).every((d) => isRecord(d) && text(d.key) && text(d.name) && text(d.group));
/** Keeps what the owner left for the one who owns the workspace after them. */
function takeGiven(ws: string, orders: unknown, me: string) {
  const g = (Array.isArray(orders) ? (orders as (Given | null)[]) : []).find((x) => x?.v === 1 && x.what === "owner" && x.ws === ws && x.to === me), a = all();
  if (g && !g.place && a.given?.[ws]) { const { [ws]: _gone, ...given } = a.given; write(AT, { ...a, given }); }
  if (g?.place && isPlace(g.place) && JSON.stringify(a.given?.[ws]) !== JSON.stringify(g.place)) write(AT, { ...a, given: { ...a.given, [ws]: g.place } });
}
const letPass = (ws: string, o: Pick<Word, "id">) => { const h = here(ws), had = h.passed ?? []; if (h.id !== o.id && !had.includes(o.id)) setHere(ws, { ...h, passed: [...had, o.id].slice(-50) }); };
/** While managing is switched off the owner's word is only looked at, so that an order in it isn't carried out later without a new one. */
async function overlook(id: string) {
  const ws = id.slice(3), c = library.shareOf(id);
  if (!c || c.role === "owner" || c.both) return;
  const got = await ordered({ ...c }), o = got.old ? undefined : wordFor(got.orders, ws, c.me);
  if (o && o.what !== "agree") letPass(ws, o);
}
/** A newer word of the owner, whoever read it first (device.ts setShare): the quiet days start again. On a device whose person had gone on without them, what they agreed to holds as before, without joining again. */
export function spoke(ws: string) { const back = heard(ws), r = kept(ws)?.rules; if (back && r) library.note({ app: "utopia", key: `back/${ws}`, title: w("{name} manages this device again", { name: r.by }), body: w("The limits are as they were before.") }); }
/** The owner's newest word with limits was there. */
const told = (got: { old?: true; rulesText?: string }) => !got.old && got.rulesText !== undefined;
/** Does an order that isn't done yet. An erase that has begun is always finished, whatever the owner says next: it is gone through again, and told. */
async function obey(ws: string, o: Word) {
  const begun = ending(indexId(ws));
  if (!(begun || kept(ws) !== undefined) || !toDo(here(ws), o)) return;
  const say = await (begun ? eraseHere : carryOut)(ws, o);
  setHere(ws, { ...here(ws), n: o.n, id: o.id, what: o.what, say });
}
/** A share the person made themself of an app that is the workspace's now ends for its people too, so they are told; device.ts `ownShare` only drops it here. */
async function endOwn(ws: string) { for (const id of kept(ws) ? appsOf(ws) : []) { const s = library.shareOf(id); if (s?.role === "owner") await close({ ...s }).then(() => library.setShare(id, null)).catch((e) => log(id, "sync", (e as Error).message)); } }
/** The owner's word for this device in one workspace: the limits, then the order. False when nothing could be read, or only a word older than the one known here: that one is being kept back. None at all is no such sign, a relay may have forgotten it or be set up anew. */
async function hear(id: string): Promise<boolean> {
  const ws = id.slice(3), had = library.shareOf(id);
  if (!had || had.role === "owner" || had.both) return false;
  const c = { ...had }, got = await ordered(c);
  if (c.no !== had.no) library.setShare(id, { ...library.shareOf(id)!, no: c.no });
  if (!got.old && here(ws).say?.did !== "erased") {
    const o = wordFor(got.orders, ws, c.me);
    takeGiven(ws, got.orders, c.me);
    takeText(ws, c, got.rulesText, o);
    await endOwn(ws);
    if (o?.what === "erase" && !isOn("erase")) letPass(ws, o);
    if (o) await obey(ws, o);
    lacks(ws, c, o);
    askedOf(ws, got, o);
  }
  await sayIt(ws, c);
  return !got.old;
}
/** The group was asked and asks for no erase: the phone may open the workspace's apps (rules.ts heardHere). A question still open to the person is no answer yet. Where they had gone on without the owner, a relay that answers without any word of theirs is enough: it may have forgotten it. */
function askedOf(ws: string, got: { out?: true; old?: true; rulesText?: string }, o: Word | undefined) {
  if (!here(ws).ask?.id && !got.out && (told(got) || (!got.old && kept(ws)?.free)) && (o?.what !== "erase" || !isOn("erase"))) heardHere.add(ws);
}
/** Before a share or a workspace is left: a phone put back from a backup asks the group now. Without its answer nothing is sent and nothing is left; what wasn't sent stays here. */
export async function heardFirst(id: string) {
  for (const ws of managedIn().filter((x) => unheard(x) && (id === indexId(x) || appsOf(x).includes(id)))) {
    await hear(indexId(ws));
    if (unheard(ws)) throw new UserError("{name}: hasn't answered yet.", { name: kept(ws)?.rules.wsName ?? workspaces.get(ws)?.name ?? ws });
  }
}
/** The owner's list, which everybody gets, names the last order for this device. As long as the box doesn't hold it, the workspace's apps stay shut. */
function lacks(ws: string, c: Share, o: Word | undefined) {
  const named = (library.sharedBase(indexId(ws)).members?.[c.me] as { order?: string } | undefined)?.order, h = here(ws), k = kept(ws);
  if (!named || !k) return;
  if (named !== h.id && named !== o?.id) shutApps(ws, "?");
  else if (k.shut === "?") shutApps(ws, h.what === "lock" ? k.rules.by : "");
}
/** The managed workspaces' apps that are here, by name: what is gone after the round was taken out by the owner. */
const heldHere = () => new Map(managedIn().map((ws) => [ws, appsOf(ws).flatMap((a) => { const p = library.get(a); return p ? [{ id: a, name: p.name }] : []; })]));
/** An app taken out of the workspace is erased in the same round (shareRounds.ts); this says so, once. */
function sayOut(was: ReturnType<typeof heldHere>) {
  for (const [ws, apps] of was) {
    const out = kept(ws) ? apps.filter((a) => !library.get(a.id)) : [];
    if (!out.length) continue;
    dropMarks(out.map((a) => a.id));
    library.note({ app: "utopia", title: w("{app} was taken out of {workspace}", { app: out.map((a) => a.name).join(", "), workspace: kept(ws)!.rules.wsName }), body: w("It is gone from this device. Changes that weren't sent are deleted.") });
  }
}
async function sayHow(id: string) {
  const ws = id.slice(3), c = library.shareOf(id), h = here(ws), k = kept(ws);
  if (!c?.code || c.role === "owner" || k === undefined) return;
  const said = JSON.stringify({ ...myReport(Constants.expoConfig?.version ?? "", unsentOf(ws)), ...(k?.free && { free: true }) }), of = shaHex(said, 16);
  if (since(h.at ?? 0, Date.now()) < (h.said === of ? 6 * HOUR : HOUR / 4)) return;
  await report(c, said);
  setHere(ws, { ...here(ws), at: Date.now(), said: of });
}
/** What the person at a device that asked to join is shown before anything of the workspace comes; later, when the limits are to grow from some apps to the whole of Utopia. */
export const asked = (): Rules | null => (isOn("managed") ? Object.values(all().here ?? {}).find((h) => h.ask)?.ask!.rules : undefined) ?? null;
/** A device let in once more that says no is out of its owner's reach: what it still has of the workspace stays closed until a yes. A lock the owner gave stays either way. */
function closeUntil(ws: string, yes: boolean) { const shut = kept(ws)?.shut ?? ""; if (shut === (yes ? "?" : "")) shutApps(ws, yes ? "" : "?"); }
export async function agree(yes: boolean) {
  const r = asked(), c = r && shareOf(r.ws);
  if (!r || !c) throw new UserError("There is nothing to answer here any more");
  if (yes) notAmong(r);
  const h = here(r.ws), asks = !!h.ask!.id, bad = yes ? takeRules(r, c.owner, c.me) : "";
  if (bad) throw new UserError(bad);
  setHere(r.ws, { ...h, ask: undefined, ...(asks && { id: h.ask!.id, say: { did: yes ? "yes" : "no" } as Told }) });
  if (!asks) return void (yes || letPass(r.ws, { id: `limits/${r.n}` }));
  closeUntil(r.ws, yes);
  await sayIt(r.ws, c);
  if (yes) return;
  await library.syncShared(indexId(r.ws), true).catch(() => false); // takes the request back, so that its owner isn't asked again; if that doesn't arrive, the next request takes its place
  setHere(r.ws, null); library.setShare(indexId(r.ws), null);
}

// ---- on the owner's device
const NONE: Place = { n: 0, groups: [], devices: {}, invites: {} };
/** What this device keeps for a workspace it owns, or what another of one's own devices wrote since it was the owner: the higher number is the newer list. */
export const place = (ws: string): Place => { const here = all().mine?.[ws], note = noteAt(`manage/${ws}`)?.body as Place | undefined; return { ...NONE, ...(note && (!here || note.n > here.n) ? note : here) }; };
function setPlace(ws: string, p: Place, tell = true) { const a = all(); write(AT, { ...a, mine: { ...a.mine, [ws]: p } }); if (tell) leaveNote(`manage/${ws}`, p as unknown as Record<string, unknown>); }
const setDev = (ws: string, m: string, d: Partial<Dev>, tell = true) => { const p = place(ws); setPlace(ws, { ...p, devices: { ...p.devices, [m]: { ...p.devices[m]!, ...d } } }, tell); };
export const wsName = (ws: string) => workspaces.get(ws)?.name ?? "";
const mine = (ws: string): Share => { const c = shareOf(ws); if (c?.role !== "owner") throw new UserError("Only the owner of {name} can do that", { name: wsName(ws) }); return c; };
/** Above every number given before, also by another of the owner's devices. */
const nextN = (ws: string) => { const p = place(ws), n = Math.max(p.n + 1, Date.now()); setPlace(ws, { ...p, n }); return n; };
const myName = (ws: string) => mine(ws).name || whoAmI();
const wrote = (ws: string, did: LogEntry["did"], m: string, to?: string) => { const c = mine(ws); logDevice({ ws, did, device: { id: m, name: place(ws).devices[m]?.name ?? "" }, by: { id: keyOf(c.key), name: whoAmI() }, ...(to && { to }) }, c.key); leaveNote(`past/${ws}`, { log: deviceLog(ws).slice(0, 40) }); };
/** What another of the owner's own devices wrote down (the note is signed by it), and devices that left by themselves. */
function catchUp(ws: string) {
  const log = noteAt(`past/${ws}`)?.body.log as LogEntry[] | undefined, on = library.sharedBase(indexId(ws)).members;
  for (const by of new Set((Array.isArray(log) ? log : []).map((e) => e?.by?.id))) heardLog(log!.filter((e) => e?.by?.id === by), { ws, owner: by, keyOf: (id) => id });
  if (on) for (const [m, d] of Object.entries(place(ws).devices)) if (d.in && !d.gone && !on[m]) { wrote(ws, "left", m); library.note({ app: "utopia", title: w("{device} left", { device: d.name }), body: w("Its data of your workspace is gone from it.") }); offList(ws, m); }
}

/** Writes into one member's box, and keeps in the share which orders wait for an answer. */
async function into(ws: string, m: string, change: Parameters<typeof leaveOrder>[3], key = place(ws).devices[m]!.key) {
  const id = indexId(ws), c = { ...mine(ws) }, { members, head } = library.sharedBase(id);
  await leaveOrder(c, { members, head }, { id: m, key }, change);
  library.setShare(id, { ...library.shareOf(id)!, open: c.open });
}
const groupOf = (ws: string, id: string): Group => { const g = place(ws).groups.find((x) => x.id === id); if (!g) throw new UserError("That group isn't there any more"); return g; };
function rulesFor(ws: string, m: string): string {
  const g = groupOf(ws, place(ws).devices[m]!.group);
  return JSON.stringify(sign({ v: 1 as const, ws, wsName: wsName(ws), by: myName(ws), to: m, n: nextN(ws), group: g.id, name: g.name, holds: holdsOf(ws), own: ownIds(), limits: g.limits }, mine(ws).key));
}
const sendRules = async (ws: string, m: string) => { const rulesText = rulesFor(ws, m); await into(ws, m, (had) => ({ ...had, rulesText })); };
/** What lies in the owner's word for `m`, should they own the workspace next: asked by a hand-over, and in each round for a stand-in, who may have to go on alone. */
export async function passOn(ws: string, m: string, now = false) {
  const key = library.sharedBase(indexId(ws)).members?.[m]?.key, { groups, devices, invites, n } = place(ws);
  if (!key || !Object.keys(devices).length && !groups.length) return;
  const g: Given = { v: 1, ws, to: m, what: "owner", place: { n, groups, invites, devices: Object.fromEntries(Object.entries(devices).filter(([k]) => k !== m).map(([k, { report: _r, ...d }]) => [k, d])) } };
  const mark = `${ws}/${m}`, said = shaHex(JSON.stringify(g.place), 16), was = read<Record<string, string>>(HOLDS, {});
  if (!now && was[mark] === said) return; // `now`: a hand-over; the one who gets it may have had the same list before and given it back
  await into(ws, m, (had) => ({ ...had, orders: [...(had.orders ?? []).filter((x) => (x as Given | null)?.what !== "owner"), g] }), key);
  const { [mark]: _was, ...rest } = read<Record<string, string>>(HOLDS, {}); write(HOLDS, now ? rest : { ...rest, [mark]: said }); // the next owner keeps it: nothing to take back
}
/** Who isn't the stand-in any more doesn't keep the list. */
async function takeBack(ws: string) {
  const members = library.sharedBase(indexId(ws)).members ?? {};
  for (const mark of Object.keys(read<Record<string, string>>(HOLDS, {})).filter((k) => k.startsWith(`${ws}/`))) {
    const m = mark.slice(ws.length + 1), key = members[m]?.key;
    if (members[m]?.standIn) continue;
    if (key) await into(ws, m, (had) => ({ ...had, orders: (had.orders ?? []).map((x) => ((x as Given | null)?.what === "owner" ? { v: 1, ws, to: m, what: "owner" } : x)) }), key);
    const { [mark]: _done, ...rest } = read<Record<string, string>>(HOLDS, {}); write(HOLDS, rest);
  }
}
/** This device owns the workspace now: the devices the owner before it managed are its own to look after. Each gets its limits signed by the new owner. */
async function adopt(ws: string) {
  const { [ws]: p, ...given } = all().given ?? {};
  if (!p) return;
  setPlace(ws, p);
  for (const [m, d] of Object.entries(p.devices)) if (!d.gone && p.groups.some((g) => g.id === d.group)) await sendRules(ws, m);
  write(AT, { ...all(), given });
  const n = Object.values(p.devices).filter((d) => !d.gone).length;
  if (n) library.note({ app: "utopia", key: `managing/${ws}`, title: w("You look after the devices of {workspace} now: {n}", { workspace: indexOf(ws).name, n }), body: w("QR codes and links the owner before you made for new devices don't work any more. Make new ones in Settings › Devices.") });
}
/** Out of the workspace on its managed devices too, with what they hadn't sent: only what the owner took out, or a person on the list. A managed device, and one that is gone since, takes nothing from the others. */
function holdsOf(ws: string): string[] {
  const id = indexId(ws), members = library.sharedBase(id).members ?? {}, on = place(ws).devices, me = mine(ws).me;
  return [...new Set([...goingApps(id), ...indexOf(ws).out.filter((x) => x.by !== me && (on[x.by] || !members[x.by])).map((x) => x.id)])];
}
/** The apps a workspace holds are signed into the limits, so that one taken out is known as taken out, and so are the ids of the manager's own devices: sent again when they changed. */
async function keepHolds(ws: string) {
  const now = JSON.stringify([holdsOf(ws).sort(), ownIds().sort()]), was = read<Record<string, string>>(HOLDS, {});
  if (was[ws] === now) return;
  for (const [m, d] of Object.entries(place(ws).devices)) if (d.in && !d.gone) await sendRules(ws, m);
  write(HOLDS, { ...was, [ws]: now });
}
/** An order for a device nobody knows would be said to be on its way. */
const known = (ws: string, m: string) => { need("managed"); if (!Object.hasOwn(place(ws).devices, m)) throw new UserError("That device isn't on the list any more"); };
/** Gives an order to one managed device. The caller has asked for this device's own unlock (proof.ts). */
export async function orderTo(ws: string, m: string, what: Word["what"], rulesText?: string) {
  known(ws, m);
  if (what === "erase") need("erase");
  const was = place(ws).devices[m]!.order;
  if ((what === "lock" || what === "unlock") && was?.what === "erase" && was.told?.did !== "erased") throw new UserError("An erase is on its way to this device. A lock would take its place.");
  const o: Word = { v: 1, id: newId(16), ws, to: m, what, n: nextN(ws), at: Date.now(), by: myName(ws) };
  await into(ws, m, (had) => ({ ...had, ...(rulesText && { rulesText }), orders: [o] }));
  setDev(ws, m, { order: { id: o.id, what, at: o.at, put: o.at } });
  const id = indexId(ws), members = library.sharedBase(id).members;
  if (members?.[m]) await library.syncShared(id, false, { ...members, [m]: { ...members[m]!, order: o.id } as (typeof members)[string] });
  if (what !== "agree") wrote(ws, what === "lock" ? "locked" : what === "unlock" ? "unlocked" : "erased", m);
}
export async function saveGroup(g: Group) {
  need("managed");
  const p = (mine(g.ws), place(g.ws)), id = g.id || newId(), bad = limitsProblem(g.limits);
  if (bad) throw new UserError(bad);
  setPlace(g.ws, { ...p, groups: [...p.groups.filter((x) => x.id !== id), { ...g, id }] });
  for (const [m, d] of Object.entries(p.devices)) if (d.group === id && !d.gone) { await sendRules(g.ws, m); wrote(g.ws, "rules", m, g.name); }
  return id;
}
export async function inviteTo(ws: string, group: string): Promise<string> {
  need("managed");
  groupOf(ws, group);
  if (!shareOf(ws)) await share(ws);
  const { link } = await door.invite(indexId(ws)), id = mine(ws).invites!.at(-1)!.id, p = place(ws);
  setPlace(ws, { ...p, invites: { ...p.invites, [id]: group } });
  return link;
}
/** Whether somebody asked through a group's QR: the ordinary list of people asking leaves them out. */
export const forGroup = (index: string, inv?: string) => isIndex(index) && !!inv && !!place(index.slice(3)).invites[inv];
/** Whether this owner manages that member's device: it can never take the workspace over by itself (shareOwners.ts takeNow). */
export const isManaged = (index: string, m: string) => { const x = isOn("managed") && isIndex(index) ? place(index.slice(3)).devices : {}; return Object.hasOwn(x, m) && !x[m]!.gone; };
/** For the owner: that whoever is named as the stand-in couldn't take over, or that nobody here could; "" when that is fine or nobody has joined yet. */
export function noHeir(ws: string): string {
  const id = indexId(ws), others = shareOf(ws)?.role === "owner" ? Object.entries(library.sharedBase(id).members ?? {}).filter(([, x]) => x.role !== "owner") : [], named = others.find(([m, x]) => x.standIn && isManaged(id, m));
  if (others.length && others.every(([m]) => isManaged(id, m))) return w("Every device in this workspace is managed, and a managed device can't take over from you. Invite one that isn't managed and name it as the stand-in.");
  return named ? cantTake(id, named[0]) : "";
}
export const cantTake = (index: string, m: string) => w("{name} is managed, so it can't take over as the stand-in. Name another device.", { name: place(index.slice(3)).devices[m]?.name ?? nameIn(index.slice(3), m) });
/** Those who wait for the owner to compare the number. */
export const asking = (ws: string) => Object.entries(library.shareAsks(indexId(ws))).filter(([m, a]) => forGroup(indexId(ws), a.inv) && !place(ws).devices[m]).map(([m, a]) => ({ id: m, name: a.name?.trim() || w("Someone without a name"), number: fingerprint(a.key), group: place(ws).invites[a.inv!]! }));
/** The number was the same: the device is shown who will manage it and the limits. It gets nothing of the workspace before its person agrees. */
export async function letIn(ws: string, m: string) {
  need("managed");
  const a = library.shareAsks(indexId(ws))[m], group = a?.inv && place(ws).invites[a.inv];
  if (!a || !group) throw new UserError("This request isn't open any more. If the device asked again, compare the number of its new request.");
  setDev(ws, m, { group, key: a.key, ...(a.from && { from: a.from }), inv: a.inv, name: a.name?.trim() || w("Someone without a name") });
  await orderTo(ws, m, "agree", rulesFor(ws, m));
}
export const renameTo = async (ws: string, m: string, name: string) => { mine(ws); known(ws, m); setDev(ws, m, { name }); };
export async function moveTo(ws: string, m: string, group: string) {
  const g = (known(ws, m), groupOf(ws, group));
  setDev(ws, m, { group });
  await sendRules(ws, m);
  wrote(ws, "group", m, g.name);
}
/** Out of the workspace first, then the order to erase: the device's answer still counts, however late. */
export async function removeFrom(ws: string, m: string) {
  known(ws, m);
  need("erase"); // it takes the workspace off that device; the list of people removes somebody without that
  if (library.sharedBase(indexId(ws)).members?.[m]) await library.removeMember(indexId(ws), [m]);
  setDev(ws, m, { gone: true });
  wrote(ws, "removed", m);
  await orderTo(ws, m, "erase");
}
const DIDS: Told["did"][] = ["yes", "no", "locked", "opened", "left", "erased"];
const isTold = (x: unknown): x is Told => { const t = x as Told | null; return !!t && DIDS.includes(t.did) && count(t.dropped) && count(t.pages) && [undefined, true].includes(t.also) && (t.left === undefined || (Array.isArray(t.left) && t.left.every((n) => text(n)))); };
const isReport = (x: unknown): x is Report => { const r = x as Report | null; return !!r && text(r.version, 40) && r.unsent !== undefined && [r.unsent, r.synced, r.backup].every(count) && [undefined, "sync", "backup", "rules"].includes(r.problem) && [undefined, true].includes(r.free); };
/** Once, with the erased device's own name: that the person has the workspace on another device too, and nothing about that one. */
const noteAlso = (id: string, d: Dev, told: Told) => { if (told.also && !d.order?.told) library.note({ app: "utopia", key: `also/${id}`, title: w("This person has the workspace on another device too."), body: d.name }); };
/** What a round of a workspace brought from its devices: how they are, and their answers. device.ts hands it over. */
export function heardBack(index: string, part: Pick<Slice, "reports" | "answers">) {
  const ws = index.slice(3);
  if (!isOn("managed") || !isIndex(index) || !all().mine?.[ws]) return;
  for (const [m, t] of Object.entries(part.reports ?? {})) { const r = tryParse<unknown>(t, null); if (place(ws).devices[m] && isReport(r)) setDev(ws, m, { report: r, seen: Date.now() }, false); }
  for (const [id, a] of Object.entries(part.answers ?? {})) {
    const d = place(ws).devices[a.from], told = tryParse<unknown>(a.text, null);
    if (!d || d.order?.id !== id || !isTold(told)) continue;
    noteAlso(id, d, told);
    setDev(ws, a.from, { order: { ...d.order, told }, seen: Date.now() });
  }
}
const offList = (ws: string, m: string) => { const p = place(ws), { [m]: _, ...devices } = p.devices; setPlace(ws, { ...p, devices }); };
/** Let in, no answer yet, and that device joined once more: most likely nobody will answer there, so its owner isn't shown it. It is kept, for a second device from the same backup looks just the same, and a yes counts whenever it comes. */
export const askedAnew = (ws: string, d: Dev) => !d.in && !d.gone && !d.order?.told && !!d.from && Object.entries({ ...library.shareAsks(indexId(ws)), ...place(ws).devices }).some(([m, x]) => !place(ws).devices[m]?.gone && x.from?.dev === d.from!.dev && x.from.at > d.from!.at);
/** Lets in whoever agreed, and forgets who didn't: from what was written down, so a stop in between loses nothing. */
async function admitAgreed(ws: string) {
  if (!isOn("workspaceShareAndHandOver")) return;
  for (const [m, d] of Object.entries(place(ws).devices)) {
    if (d.in || d.gone || d.order?.what !== "agree" || !d.order.told) continue;
    if (d.order.told.did !== "yes") { offList(ws, m); continue; }
    await library.admit(indexId(ws), m, "editor", { key: d.key, name: d.name, inv: d.inv, from: d.from });
    setDev(ws, m, { in: true });
    wrote(ws, "added", m);
  }
}
/** One that said it is erased has nothing of the workspace left: off the list of people too, as by Remove. */
async function outErased(ws: string) {
  for (const [m, d] of Object.entries(place(ws).devices)) {
    if (d.gone || d.order?.what !== "erase" || d.order.told?.did !== "erased" || !library.sharedBase(indexId(ws)).members?.[m]) continue;
    await library.removeMember(indexId(ws), [m]);
    setDev(ws, m, { gone: true, in: undefined }); // without `in` it stays on the devices list, which says it is erased
  }
}
/** A device whose person went on without a manager says so: the owner who is back signs its limits anew, twice a day at most, and with that word everything holds as before. */
async function takeUp(ws: string) {
  for (const [m, d] of Object.entries(place(ws).devices)) {
    if (!d.in || d.gone || !d.report?.free || since(d.again ?? 0, Date.now()) < 12 * HOUR) continue;
    await sendRules(ws, m);
    setDev(ws, m, { again: Date.now() }, false);
  }
}
/** The box is the device's to write too, so an order without an answer is put back, twice a day; one that left something behind is given again. */
async function putBack(ws: string) {
  for (const [m, d] of Object.entries(place(ws).devices)) {
    const o = d.order;
    if (!o || (o.what === "erase" && !isOn("erase")) || (o.told && o.told.did !== "left") || since(o.put, Date.now()) < 12 * HOUR) continue;
    const word: Word = { v: 1, id: o.id, ws, to: m, what: o.what, n: nextN(ws), at: o.at, by: myName(ws) };
    await into(ws, m, (had) => ({ ...had, orders: (had.orders ?? []).some((x) => (x as Word | null)?.id === o.id) ? had.orders : [word] }));
    setDev(ws, m, { order: { ...o, put: Date.now() } }, false);
  }
}

/** Counts today for the managers whose word could be read in this round (`met`), by the clock of each one's relay, or this device's where that tells no date: a day on which a word was kept back, or the relay didn't answer, is no day of silence. */
async function dayPassed(met: Set<string>) {
  const today = utcDay(), due = managedIn().filter((ws) => met.has(ws) && kept(ws)?.day !== today);
  const said = await Promise.all(due.map(async (ws) => [ws, (await relayDay(shareOf(ws)?.relay ?? "")) ?? undefined] as const));
  if (due.length) onlineOn(Object.fromEntries(said.flatMap(([ws, day]) => (day === undefined ? [] : [[ws, day] as const]))));
}
/** A device that asked to join, or has the owner's question before it, looks again soon by itself: the page that waits has nothing else to wake it. */
let again: ReturnType<typeof setTimeout> | undefined;
const unanswered = (id: string) => { const c = library.shareOf(id); return !!c && c.role !== "owner" && !library.sharedBase(id).members?.[c.me]; };
/** Around the regular sync's shares: a managed device hears its owner before anything is sent, and says how it is afterwards. */
export async function withOwners(shares: () => Promise<void>) {
  const ids = Object.keys(library.shares()).filter(isIndex), quiet = (f: () => Promise<unknown>) => f().catch((e) => { log("", "sync", (e as Error).message); return false; });
  if (!isOn("managed")) { await Promise.all(ids.map((id) => quiet(() => overlook(id)))); return shares(); } // no word of a manager is followed, answered or given
  const met = await Promise.all(ids.map((id) => quiet(() => hear(id))));
  for (const ws of managedIn()) if (!shareOf(ws) && !workspaces.get(ws)) dropRules(ws); // never let in, or gone since
  for (const ws of managedIn()) { const c = shareOf(ws); if (c?.role === "owner" && !c.both) unmanage(ws); } // this device owns it now: nobody else is left to change or lift those limits
  const was = heldHere();
  await shares();
  sayOut(was);
  clearTimeout(again);
  if (ids.some(unanswered)) again = setTimeout(() => library.syncSoon(), 20_000);
  if (met.some(Boolean)) await dayPassed(new Set(ids.filter((_, i) => met[i]).map((id) => id.slice(3))));
  for (const id of ids) await quiet(async () => {
    const ws = id.slice(3);
    if (library.shareOf(id)?.role !== "owner") return sayHow(id);
    await adopt(ws);
    if (all().mine?.[ws]) { for (const [m, x] of Object.entries(library.sharedBase(id).members ?? {})) if (x.standIn) await passOn(ws, m); await takeBack(ws); catchUp(ws); await admitAgreed(ws); await outErased(ws); await keepHolds(ws); await takeUp(ws); await putBack(ws); }
  });
}
