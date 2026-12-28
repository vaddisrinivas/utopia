// What the People section and the Workspaces screen say about a share, and the one question before something the others notice (ADR 0167). The shell binds it
// to the screens (src/shell/sys/people.ts, workspaces.ts).
import { library } from "./device";
import { forGroup, isManaged, noHeir } from "./managedRounds"; // who asks through a managed group is let in under Settings, Devices
import { door, type Person } from "./shareDoor";
import { current, PERSONAL } from "./workspace";
import * as shared from "./workspaceShare";
import { indexId, isIndex, nameIn, sharedHome } from "./workspaceShare";
import { can, type Role } from "@utopia/runtime/session/session";
import { shareLink } from "@utopia/runtime/session/shared";
import { fingerprint, keyOf } from "@utopia/spec/sign";
import { BRAND } from "@utopia/util/brand";
import { tell } from "@utopia/util/changes";
import { moment, nm, w } from "@utopia/util/say";
import { isOn, need } from "@utopia/util/switches";

const one = <T = object>(on: unknown, x: T = {} as T) => (on ? [x] : []);

const textIf = (text: string) => one(text, { text });

/** The share this screen is about: the route's app, or on the Workspaces screen (no route id) the open workspace. */
export const target = (p?: Record<string, string>) => p?.id ?? (current() === PERSONAL ? "" : indexId(current()));
export const rekeying = new Set<string>(); // apps whose code is being replaced after a removal: the old link is dead, the new one is not there yet
export const wait = (relay: string, app: string) => (relay && !library.shareSent(app) ? w("This device hasn't reached the relay for this share yet, so there is no working link. Try Sync now when you're online") : rekeying.has(app) ? w("Making a new code for the others: copy the link in a moment") : relay ? "" : w("This share has no relay yet, so it has no link: stop sharing and start again"));
const may = (r: Role) => (can(r, "manage") ? w("owner: changes it and decides who's in") : can(r, "write") ? w("editor: can change it") : w("reader: can only see it"));
/** A shared app's or workspace's name. */
export const called = (id: string) => nm(library.get(id));
export const person = (id: string, m: string) => (isIndex(id) ? nameIn(id.slice(3), m) : library.sharedBase(id).members?.[m]?.name?.trim() || w("Someone"));

/** One question before something the others notice: its lines and its yes. Shown by both screens, gone when the screen closes. */
let pending: { lines: string[]; ok: string; run: () => unknown } | undefined;
export const confirmFirst = (lines: string[], ok: string, run: () => unknown) => { pending = { lines, ok, run }; tell(); };
export const dropQuestion = () => { pending = undefined; };
/** The yes: the question goes, then what it asked about happens. */
export const answered = async () => { const go = pending; dropQuestion(); tell(); await go?.run(); };
/** Leaving while one's other devices may stay in it: what is changed here still goes to them, and through them to the others, so it says so first. */
export const stayLines = (at: string) => (library.shareOf(at)?.role !== "owner" && library.syncConfig() ? [w("Your other devices that are in {name} stay in it. What you change here still reaches the others through them, until you leave there too.", { name: called(at) })] : []);
export const leaveFirst = (at: string, go: () => unknown) => { const lines = stayLines(at); return lines.length ? confirmFirst(lines, w("Leave"), go) : go(); };
/** The link to give someone: the ask-first one of a workspace, or one app's. */
export const linkOf = (id: string) => { const c = library.shareOf(id)!; return wait(c.relay, id) ? "" : door.standing(id).invite?.link ?? (isIndex(id) ? "" : shareLink(c, BRAND.domain)); };

type View = { at: string; c: NonNullable<ReturnType<typeof library.shareOf>>; owner: boolean; members: Record<string, Person>; st: ReturnType<typeof door.standing>; name: string };
const roleLine = ({ at, c, owner, members }: View) => !library.shareSent(at) ? "" : owner ? (isIndex(at) ? w("You own this share. You decide who gets in and who can change it.") : w("You own this share. Anyone with the link sees its data; only editors you add can change it.")) : owner || members[c.me] ? w("Your role: {p1}.", { p1: may(c.role) }) : w("Waiting for the owner to add this device ({p1}). Until then you can only see it.", { p1: fingerprint(keyOf(c.key)) });
const stuckLine = (s: string | undefined, name: string) => s === "gone" ? w("The place where {name} was shared is gone.", { name }) : w("Nothing has come from the owner of {name} for a long time.", { name });
const offerTo = (at: string, m: string, members: Record<string, Person>) => one(m, { text: w("Waiting for {name} to accept. Until then you stay the owner. The offer ends {when}.", { name: person(at, m), when: moment(members[m]?.offer?.until ?? 0) }) });
const mayTake = (x?: Person) => x?.standIn || x?.heir;
/** This device said yes to an offer that still stands. */
const saidYes = (x: Person | undefined, st: View["st"]) => !!st.said?.yes && st.said.until > Date.now() && st.said.until === x?.offer?.until;
/** The offer this device hasn't answered yet. */
const offeredTo = (x: Person | undefined, st: View["st"]) => !!x?.offer && x.offer.until > Date.now() && st.said?.until !== x.offer.until;
/** The share handed over: offered by its owner, offered to this device, asked for by a stand-in, taken. */
const handing = ({ at, c, owner, members, st, name }: View) => {
  const mine = members[c.me], first = (f: (x: Person) => unknown) => Object.entries(members).find(([, x]) => f(x))?.[0] ?? "";
  return {
    offering: owner ? offerTo(at, first((x) => x.offer), members) : [],
    offered: one(offeredTo(mine, st), { text: w("{who} wants to make you the owner of {name}. You will decide who gets in.", { who: person(at, first((x) => x.role === "owner")), name }) }),
    take: one(isOn("workspaceShareAndHandOver") && mayTake(mine) && !st.claim && !st.both && !owner, { label: mine?.heir ? w("Take over") : w("Ask to take over") }), taken: one(st.taken, { text: w("{who} took over {name} on {when}, because your devices didn't answer. Your copy is complete and stays here.", { who: st.taken?.name, name, when: moment(st.taken?.at ?? 0) }) }),
  };
};
const claimed = ({ at, c, owner, st, name }: View) => {
  if (st.both) return [{ text: st.both.handed ? `${w("Did you hand {name} to {who}?", { name, who: st.both.name })} ${st.both.handed}` : w("{by} took over {name} on {when}, and its owner before has spoken too. Only one of them can go on. Your changes wait here until you choose.", { by: st.both.name, name, when: moment(st.both.at) }), refuse: [], choose: [st.both.handed ? { label: w("Yes, that was me"), no: w("No, take it back") } : { label: w("Follow {name}", { name: st.both.name }), no: w("Stay") }] }];
  if (!st.claim) return [];
  const by = person(at, st.claim.by), mine = st.claim.by === c.me;
  return [{ text: w("{by} asks to take over {name}: its owner's devices may be lost. The owner can refuse until {when}.", { by, name, when: moment(st.claim.until) }), refuse: one(owner), choose: one(!owner && !mine && st.claim.ready, { label: w("Follow {name}", { name: by }), no: w("Stay") }) }];
};
/** `stands`: who may be named as the stand-in, so never a device this owner manages; one that is named already can be taken back. */
const memberRow = ({ at, c, owner }: View, m: string, { role, key, name, standIn }: Person) => ({
  m, title: m === c.me ? w("This device") : `${name ? `${name} · ` : ""}${w("Device {code}", { code: fingerprint(key) })}`, sub: standIn ? `${may(role)} · ${w("stand-in")}` : may(role),
  manage: owner && m !== c.me ? [{ m, title: w("Remove {name}?", { name: name || w("Device {code}", { code: fingerprint(key) }) }), to: role === "editor" ? "viewer" : "editor", label: role === "editor" ? w("Make reader") : w("Make editor"), hand: one(isOn("workspaceShareAndHandOver"), { m }), stands: one(isOn("workspaceShareAndHandOver") && (standIn || !isManaged(at, m)), { stand: standIn ? w("No longer stand-in") : w("Make stand-in"), standTo: standIn ? "" : m }) }] : [],
});
/** The owner of a workspace invites, while that is switched on; into a single app people come by its link. */
const mayInvite = ({ at, owner }: View) => owner && isIndex(at) && isOn("workspaceShareAndHandOver");
const asksOf = (v: View) => Object.entries(v.owner && (!isIndex(v.at) || mayInvite(v)) ? library.shareAsks(v.at) : {});
const shareCard = (v: View) => {
  const { at, c, owner, members, st, name } = v, said = saidYes(members[c.me], st) ? w("You become the owner when their device has seen your answer") : "", no = wait(c.relay, at) || said, link = linkOf(at);
  return {
    owner, link, stays: staysBehind(), copy: one(link), wait: one(no, { text: no }), stop: owner ? w("Stop sharing") : w("Leave"), role: roleLine(v), ...handing(v), claim: claimed(v),
    invite: one(mayInvite(v) && !no && !st.invite), inviting: one(st.invite, { text: w("This lets someone ask to join. You decide who gets in. It ends {when}.", { when: moment(st.invite?.until ?? 0) }), copy: one(link) }),
    stuck: one(!owner && st.stuck).map(() => { const anew = one(!isIndex(at) || isOn("workspaceShareAndHandOver")); return { anew, text: `${stuckLine(st.stuck, name)} ${anew.length ? w("What you have stays here, your changes too. You can go on alone, or share your copy anew as its owner. The others then need a new invitation.") : w("What you have stays here, your changes too. You can go on alone.")}` }; }),
    asks: asksOf(v).filter(([, a]) => !forGroup(at, a.inv)).map(([m, a]) => ({ m, title: `${a.name ? `${a.name} · ` : ""}${w("Device {code} asks to join", { code: fingerprint(a.key) })}` })),
    noHeir: textIf(owner && isIndex(at) ? noHeir(at.slice(3)) : ""),
    members: Object.entries(members).sort(([, a], [, b]) => +(b.role === "owner") - +(a.role === "owner")).map(([m, x]) => memberRow(v, m, x)),
  };
};
export function peopleState(p?: Record<string, string>) {
  const at = target(p), c = library.shareOf(at), home = isIndex(at) ? undefined : sharedHome(at), confirm = one(pending, { lines: pending?.lines.map((text) => ({ text })) ?? [], ok: pending?.ok ?? "" });
  if (home) return { alone: [], shared: [], within: [{ text: w("Shared with everyone in {name}. Settings, Workspaces shows who that is.", { name: home.name }) }], confirm };
  if (!c) return { alone: [{ stays: staysBehind() }], shared: [], within: [], confirm };
  return { alone: [], within: [], confirm, shared: [shareCard({ at, c, owner: c.role === "owner", members: (library.sharedBase(at).members ?? {}) as Record<string, Person>, st: door.standing(at), name: called(at) })] };
}

/** Beside an app of a shared workspace: that the others don't have it yet, or that it runs its schedule elsewhere. */
export const note = (ws: string, app: string, inn: boolean) => (!inn || !shared.shareOf(ws) ? "" : !shared.indexOf(ws).apps.some((x) => x.id === app) ? w("Only on your devices: not shared yet") : library.mayUse(app)?.utopia.schedule?.length && !shared.runsHere(app) ? w("Its schedule runs on another device") : "");
const why = { locked: "locked", mine: "shared on its own: add it afterwards", theirs: "shared with you by someone else", never: "always stays with you" } as const;
/** Said before every yes that shares, whatever the relay: media are sealed for your own devices (ADR 0167). */
export const staysBehind = () => w("Photos and files stay behind: the people you share with don't get them.");
/** What sharing sends and what it doesn't, in words, before anything leaves. */
export const plan = (ws: string) => {
  const all = shared.going(ws), yes = all.filter((x) => x.state === "goes").map((x) => x.name), no = all.filter((x) => x.state !== "goes").map((x) => `${x.name} (${w(why[x.state as keyof typeof why])})`);
  return [
    yes.length ? w("The people you invite get these apps with their data: {apps}.", { apps: yes.join(", ") }) : w("There is no app here to share yet. The people you invite get what you add later."),
    w("They also get apps you add here later. Your keys, sign-ins and settings stay with you."), ...(no.length ? [w("They don't get: {apps}.", { apps: no.join(", ") })] : []),
    staysBehind(),
  ];
};
/** Asks before an app goes to everyone in a shared workspace; one that has a share of its own says who sees it now and who will. */
export const addFirst = (ws: string, app: string) => {
  need("workspaceShareAndHandOver");
  const name = nm(library.get(app)), { now, then } = shared.moving(ws, app), names = (x: string[]) => x.join(", ") || w("nobody yet"), own = shared.stateOf(app) === "mine", lost = now.filter((x) => !then.includes(x));
  confirmFirst(own ? [w("Now {name} is shared with: {now}. In this workspace these people get it: {then}.", { name, now: names(now), then: names(then) }), ...(lost.length ? [w("No longer in it, with a copy of their own: {names}.", { names: lost.join(", ") })] : []), staysBehind()]
    : [w("These people get {name} with its data: {names}.", { name, names: names(then) }), staysBehind()], w("Add"), async () => { await (own ? shared.moveIn(ws, app) : shared.add(ws, app)); tell(); });
};

/** Asks before a member shares their own copy anew. */
export const anewFirst = (id: string) => {
  shared.mayGrow(id);
  confirmFirst([w("You leave this share of {name} and become the owner of a new one with what is on this device. Nobody is in it until you invite them.", { name: called(id) }), ...(isIndex(id) ? plan(id.slice(3)) : [staysBehind()])], w("Share my copy anew"), async () => { await shared.anew(id); tell(); });
};

/** Rows of the Workspaces screen: joins that wait for their owner, apps that wait for a choice, apps someone took out (the owner may put them back). */
export function shareRows(id: string) {
  const c = shared.shareOf(id);
  return {
    joining: Object.entries(library.shares()).filter(([k]) => isIndex(k) && !shared.known(k)).map(([k, x]) => ({ id: k, text: w("You asked to join a workspace. Its owner sees your request with the code {code}.", { code: fingerprint(keyOf(x.key)) }) })),
    waiting: c ? shared.waiting(id).map((x) => ({ id: x.id, text: w("You already have {name}. It stays yours, as a copy, if you take the shared one.", { name: x.name }), join: one(x.join, { id: x.id }) })) : [],
    out: c?.role === "owner" ? shared.indexOf(id).out.filter((x) => library.get(x.id)).map((x) => ({ id: x.id, text: w("{who} took {app} out", { who: nameIn(id, x.by), app: x.name }) })) : [],
  };
}
