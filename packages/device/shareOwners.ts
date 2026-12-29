// Who owns a share, on this device (ADR 0167): handing it over, the stand-in who asks and waits, one's own devices as heirs, and the question when two words stand
// against each other. What people say to each other is in shareVoices.ts, what it means is decided there too; here it is kept, shown and carried out.
import { log } from "@utopia/net/log";
import { managedIds, staysIn } from "@utopia/net/manage";
import { can, type Members } from "@utopia/runtime/session/session";
import { type Choice, Closed, handedOn, newShare, type Share, type Slice } from "@utopia/runtime/session/shared";
import { carry, dueVoice, goWith, heirsIn, judge, listen, ownerSpoke, speak, takeOver, tookBy, voicesOf, type Voice } from "@utopia/runtime/session/shareVoices";
import { isLocked } from "@utopia/sync/applock";
import { moment, UserError, w } from "@utopia/util/say";
import { since } from "@utopia/util/time";
import { isOn, need } from "@utopia/util/switches";
import { fingerprint, keyOf } from "@utopia/spec/sign";
import { landShare, library, read, setAside, taking, whoAmI, write } from "./device";
import { deviceName } from "@utopia/runtime/descriptor";
import { deviceKey, dropNote, leaveNote, listed, myDevice, noteAt, notesOf, type Note } from "./ownNotes";
import { info } from "@utopia/sync/devicesync";
import { ls } from "@utopia/util/store";
import { door, OFFER_LIFE, REFUSE_FOR, type Standing } from "./shareDoor";
import { cantTake, isManaged } from "./managedRounds";
import { goingApps, isIndex } from "./workspaceShare";

const DAY = 864e5, WEEK = 7 * DAY;
/** What this device has heard about a share and its people, beside the list. */
type Heard = {
  /** the highest number of each person's words */ no?: Record<string, number>;
  /** when this device first saw a stand-in ask: a time they name themselves proves nothing */ claims?: Record<string, number>;
  /** one's own claim, and whom it was told to */ mine?: { at: number; told: string };
  /** a stand-in who has taken it over, for this person to choose */ offer?: Choice;
  /** the owners who handed it over since this device is in it, the last one first: whoever held such a device may have done it, so an heir of theirs is still heard */ gave?: string[];
  /** one's own device that owns it, by its name in the list of one's devices */ dev?: { owner: string; by: string; id: string; name: string };
  /** that device handed it to somebody outside: the list it went by until then, with this device as an heir */ handed?: { dev: string; id: string; device: string; /** when this device learned of it, and when it was done, if that is known */ /** this device's last look while its own device still had it: a date before that is a wrong one */ since: number; at: number; when?: number; by: string; key: string; name: string; owner: string; code: string; members: Members; head: Slice["head"] };
  /** the owner whose hand-over this person has agreed to */ kept?: string;
  /** a member: when this device last read what the share holds */ seen?: number;
  /** the number of this device's own latest word: the next one is higher, also after its clock was set back */ spoke?: number;
  /** this device's answer to the offer that ends at `until` */ said?: { until: number; yes: boolean };
  /** everyone who was once named as an heir here: an owner's key in the wrong hands may have taken them off the list */ heirs?: Members;
  /** somebody took this device's share over */ taken?: { by: string; name: string; at: number };
  /** the owner: when everyone was last told the list */ told?: number;
  /** offers up to this end stood while handing over was switched off: a yes to them moves nothing, also later */ passed?: number;
  /** days with the relay reached and no word from the owner (`no`), and with nothing of the share there */ quiet?: { day: number; no: number; days: number; empty: number };
};
const KEY = (id: string) => `utopia:shareHeard:${id}`;
const heard = (id: string) => read<Heard>(KEY(id), {});
const keep = (id: string, more: Partial<Heard>) => { const had = heard(id), next = { ...had, ...more }; if (JSON.stringify(next) !== JSON.stringify(had)) write(KEY(id), next); };
const nextNo = (id: string) => { const no = Math.max(Date.now(), (heard(id).spoke ?? 0) + 1); keep(id, { spoke: no }); return no; };
const membersOf = (id: string): Members => library.sharedBase(id).members ?? {};
const called = (id: string) => library.get(id)?.name ?? id;
const nameOf = (id: string, m: string) => membersOf(id)[m]?.name?.trim() || heard(id).heirs?.[m]?.name?.trim() || w("Someone");
const ownerName = (id: string) => Object.values(membersOf(id)).find((x) => x.role === "owner")?.name?.trim() || w("The owner");
const ownerOf = (id: string) => { const c = library.shareOf(id); if (c?.role !== "owner") throw new UserError("Only the owner of {name} can do that", { name: called(id) }); return c; };
const memberOf = (id: string) => { const c = library.shareOf(id); if (!c) throw new UserError("This app isn't shared"); return c; };
const note = (id: string, key: string, title: string, body: string) => { if (!library.inbox().some((x) => x.key === key)) library.note({ app: id, key, title, body }); };
const here = (id: string) => taking(id);
const apps = (id: string) => (isIndex(id) ? goingApps(id) : []);

// ---- the list, changed by its owner
const relist = (id: string, change: (m: Members) => Members) => { ownerOf(id); return library.syncShared(id, false, change(membersOf(id))); };
const mapped = (m: Members, f: (x: Members[string], k: string) => Members[string]): Members => Object.fromEntries(Object.entries(m).map(([k, x]) => [k, f(x, k)]));
const without = <K extends "offer" | "standIn">(k: K) => ({ [k]: _, ...x }: Members[string]) => x as Members[string];

// ---- taking over
/** Landed at another place, where everything has gone: what an unfinished round to the old one sent counts no more. */
const landed = (id: string, part: Slice, sent: Slice) => { landShare(id, part, sent); ls().removeItem(`utopia:shareOut:${id}`); };
/** This device becomes the owner. Its share is written down before anyone could follow it to nowhere. Never of a workspace that manages it: only that owner hands it over; the days without a no are counted by this device's own clock, and its limits would end. */
async function takeNow(id: string, out: string[] = []) {
  staysIn(id, called(id));
  const c = memberOf(id), base = library.sharedBase(id), sent = here(id), h = heard(id).handed, from = h ? { ...c, code: h.code, owner: h.owner } : c, list = h ?? base;
  if (isLocked(id)) throw new UserError("{name} is locked: unlock it and turn its lock off first", { name: called(id) });
  const { share, base: now } = await takeOver({ ...from }, { ...sent, members: list.members, head: list.head }, base, apps(id), out, Date.now(), { c: { ...c }, part: base, no: nextNo(id) });
  if (library.shareOf(id)?.code !== c.code) return; // left or moved meanwhile
  library.setShare(id, share);
  landed(id, now, sent);
  keep(id, { mine: undefined, claims: undefined, offer: undefined, handed: undefined, told: Date.now() });
  note(id, `took/${id}/${share.code}`, w("You own {name} now", { name: called(id) }), w("The others follow by themselves, or are asked first. What they had not sent comes along."));
  leaveNote(`share/${id}`, { owner: share.owner, relay: share.relay, dev: myId(), device: deviceName() });
}
/** Along with someone who took it over; what is here goes too. */
/** An app of a managing workspace goes to nobody's code but the workspace's; its own list (`ws-<id>`) may follow a new owner. */
const notAlong = (id: string) => { if (!isIndex(id)) staysIn(id, called(id)); };
async function goAlong(id: string, t: Choice, asked: boolean) {
  notAlong(id);
  const c = memberOf(id), base = library.sharedBase(id), sent = here(id), { share, base: now } = await goWith({ ...c }, t, base, sent, apps(id), heard(id).seen);
  if (library.shareOf(id)?.code !== c.code) return;
  const name = called(id), was = ownerName(id), who = nameOf(id, t.by);
  write(`utopia:shareWas:${id}`, { members: base.members, head: base.head, at: Date.now() }); // the way back
  library.setShare(id, asked && t.heir ? { ...share, was: undefined } : share); // a person's answer about an heir is the last word; a stand-in's owner may still come back
  if (now !== base) landed(id, now, sent);
  keep(id, { offer: undefined, claims: undefined });
  note(id, `owner/${id}/${t.key}`, w("{who} owns {name} now", { who, name }), t.heir && !asked ? w("{who} is another device of {was} and took it over on {when}. Your changes go there now.", { who, was, when: new Date(t.at).toLocaleDateString() }) : w("You chose to follow {who}. Your changes go there now.", { who }));
}
/** Back to the owner before, with everything that is here. */
async function goBack(id: string) {
  notAlong(id);
  const c = memberOf(id), p = c.was;
  if (!p) return;
  const base = library.sharedBase(id), old = read<Slice & { at?: number }>(`utopia:shareWas:${id}`, {}), sent = here(id), key = membersOf(id)[p.by]?.key ?? c.owner;
  const { was: _w, both: _b, no: _n, prev: _p, ...rest } = c, share: Share = { ...rest, code: p.code, owner: p.owner, refused: [...(c.refused ?? []), key] }, list = { members: old.members, head: old.head };
  const may = can(old.members?.[c.me]?.role ?? "viewer", "write"), now = may ? await carry({ ...c }, share, list, base, sent, apps(id), old.at ?? 0).catch((e) => { if (e instanceof Closed) return undefined; throw e; }) : undefined; // ended there meanwhile: the next round says so. Not reached: the question stays, to answer again
  if (library.shareOf(id)?.code !== c.code) return;
  library.setShare(id, share);
  if (now) landed(id, now, sent); else write(`utopia:shareBase:${id}`, { ...base, ...list });
}

// ---- hearing the others
/** An owner's device hears one person: the answer to an offer, a stand-in who asks, somebody who took over. */
async function ownerHears(id: string, c: Share, m: string, key: string, v: Voice & { of: string }) {
  const x = membersOf(id)[m], name = called(id), who = nameOf(id, m);
  if (x?.offer && v.offer?.until === x.offer.until) {
    const passed = x.offer.until <= (heard(id).passed ?? 0);
    if (v.offer.yes && !passed && x.offer.until > Date.now()) return void (await library.handOver(id, m));
    await relist(id, (all) => mapped(all, without("offer")));
    if (passed) return;
    return note(id, `offer/${id}/${x.offer.until}`, w("{who} doesn't want to own {name}", { who, name }), w("Nothing changes: you stay the owner."));
  }
  if (x?.standIn && v.claim) claimed(id, m, w("If you still have your devices, refuse. Otherwise the others can follow {who} after 30 days.", { who }));
  const t = tookBy(v.of, m, key, v.took);
  if (!t) return;
  keep(id, { taken: { by: m, name: who, at: t.at } });
  note(id, `taken/${id}/${m}`, w("{who} took over {name}", { who, name }), w("Your copy is complete and stays here. Those who followed get your changes only if they choose you again."));
}
/** A stand-in asks: everyone is told, once, and the days count from when this device saw it. */
function claimed(id: string, m: string, body: string) {
  const h = heard(id), name = called(id), who = nameOf(id, m);
  if (h.claims?.[m]) return;
  keep(id, { claims: { ...h.claims, [m]: Date.now() } });
  note(id, `claim/${id}/${m}/${Date.now()}`, w("{who} asks to take over {name}", { who, name }), body);
}
/** Every owner a word may be about: the one now, the one before a take-over, those who handed it over. */
const ownersOf = (id: string, c: Share) => [c.owner, ...(c.was ? [c.was.owner] : []), ...(heard(id).gave ?? [])];
/** Whether that is one who handed it over: then only a take-over still counts. */
const gone = (c: Share, of: string) => of !== c.owner && of !== c.was?.owner;
/** The stand-in's 30 days are over: this person may choose. */
function offered(id: string, m: string, t: Choice) {
  if (heard(id).offer?.code === t.code) return;
  keep(id, { offer: t });
  note(id, `choose/${id}/${t.code.slice(0, 9)}`, w("{who} took over {name}", { who: nameOf(id, m), name: called(id) }), w("Its owner didn't refuse for 30 days. Follow, or stay with the old list: you choose, in People."));
}
/** A member hears one person who is, or was, named to take over. */
async function memberHears(id: string, c: Share, m: string, key: string, v: Voice & { of: string }) {
  const x = membersOf(id)[m];
  if (x?.standIn && v.claim && !gone(c, v.of)) claimed(id, m, w("Its owner's devices may be lost. Everything goes on as before; if the owner doesn't refuse within 30 days, you choose whom to follow."));
  const t = tookBy(v.of, m, key, v.took);
  if (!t) return;
  const claimedAt = heard(id).claims?.[m] ?? Infinity, does = judge(t, { held: library.sharedBase(id).head?.n ?? 0, stillStandIn: !!x?.standIn, waited: Date.now() - claimedAt >= REFUSE_FOR, refused: c.refused, before: c.was, given: gone(c, v.of) });
  if (does === "go") return goAlong(id, t, false);
  if (does === "both") return ask(id, t);
  if (does === "choose") offered(id, m, t);
}
/** Two words stand against each other: this person decides, and until then nothing leaves. */
function ask(id: string, t: Choice) {
  const c = memberOf(id);
  if (c.both) return;
  library.setShare(id, { ...c, both: t });
  note(id, `both/${id}/${t.key}/${c.was ? "since" : "first"}`, w("Who owns {name}?", { name: called(id) }), w("Two devices say it is theirs. Your changes wait here until you choose, in People."));
}
/** What was heard follows the list: heirs are remembered, and a claim or an offer goes with its stand-in. */
function sortOut(id: string, c: Share, members: Members) {
  const h = heard(id), still = (m: string) => !!members[m]?.standIn;
  keep(id, { claims: h.claims && Object.fromEntries(Object.entries(h.claims).filter(([m]) => still(m))) });
  if (c.role !== "owner") keep(id, { heirs: { ...h.heirs, ...heirsIn(members) } });
  if (h.offer && !still(h.offer.by)) keep(id, { offer: undefined });
}
/** The owner before has spoken since this person went along with somebody. */
async function beforeSpoke(id: string, c: Share, was: NonNullable<Share["was"]>) {
  if (await ownerSpoke(c)) ask(id, { by: was.by, key: c.owner, name: nameOf(id, was.by), code: c.code, at: Date.now(), n: was.n, heir: true, heirs: was.heirs });
}
/** One person's word, if it is a new one. */
async function hearOne(id: string, c: Share, m: string, key: string) {
  const v = await listen(c, key, ownersOf(id, c));
  if (!v || !(v.no >= (heard(id).no?.[m] ?? 0))) return; // an earlier word shown again
  keep(id, { no: { ...heard(id).no, [m]: v.no } });
  await (c.role === "owner" ? ownerHears : memberHears)(id, c, m, key, v);
}
/** While it is switched off: an offer that stands, and this device's own claim, are not carried out later without a new one. */
const letPass = (id: string, members: Members) => keep(id, { mine: undefined, passed: Math.max(heard(id).passed ?? 0, ...Object.values(members).map((x) => x.offer?.until ?? 0)) });
/** An offer whose time is up is taken off the list, and the owner is told: a yes that comes only now is not carried out. */
async function endOffer(id: string, members: Members) {
  const over = Object.values(members).find((x) => x.offer && x.offer.until <= Date.now())?.offer;
  if (!over) return;
  await relist(id, (all) => mapped(all, without("offer")));
  note(id, `offer/${id}/${over.until}`, w("That offer has ended"), w("Nothing changes: you stay the owner."));
}
const turns: Record<string, number> = {};
const namedIn = (id: string, c: Share, members: Members) => ({ me: c.me, members, before: ((c.role !== "owner" || heard(id).gave) && heard(id).heirs) || {}, was: c.was, now: Date.now() });
/** How many rounds it takes until everybody whose word counts was asked: each asks one. */
export const voices = (id: string) => { const c = library.shareOf(id); return c ? Math.max(1, voicesOf(namedIn(id, c, membersOf(id))).length) : 1; };
/** After a round that reached the share: one more look, at what one of the people named to take over (or the owner before) has said. */
export async function hearOthers(id: string, part: Slice) {
  const c = library.shareOf(id);
  if (!c?.code || c.both) return;
  if (c.role !== "owner") { countDays(id, c, !!part.nothing); if (!part.nothing) keep(id, { seen: Date.now() }); }
  if (part.waits) return; // not certain what holds here: nobody is believed on that
  const members = membersOf(id);
  sortOut(id, c, members);
  if (!isOn("workspaceShareAndHandOver")) return letPass(id, members); // nobody's word about owning it is heard or said
  if (await goOnClaiming(id, c, members)) return;
  if (c.role === "owner") await endOffer(id, members);
  const who = dueVoice({ ...namedIn(id, c, members), turn: (turns[id] = (turns[id] ?? -1) + 1) });
  if (who === "owner") return beforeSpoke(id, c, c.was!);
  if (who) await hearOne(id, c, who.m, who.key);
}
/** The stand-in's own claim: said again to whoever is new, and after 30 days without a no carried out. True when it was. */
async function goOnClaiming(id: string, c: Share, members: Members): Promise<boolean> {
  const mine = heard(id).mine;
  if (!mine) return false;
  if (managedIds().has(id)) { keep(id, { mine: undefined }); return false; } // asked before it was managed
  if (!members[c.me]?.standIn) {
    keep(id, { mine: undefined });
    note(id, `refused/${id}/${mine.at}`, w("{who} refused: {name} stays with them", { who: ownerName(id), name: called(id) }), w("Nothing changes for you."));
    return false;
  }
  if (Date.now() - mine.at >= REFUSE_FOR) { await takeNow(id); return true; }
  const all = Object.entries(members).filter(([m]) => m !== c.me).map(([, x]) => x.key), told = all.map((k) => fingerprint(k)).sort().join();
  if (told !== mine.told) { const no = nextNo(id); for (const k of all) await speak(c, k, { no, claim: { at: mine.at } }); keep(id, { mine: { ...mine, told } }); }
  return false;
}
/** Days on which the relay answered, without a word from the owner or without the share. */
function countDays(id: string, c: Share, nothing: boolean) {
  const day = Math.floor(Date.now() / DAY), q = heard(id).quiet, no = c.no ?? 0;
  if (!q || q.no !== no) return keep(id, { quiet: { day, no, days: 0, empty: nothing ? (q?.empty ?? 0) : 0 } });
  keep(id, { quiet: { day, no, days: q.days + (day > q.day ? 1 : 0), empty: nothing ? q.empty + (day > q.day ? 1 : 0) : 0 } });
}
/** The share ended or was handed on, but an heir may have taken it over before: then this person is asked, instead of losing it or going along. No answer about that: the round fails and comes again. */
export async function stillGoing(id: string): Promise<boolean> {
  const c = library.shareOf(id);
  if (!c || c.role === "owner") return false;
  if (c.both) return true;
  if (!isOn("workspaceShareAndHandOver")) return false;
  for (const [m, x] of Object.entries({ ...heard(id).heirs, ...heirsIn(membersOf(id)) })) {
    if (m === c.me) continue;
    const v = await listen(c, x.key, ownersOf(id, c)), t = v && tookBy(v.of, m, x.key, v.took);
    if (t && !c.refused?.includes(t.key)) { ask(id, t); return true; }
  }
  return false;
}
/** The owner: is it time to say the list again, so the members see that somebody is there? */
export const tellAgain = (id: string) => since(heard(id).told ?? 0, Date.now()) > WEEK;
export const toldNow = (id: string) => keep(id, { told: Date.now() });
/** Keeps what was known when one's own device `dev` handed a share to somebody: should it turn out to be lost, this person can take it back. */
const handedOver = (id: string, dev: NonNullable<Heard["dev"]>, had: { owner: string; code: string; list: Slice }, to: { by: string; key: string; name?: string; at?: number }) =>
  keep(id, { handed: { dev: dev.by, id: dev.id, device: dev.name, since: heard(id).seen ?? 0, at: Date.now(), when: to.at, by: to.by, key: to.key, name: to.name?.trim() || w("Someone"), owner: had.owner, code: had.code, members: had.list.members!, head: had.list.head } });
/** Another owner signs from now on (a hand-over by `was`, on that code and under that list): everyone hears it. */
export function newOwner(id: string, c: Share, had: { owner: string; code: string }, list: Slice) {
  const was = had.owner, { dev, kept } = heard(id), [by, x] = Object.entries(membersOf(id)).find(([, m]) => m.key === c.owner) ?? [""], who = x?.name?.trim() || w("Someone");
  if (c.role !== "owner" && dev?.owner === was && kept !== was && list.members?.[c.me]?.heir) handedOver(id, dev, { ...had, list }, { by, key: c.owner, name: who });
  keep(id, { gave: [was, ...(heard(id).gave ?? [])].slice(0, 8) });
  if (c.role === "owner") return note(id, `mine/${id}/${c.code.slice(0, 9)}`, w("You own {name} now", { name: called(id) }), w("You decide who gets in and who can change it."));
  note(id, `owner/${id}/${c.owner}`, w("{who} owns {name} now", { who, name: called(id) }), w("The owner before handed it over."));
}

// ---- one's own devices
const myId = () => info(library.syncConfig()).me;
const heirKey = (id: string) => `heir/${id}/${myDevice()}`;
/** In the shares one's other devices own. */
function askInAll() {
  const theirs = managedIds(); // the same id is the managing workspace's here: a share of one's own would only end again (device.ts ownShare)
  for (const [id, n] of notesOf("share/")) {
    if (n.by === myDevice()) { if (library.shareOf(id)?.role !== "owner") dropNote(`share/${id}`); continue; }
    if (!theirs.has(id) && listed(n.by) && library.get(id) && !library.shareOf(id) && !isLocked(id)) askIn(id, String(n.body.owner), String(n.body.relay));
  }
}
/** Before the shares' rounds: the device that owns a share says so among one's own devices, each other one asks in as an heir, and a device that was removed is an heir no more. A share whose owning device was removed goes to the first heir. */
export async function ownDevices() {
  const heirs = isOn("workspaceShareAndHandOver");
  if (!deviceKey()) return; // no list, or this device isn't on it: nothing is certain
  for (const [id, c] of Object.entries(library.shares())) {
    if (c.role === "owner") { if (!c.both) { if (heirs) leaveNote(`share/${id}`, { owner: c.owner, relay: c.relay, dev: myId(), device: deviceName() }); await letHeirsIn(id, c).catch((e) => log(id, "sync", (e as Error).message)); } }
    else if (heirs) await inherit(id, c).catch((e) => log(id, "sync", (e as Error).message));
  }
  if (heirs) askInAll();
}
/** This device asks to be an heir of a share another of one's devices owns. One that left the share here stays out. */
function askIn(id: string, owner: string, relay: string) {
  const had = noteAt(heirKey(id));
  if (had?.body.left === owner) return;
  const c: Share = { ...newShare(relay, id), code: "", role: "editor", owner, name: whoAmI() }; // no code yet: the owner's device leaves it for this one, once it has seen the note
  library.setShare(id, c);
  leaveNote(heirKey(id), { owner, me: c.me, key: keyOf(c.key), name: whoAmI() });
}
/** The owner's device names each listed device that asked, and moves the share without one that is on the list no more. */
async function letHeirsIn(id: string, c: Share) {
  const members = membersOf(id), gone = Object.entries(members).filter(([, x]) => x.heir && listed(x.heir) === false).map(([m]) => m);
  if (gone.length) return void (await library.removeMember(id, gone));
  if (!library.shareSent(id) || !isOn("workspaceShareAndHandOver")) return;
  const add = notesOf(`heir/${id}/`).flatMap(([dev, n]) => {
    const b = n.body as { owner?: string; me?: string; key?: string; name?: string };
    return n.by === dev && dev !== myDevice() && listed(dev) && b.owner === c.owner && b.me && b.key && b.me !== c.me && members[b.me]?.heir !== dev && (!members[b.me] || members[b.me].key === b.key) ? [[b.me, { ...members[b.me], role: "editor" as const, key: b.key, ...(b.name && { name: b.name }), heir: dev }] as const] : [];
  });
  if (add.length) await relist(id, (m) => ({ ...m, ...Object.fromEntries(add) }));
}
const devOf = (n: Note, owner: string) => ({ owner, by: n.by, id: String(n.body.dev ?? ""), name: String(n.body.device ?? "") });
/** On an heir: when the device that owns the share was removed from the list, the first of the heirs still on it takes over. */
async function inherit(id: string, c: Share) {
  if (!c.code || c.both) return;
  const h = heard(id).handed, n = noteAt(`share/${id}`);
  if (h && listed(h.dev) === false && acts(h.members, c.me)) return whoOwns(id);
  if (n?.body.owner !== c.owner) return;
  const dev = devOf(n, c.owner), on = listed(n.by), mine = membersOf(id)[c.me]; // null: nothing is certain
  keep(id, { dev });
  if (on && !mine?.heir) leaveNote(heirKey(id), { owner: c.owner, me: c.me, key: keyOf(c.key), name: whoAmI() }); // in it already, by a link: named as an heir too
  if (on === false && acts(membersOf(id), c.me) && heard(id).kept !== c.owner) await instead(id, c, dev);
}
/** The device that owned the share is off the list: this one takes over, or asks when it had been handed on. */
async function instead(id: string, c: Share, dev: NonNullable<Heard["dev"]>) {
  const list = library.sharedBase(id), to = await handedOn(c, list); // before it was removed, or by whoever has it now: that can't be told apart, so nobody is followed or put out unasked
  if (!to) return takeNow(id, outOf(list.members!));
  handedOver(id, dev, { owner: c.owner, code: c.code, list }, to);
  return whoOwns(id);
}
/** Whether this device is the one that acts for all of one's own: the first of the heirs still on the list. */
const acts = (members: Members, me: string) => { const mine = members[me]?.heir; return !!mine && mine === Object.values(members).flatMap((x) => (x.heir && listed(x.heir) ? [x.heir] : [])).sort()[0]; };
const outOf = (members: Members) => Object.keys(members).filter((m) => members[m].heir && listed(members[m].heir!) === false);
/** What this person needs to know to say whether it was them. */
const handedText = (h: { name: string; device: string; at: number; when?: number }) => {
  const device = h.device || w("One of your devices");
  return [w("{who} has it now.", { who: h.name }), h.when ? w("{device} handed it on, by its clock on {when}. You removed that device since.", { device, when: moment(h.when) }) : w("{device} handed it on, and you removed that device since. This device learned of it on {when}.", { device, when: moment(h.at) }), w("If that wasn't you, take it back: the others are then asked whom they follow. Your changes wait here until you answer.")].join(" ");
};
/** A removed device of one's own handed the share over: this person says whether that was them, and until then nothing leaves. */
async function whoOwns(id: string) {
  const c0 = memberOf(id), had = heard(id).handed!, h = c0.owner === had.owner ? had : { ...had, key: c0.owner, name: ownerName(id) }; // who has it now, also when it went on from there
  const when = h.when ?? (await handedOn({ ...c0, code: h.code, owner: h.owner, no: undefined }, { members: h.members, head: h.head }).catch(() => undefined))?.at, c = memberOf(id);
  keep(id, { handed: { ...h, when: when && when >= h.since && when <= Date.now() ? when : undefined } });
  library.setShare(id, { ...c, both: { by: h.by, key: h.key, name: h.name, code: "", at: h.at, n: h.head?.n ?? 0, heir: true, heirs: {}, handed: true } });
  note(id, `handed/${id}/${h.key}`, w("Did you hand {name} to {who}?", { name: called(id), who: h.name }), handedText(heard(id).handed!));
}
/** The hand-over by a removed device stands, or this device takes the share over. */
async function answerHanded(id: string, yes: boolean) {
  const c = memberOf(id), h = heard(id).handed;
  if (!h) throw new UserError("There is nothing to choose any more");
  if (!yes) { need("workspaceShareAndHandOver"); return takeNow(id, outOf(h.members)); } // that it stands can always be said
  library.setShare(id, { ...c, both: undefined });
  keep(id, { handed: undefined, kept: h.owner });
  await library.syncShared(id).catch((e) => log(id, "sync", (e as Error).message)); // else with the next round
}
/** For the look back: what `dev` (its key, or its id) handed over, as far as this device can take it back. */
export const handedBy = (dev: string) => Object.keys(library.shares()).flatMap((id) => { const h = heard(id).handed; return h && [h.dev, h.id].includes(dev) ? [{ app: id, who: h.name, at: h.at }] : []; });
export const takeBack = (id: string) => answerHanded(id, false);
/** Leaving on purpose: this device doesn't ask in again by itself. */
export const leftHere = (id: string, c: Share) => { if (noteAt(heirKey(id))?.body.owner === c.owner) leaveNote(heirKey(id), { left: c.owner }); };

// ---- what the screens ask
/** Why nothing arrives. */
const stuckOf = (h: Heard) => ((h.quiet?.empty ?? 0) >= 3 ? "gone" : (h.quiet?.days ?? 0) >= 30 ? "silent" : undefined);
/** Who asks to take over, this device or another, and until when the owner may refuse. */
function claimOf(h: Heard, me = ""): Standing["claim"] {
  if (h.mine) return { by: me, until: h.mine.at + REFUSE_FOR };
  const [by, at] = Object.entries(h.claims ?? {})[0] ?? [];
  return by && at !== undefined ? { by, until: at + REFUSE_FOR, ...(h.offer?.by === by && { ready: true as const }) } : undefined;
}
export function standingOf(id: string): Omit<Standing, "invite"> {
  const h = heard(id), c = library.shareOf(id), stuck = stuckOf(h), claim = claimOf(h, c?.me);
  return {
    ...(claim && { claim }),
    ...(c?.both && { both: { name: c.both.name?.trim() || w("Someone"), at: c.both.at, ...(c.both.handed && h.handed && { handed: handedText(h.handed) }) } }), ...(stuck && c?.role !== "owner" && { stuck }), ...(h.taken && { taken: h.taken }), ...(h.said && { said: h.said }),
  };
}
Object.assign(door, {
  async offer(id, who) {
    if (who) need("workspaceShareAndHandOver");
    ownerOf(id);
    if (who && !membersOf(id)[who]) throw new UserError("Pick another person who is on this share");
    await relist(id, (m) => mapped(m, (x, k) => (k === who ? { ...x, offer: { until: Date.now() + OFFER_LIFE } } : without("offer")(x))));
  },
  async answer(id, yes) {
    if (yes) need("workspaceShareAndHandOver");
    const c = memberOf(id), o = membersOf(id)[c.me]?.offer;
    if (!o || o.until < Date.now()) throw new UserError("That offer has ended");
    await speak(c, c.owner, { no: nextNo(id), offer: { until: o.until, yes } });
    keep(id, { said: { until: o.until, yes } });
  },
  async standIn(id, who) {
    if (who) need("workspaceShareAndHandOver");
    if (who && isManaged(id, who)) throw new UserError(cantTake(id, who));
    await relist(id, (m) => mapped(m, (x, k) => (k === who ? { ...x, standIn: true } : without("standIn")(x))));
  },
  async takeOver(id) {
    need("workspaceShareAndHandOver");
    staysIn(id, called(id));
    const c = memberOf(id), x = membersOf(id)[c.me];
    if (x?.heir) {
      const to = await handedOn(c, library.sharedBase(id));
      if (!to) return takeNow(id);
      await library.syncShared(id); // it went on while this device was away: that is heard first
      throw new UserError("{who} owns {name} now", { who: to.name?.trim() || w("Someone"), name: called(id) });
    }
    if (!x?.standIn) throw new UserError("The owner of this share didn't name this device to take it over");
    if (!heard(id).mine) keep(id, { mine: { at: Date.now(), told: "" } });
    await goOnClaiming(id, c, membersOf(id));
  },
  async refuse(id) {
    const asked = Object.keys(heard(id).claims ?? {});
    await relist(id, (m) => mapped(m, (x, k) => (asked.includes(k) ? without("standIn")(x) : x)));
    keep(id, { claims: undefined });
  },
  setAside(app) { setAside(app); },
  async follow(id, yes) {
    const c = memberOf(id), t = c.both ?? heard(id).offer;
    if (!t) throw new UserError("There is nothing to choose any more");
    if (c.both?.handed) return answerHanded(id, yes);
    const back = c.was?.by === t.by; // with them already: the owner before has spoken since
    if (yes && back) return library.setShare(id, { ...c, both: undefined, was: undefined });
    if (yes) return goAlong(id, t, !!c.both);
    if (back) return goBack(id);
    library.setShare(id, { ...c, both: undefined, refused: [...(c.refused ?? []), t.key] });
    keep(id, { offer: undefined, claims: undefined });
  },
} satisfies Partial<typeof door>);
