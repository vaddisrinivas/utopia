// What a device does around a share's round (ADR 0167): the apps of a shared workspace, one round each in a space of its own; what may no longer be sent, which
// goes with one sentence; and the end of a share. shared.ts talks to the relay, shareRules.ts decides who may what, device.ts puts it into the library.
import { load } from "@utopia/util/loadPort";
import type { JsonObject } from "@utopia/a2ui";
import { log } from "@utopia/net/log";
import { dropRules, holds, noteApps, notIn, setHeld } from "@utopia/net/manage";
import { managedIn, unasked } from "@utopia/net/rules";
import { askInvite, people, slice, space, syncApp, unsent, type Share, type Slice } from "@utopia/runtime/session/shared";
import { resting } from "@utopia/sync/applock";
import { UserError, w } from "@utopia/util/say";
import { ls } from "@utopia/util/store";
import { BRAND } from "@utopia/util/brand";
import { asLink } from "@utopia/runtime/session/findcode";
import { answered, carried, changed, landShare, library, read, taking, write } from "./device";
import { door, INVITE_LIFE, type Standing } from "./shareDoor";
import { quietRound, underWay } from "./quietRound";
import { ownDevices, standingOf } from "./shareOwners";
import { watchPeople } from "./deviceDeeds";
import { erases, managed } from "./workspace";
import { drop, goingApps, homes, indexId, isIndex, MANY, MANY_ROWS, mayGrow, rowsGone, settle, shareOf } from "./workspaceShare";

const here = (id: string) => slice(library.snapshot(), id);
const called = (id: string) => library.get(id)?.name ?? id;

// ---- what may no longer be sent
/** `read`: this person may only read now. `out`: they are no longer in it. `gone`: the app was taken out for everyone. */
type Why = "read" | "out" | "gone";
/** How many changes made here never reached the share. `now`: what it holds, when this round read it. After a change of the app's own data format nothing can be counted, and nothing is said. */
export function lossOf(id: string, now?: Slice): number {
  if (resting(id)) return 0; // it rests while it is locked: everything stays
  const base = library.sharedBase(id), mine = here(id), form = (x: Slice) => (x.data?.[id] as JsonObject | undefined)?.$version;
  return form(base) === form(mine) ? unsent(base, mine, id, now) : 0;
}
const TITLE: Record<Why, (app: string, from: string) => string> = {
  read: (name) => w("You can only read {name} now", { name }),
  out: (app, from) => w("You are no longer in {name}", { name: from || app }),
  gone: (app, name) => w("{app} was taken out of {name}", { app, name }),
};
/** The note that an app's share is over; the app itself says it too (appframe). */
export const ENDED = "shareEnded/";
/** Says how many changes made here the others don't have, `n`; again only when there are more. They stay in the app, and none of them is sent. */
export function tellUnsent(id: string, n: number, why: Why, from = "") {
  const key = `utopia:shareTold:${id}`, told = read<number>(key, 0);
  if (n > told) library.note({ app: id, ...(why !== "read" && { key: ENDED + id }), title: TITLE[why](called(id), from), body: w("Changes the others don't have: {n}. They stay here.", { n }) });
  if (n !== told) write(key, n);
}
/** This person's right in these apps has ended for certain, in the workspace `ws` or in a share of the app's own. One they may still change another way is left alone. */
export function rightEnded(apps: string[], why: "out" | "gone", from: string, ws?: string): boolean {
  let any = false;
  for (const a of apps) {
    if (takeHome(a, true, ws)) continue;
    const n = lossOf(a);
    tellUnsent(a, n, why, from);
    any ||= n > 0;
    library.setShare(a, null); // what the share last held is of no more use: a later share of this app starts afresh
  }
  return any;
}

// ---- landing
/** Nothing is certain yet: the list is kept for the next round, the app and what the share last held stay as they are. */
export function keepList(id: string, part: Slice) {
  const { doubt: _, ...base } = library.sharedBase(id);
  write(`utopia:shareBase:${id}`, { ...base, members: part.members, head: part.head, ...(part.doubt && { doubt: true }) });
}
/** The owner hears of it when somebody else deleted many rows at once, and the state from before is in History. */
export function manyGone(id: string, sent: Slice, part: Slice) {
  const n = part.data?.[id] ? rowsGone(sent.data?.[id] as JsonObject | undefined, part.data[id] as JsonObject) : 0;
  if (n < MANY_ROWS) return;
  library.keep(id, MANY);
  library.note({ app: id, title: w("{n} rows were deleted in {name}", { n, name: called(id) }), body: w("Somebody you share it with did that. How it was before is in the app's History.") });
}

// ---- a workspace
/** The shared workspace an app syncs with, never another one than the workspace that manages it here (device.ts `ownShare` sees to its own share): of several, the one where this person may change it. `writing`: only such a one. */
export const takeHome = (app: string, writing = false, but?: string) => { const all = homes(app).filter((ws) => ws !== but && !notIn(app, ws)), best = all.find((ws) => shareOf(ws)!.role !== "viewer"); return best ?? (writing ? undefined : all[0]); };
const ended: Record<string, number> = {};
/** How far this device has read a space, kept under `seen`. `at()`: what this round read. `out`: what it sent, until `done` says that the answer came and was written down. */
export function reading(id: string, seen: string, had: () => boolean) {
  let at = 0, sent: string | undefined;
  const key = `utopia:shareOut:${id}`;
  return {
    out: { get: () => { sent = ls().getItem(key) ?? ""; return read<unknown>(key, null) ?? undefined; }, set: (x: unknown) => { sent = JSON.stringify(x); try { ls().setItem(key, sent); } catch { log(id, "sync", "no room to note what is sent"); } } }, // the round goes on: only a lost answer would need the note
    done: () => { if (sent === undefined || ls().getItem(key) === sent) ls().removeItem(key); }, // another round may have sent more since; one that never asked for the note is a reader's, and what lands there is all there is
    at: () => at, had, get: () => read<number>(seen, 0), set: (n: number) => { at = Math.max(at, n); write(seen, Math.max(n, read<number>(seen, 0))); },
  };
}
/** Nothing of a shared app leaves or comes yet: two say it is theirs and this person has not chosen, or this phone came back from a backup and has not heard its workspace (managedRounds.ts). The next round goes on. */
export const waits = (id: string, c: Share, leave: boolean) => (!leave && !!c.both) || unasked(id);
/** Moved, left or taken out while the relay was asked: the answer is for what was. */
const passed = (id: string, ws: string, code: string, sent: Slice) => shareOf(ws)?.code !== code || !homes(id).includes(ws) || (!!sent.apps?.[id] && !library.get(id));
/** One round of an app of a shared workspace, under the list the workspace's own round brought. */
export async function appRound(id: string, ws: string): Promise<boolean> {
  if (unasked(id)) return true;
  const index = indexId(ws), c = shareOf(ws)!, list = library.sharedBase(index), base = library.sharedBase(id);
  if (!c.code || (!library.get(id) && base.apps?.[id])) return false; // taken off this device: sending its absence would delete it for everyone
  const rests = resting(id, called(id));
  if (rests) throw rests;
  const sent = taking(id), seen = `utopia:syncRev:${space(c.code).id}/${id}@${c.relay}`;
  const so = reading(id, seen, () => c.role === "owner" && !!base.apps?.[id]), part = await underWay(id, syncApp({ ...c }, list, id, base, { ...sent, conflicts: answered(id) }, so)), at = so.at();
  if (passed(id, ws, c.code, sent)) return false;
  if (at && at < (ended[seen] ?? 0)) return true; // a round that read a later copy ended first
  if (at) ended[seen] = at;
  if (c.role === "owner") manyGone(id, sent, part);
  landShare(id, part, sent);
  if (!part.waits) { so.done(); carried(id, part, sent); }
  return true;
}
const byItself = (id: string) => quietRound(id, () => library.syncShared(id), library.shareOf(id) ? undefined : takeHome(id));
/** A shared app's round, or a whole workspace's: its list, then every app in it. One that fails doesn't stop the rest. */
export async function shareRound(id: string, asked = false) {
  const quiet = (x: string) => (asked ? library.syncShared(x) : byItself(x)).catch((e) => log(x, "sync", (e as Error).message));
  await quiet(id);
  for (const app of isIndex(id) ? settle(id) : []) await quiet(app);
}
/** Every share of this device, with the regular sync; `asked`: a person pressed for it, so each runs in full, at once. */
export async function everyShare(asked = false) {
  await ownDevices().catch((e) => log("", "sync", (e as Error).message));
  for (const id of Object.keys(library.shares())) await shareRound(id, asked);
  watchPeople();
  // the try is under way when the round ends (pagesLeft waits for it); the round doesn't wait for it
  await import("@utopia/sync/publish").then((p) => void p.takePagesDown()).catch((e) => log("", "sync", (e as Error).message)); // pages of an erased workspace: nothing is managed here any more then
  if (!managedIn().length) return;
  noteApps();
  await (await load("erase")).goOnErasing();
}
/** The app on screen: its share's round, or its workspace's list and then its own. Null when it isn't shared. */
export const pollShare = (id: string): Promise<unknown> | null => {
  const home = library.shareOf(id) ? undefined : takeHome(id);
  return home ? byItself(indexId(home)).then(() => (settle(indexId(home)).includes(id) ? byItself(id) : false)) : library.shareOf(id) ? byItself(id) : null;
};

/** Who an app is shared with, on its own or with its workspace. */
export const peopleOf = (id: string) => { const home = library.shareOf(id) ? undefined : takeHome(id), at = home ? indexId(home) : id; return people(library.sharedBase(at), library.shareOf(at)); };

/** Out of the workspace, so nobody manages this device for it; its apps stay. */
export const unmanage = (ws: string) => { if (managed(ws)) { dropRules(ws); if (holds(ws)) setHeld(null, ws); } };
/** An invitation that ended without a yes: after a hand-over or a take-over nobody looks where it leads any more, so whoever asked is told, instead of waiting for good. */
export function lapsed(id: string, c: Share): boolean {
  if (!c.ask || !c.askUntil || Date.now() < c.askUntil) return false;
  library.setShare(id, null);
  library.note({ app: "utopia", title: w("That invite has expired: ask for a new one"), body: w("Nobody let you in while it was open. What you asked to join may have a new owner by now.") });
  return true;
}
/** The share is over on this device: its owner ended it, or (`removed`) took this person out. The apps stay as their own; on a device managed for the workspace they go (ADR 0172). */
export async function endShare(id: string, removed: boolean) {
  const base = library.sharedBase(id), name = called(id), index = isIndex(id), ws = id.slice(3);
  if (!base.members && !base.apps) return library.setShare(id, null); // never got in: whoever is joining says so
  const erased = index && erases(ws); // the erase says so itself
  if (erased) {
    const left = await (await load("erase")).eraseWorkspace(ws);
    if (left.length) throw new UserError("Some of it couldn't be deleted: try again");
  }
  const said = removed ? rightEnded(index ? goingApps(id) : [id], "out", name, index ? ws : undefined) : false;
  library.setShare(id, null);
  if (index) { if (!erased) unmanage(ws); drop(ws); }
  if ((!said || index) && !erased) library.note({ app: index ? "utopia" : id, key: ENDED + id, title: w("{name} isn't shared any more", { name }), body: w("Its owner closed the share or removed you. Your copy stays on this device.") });
  changed({ why: "sync" }); // an app that is open goes on showing the others until it is told
}

// ---- what the screens ask of a share (shareDoor.ts)
const invitation = (id: string, now = Date.now()) => library.shareOf(id)?.invites?.filter((x) => x.until > now).at(-1);
const shown = (x: { text: string; until: number }) => ({ link: asLink(x.text, BRAND.domain), until: x.until });
const mine = (id: string) => { const c = library.shareOf(id); if (c?.role !== "owner") throw new UserError("Only the owner of {name} can do that", { name: called(id) }); return c; };
Object.assign(door, {
  standing(id): Standing { const i = invitation(id); return { ...standingOf(id), ...(i && { invite: shown(i) }) }; },
  async invite(id) {
    mayGrow(id);
    const c = mine(id), { invited } = askInvite(c, Date.now(), INVITE_LIFE);
    library.setShare(id, { ...c, invites: [...(c.invites ?? []).filter((x) => x.until > Date.now()), invited] });
    return shown(invited);
  },
  async uninvite(id) { library.setShare(id, { ...mine(id), invites: undefined }); }, // nobody looks there any more
} satisfies Partial<typeof door>);
