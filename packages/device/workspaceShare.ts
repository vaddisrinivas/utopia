// A workspace shared with other people (ADR 0167): one ordinary share of a small index app, `ws-<id>`, that holds its name and its list of apps. The people, their
// roles and the code are that share's; each app in it syncs in a space of its own under the same code (device.ts). This file keeps the list: what goes along, what
// arrives, what waits for the person, what was taken out. The record in perms.ts says which apps this device holds in the workspace, and only those are ever sent.
import type { JsonObject } from "@utopia/a2ui";
import { DEVICE_STATE, onMyScreen } from "@utopia/runtime/session/crdt";
import { screenOf } from "@utopia/runtime/session/forms";
import { can } from "@utopia/runtime/session/session";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { readerMark, type Slice } from "@utopia/runtime/session/shared";
import { workspaces, type Workspace } from "@utopia/runtime/perms";
import { forgetApps, notIn, nowTheirs, staysIn } from "@utopia/net/manage";
import { isWorkspaceList } from "@utopia/spec/gameEntry";
import { isLocked } from "@utopia/sync/applock";
import { UserError, w } from "@utopia/util/say";
import { isOn, need } from "@utopia/util/switches";
import { defaultRelay } from "./bundle";
import { library, read, write } from "./device";
import { ending, heardFirst } from "./managedRounds";
import { door } from "./shareDoor";
import { rightEnded } from "./shareRounds";
import { erases, leave as forgetWs, others, unique } from "./workspace";
import { nameForOthers } from "@utopia/runtime/descriptor";

export const indexId = (ws: string) => `ws-${ws}`;
export const isIndex = isWorkspaceList;
/** Starting, joining or growing the share `id`: refused for a workspace while that is switched off. */
export const mayGrow = (id: string, already = false) => { if (!already && isIndex(id)) need("workspaceShareAndHandOver"); };
/** `by`: who put it in or took it out (a member id); `was`: the owner's key of the share it had on its own before. */
type Row = { id: string; name: string; by: string; at: number; was?: string };
type Index = { name: string; apps: Row[]; out: Row[]; runs: { id: string; m: string }[] };
const SKIP = "utopia:wsSkip", RUNS = "utopia:wsRuns", WAS = "utopia:shareWas";

/** The file of a workspace's index app. No screen lists it (`isGameApp`). */
const indexApp = (ws: string, name: string) => ({
  name, description: "The list of apps of a shared workspace.", utopia: { v: 1, id: indexId(ws), icon: "👥" },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: {}, components: [{ id: "root", component: "Text", text: "The list of apps of a shared workspace." }] } }],
}) as unknown as UtopiaPackage;

const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter((r): r is Row => !!r && typeof r === "object" && typeof (r as Row).id === "string") : []);
/** The index as it is here; what others wrote is read, never trusted to have a shape. */
export const indexOf = (ws: string): Index => {
  const d = library.data(indexId(ws)) ?? {};
  return { name: typeof d.name === "string" ? d.name : "", apps: rows(d.apps), out: rows(d.out), runs: (rows(d.runs) as unknown as Index["runs"]).filter((r) => typeof r.m === "string") };
};
const change = (ws: string, edit: (i: Index) => Partial<Index>) => {
  const r = library.change(indexId(ws), () => edit(indexOf(ws)) as unknown as JsonObject);
  if (!r.ok) throw new UserError(r.text);
  library.syncSoon();
};
const record = (ws: string): Workspace => { const r = workspaces.get(ws); if (!r) throw new UserError("Personal is only yours. To share apps, make a workspace and add them there"); return r; };
const hold = (ws: string, app: string, on: boolean) => { const r = record(ws), rest = (r.apps ?? []).filter((a) => a !== app); workspaces.set({ ...r, apps: on ? [...rest, app] : rest }); };
const keyed = (key: string) => read<Record<string, string>>(key, {});
const mark = (key: string, id: string, v?: string) => { const { [id]: _, ...rest } = keyed(key); write(key, v === undefined ? rest : { ...rest, [id]: v }); };

/** Is the workspace of this index app here? Not yet while its owner has not let this person in. */
export const known = (index: string) => !!workspaces.get(index.slice(3));
export const shareOf = (ws: string) => library.shareOf(indexId(ws));
/** The shared workspace an app is in on this device, if any. */
export const sharedHome = (app: string) => others().find((r) => (r.share || shareOf(r.id)) && r.apps?.includes(app));
/** The shared workspaces that hold an app here. */
export const homes = (app: string) => others().filter((r) => r.apps?.includes(app) && shareOf(r.id)).map((r) => r.id);
/** What syncs under a workspace's list, here or not: a move has to take all of it along. */
export const goingApps = (index: string) => indexOf(index.slice(3)).apps.map((x) => x.id).filter((a) => !never(a) && library.shares()[a] === undefined);
/** An app that is in no share any more: what a share last held of it would read as deletions in the next one. */
const forgetBase = (app: string) => { if (library.shares()[app] === undefined) library.setShare(app, null); };
const me = (ws: string) => shareOf(ws)?.me ?? "";
const mayWrite = (ws: string) => { const c = shareOf(ws); if (!c || !can(c.role, "write")) throw new UserError("You can read {name}, not change it. Ask its owner", { name: record(ws).name ?? "" }); };

/** Apps that never travel: Utopia's own, hidden ones, and Workflows (its rules use this person's apps and accounts). */
const never = (id: string) => /^(sys|wg)-/.test(id) || isIndex(id) || id === "workflows";
/** What would go to the others from this workspace, app by app. `mine`/`theirs`: it already has a share of its own. */
export type Going = { id: string; name: string; state: "goes" | "locked" | "mine" | "theirs" | "never" };
export const stateOf = (app: string): Going["state"] => {
  const own = library.shares()[app];
  return never(app) ? "never" : isLocked(app) ? "locked" : own ? (own.role === "owner" ? "mine" : "theirs") : "goes";
};
export const going = (ws: string): Going[] => (record(ws).apps ?? []).flatMap((id) => { const p = library.get(id); return p ? [{ id, name: p.name, state: notIn(id, ws) ? ("never" as const) : stateOf(id) }] : []; });
/** Where a workspace is shared when nobody says otherwise. */
const usualRelay = () => defaultRelay() || (/^https?:/.test(library.syncConfig()?.relay ?? "") ? library.syncConfig()!.relay : "");

const row = (ws: string, app: string, extra: Partial<Row> = {}): Row => ({ id: app, name: library.get(app)?.name ?? app, by: me(ws), at: Date.now(), ...extra });
const put = (i: Index, r: Row): Partial<Index> => ({ apps: [...i.apps.filter((x) => x.id !== r.id), r], out: i.out.filter((x) => x.id !== r.id) });

/** Starts sharing: the index app is made and shared, with the apps that can go. A second call goes on where one that failed stopped. */
export async function share(ws: string, relay = usualRelay()) {
  need("workspaceShareAndHandOver");
  const r = record(ws), id = indexId(ws), name = r.name ?? "";
  if (!library.get(id)) library.install(indexApp(ws, name), "");
  if (!shareOf(ws)) await library.share(id, relay, nameForOthers()).catch((e) => { if (!shareOf(ws)) throw e; }); // no relay just now: the share is made and goes out with the next sync
  workspaces.set({ ...record(ws), share: { role: "owner", owner: shareOf(ws)!.owner } });
  change(ws, (i) => ({ ...i, name, apps: [...i.apps, ...going(ws).filter((g) => g.state === "goes" && !i.apps.some((x) => x.id === g.id)).map((g) => row(ws, g.id))] }));
}
/** Puts an app of this device in a shared workspace: from now on everyone in it gets it with its data. */
export function add(ws: string, app: string, was?: string) {
  need("workspaceShareAndHandOver");
  mayWrite(ws);
  const s = stateOf(app), name = library.get(app)?.name ?? app;
  if (notIn(app, ws)) staysIn(app, name);
  if (s === "locked") throw new UserError("{name} is locked: unlock it and turn its lock off first", { name });
  if (s === "never") throw new UserError("{name} stays on your own devices: it can't be shared", { name });
  if (s === "theirs") throw new UserError("{name} is shared with you by someone else. Leave that share first", { name });
  if (s === "mine") throw new UserError("Stop sharing {name} on its own first", { name });
  // only a workspace that may hold it shares it (as takeHome reads it): a managed app named in the record of another one of the person's own is not there
  for (const o of others()) if (o.id !== ws && o.apps?.includes(app)) { if (shareOf(o.id) && !notIn(app, o.id)) throw new UserError("{name} is already in a shared workspace: take it out there first", { name }); hold(o.id, app, false); }
  hold(ws, app, true);
  change(ws, (i) => put(i, row(ws, app, was ? { was } : {})));
}
/** Who gets an app that has its own share now, and who will once it is in the workspace: names, as each device gave them. */
export const moving = (ws: string, app: string) => {
  const names = (id: string) => { const c = library.shareOf(id); return Object.entries(library.sharedBase(id).members ?? {}).flatMap(([m, p]) => (m === c?.me ? [] : [p.name?.trim() || w("Someone without a name")])); };
  return { now: names(app), then: names(indexId(ws)) };
};
/** Moves an app that this person shared alone into the workspace: that share ends (everyone in it keeps a copy), then the app goes in. */
export async function moveIn(ws: string, app: string) {
  need("workspaceShareAndHandOver");
  mayWrite(ws);
  if (notIn(app, ws)) staysIn(app, library.get(app)?.name); // before its share ends
  const c = library.shares()[app];
  if (c) { if (stateOf(app) !== "mine") return add(ws, app); await library.syncShared(app); await library.leave(app); } // their last edits come in before it closes
  add(ws, app, c?.owner);
}
/** Takes an app out: everyone keeps the copy they have, as their own. */
export function takeOut(ws: string, app: string) {
  mayWrite(ws);
  change(ws, (i) => ({ apps: i.apps.filter((x) => x.id !== app), out: [...i.out.filter((x) => x.id !== app), row(ws, app)], runs: i.runs.filter((x) => x.id !== app) }));
  hold(ws, app, false);
  forgetBase(app);
}
export const putBack = (ws: string, app: string) => add(ws, app);
export function rename(ws: string, name: string) {
  mayWrite(ws);
  const n = unique(name.trim(), ws);
  if (!n) throw new UserError("Give the workspace a name");
  change(ws, () => ({ name: n }));
  workspaces.set({ ...record(ws), name: n });
}

/** Apps the others put in that wait here for a choice: this device has its own app under that id. `join`: it was shared with this person before it moved in, so theirs can go on in it. */
export const waiting = (ws: string) => {
  const held = record(ws).apps ?? [], skipped = keyed(SKIP);
  return indexOf(ws).apps.filter((r) => !never(r.id) && !held.includes(r.id) && !!library.get(r.id) && skipped[`${ws}/${r.id}`] === undefined).map((r) => ({ id: r.id, name: library.get(r.id)!.name, join: !!r.was && keyed(WAS)[r.id] === r.was }));
};
/** The person's choice: `aside` keeps theirs as a copy under another id, `join` lets it go on in the workspace, `skip` leaves the shared one out here. */
export function take(ws: string, app: string, how: "aside" | "join" | "skip") {
  const w8 = waiting(ws).find((x) => x.id === app);
  if (!w8) return;
  if (how === "skip") return mark(SKIP, `${ws}/${app}`, "1");
  need("workspaceShareAndHandOver");
  if (how === "join") { if (!w8.join) throw new UserError("{name} here was never part of that share: keep it as a copy", { name: w8.name }); } else door.setAside(app);
  mark(WAS, app);
  nowTheirs(ws, app); // its limits, its sync and an erase count for this id again
  hold(ws, app, true);
  library.syncSoon();
}
/** Takes back a skip. */
export const unskip = (ws: string, app: string) => mark(SKIP, `${ws}/${app}`);

/** The owner hears which app somebody else took out. */
function tellTaken(ws: string, me: string, out: Index["out"], name: string) {
  for (const x of out) if (x.by !== me) library.note({ app: indexId(ws), key: `${indexId(ws)}/${x.id}`, title: w("{who} took {app} out of {name}", { who: nameIn(ws, x.by), app: x.name, name }), body: isOn("workspaceShareAndHandOver") ? w("Everyone keeps their copy. You can put it back in Settings, Workspaces.") : w("Taken out. Everyone keeps their copy") });
}
/** What others put in that this device takes by itself: nothing it has under that id, left out, or never shares. */
const arriving = (ws: string, apps: Index["apps"], held: string[]) => { const skipped = keyed(SKIP); return apps.filter((x) => !never(x.id) && !held.includes(x.id) && !library.get(x.id) && skipped[`${ws}/${x.id}`] === undefined).map((x) => x.id); };
/** The record of a workspace that came by an invitation. */
const joined = (ws: string, owner: string, name: string): Workspace => ({ id: ws, owner, groups: {}, people: {}, devices: {}, name: unique(name || w("Shared workspace"), ws), apps: [] });
/** While this person may only read the workspace, what was last seen of each of its apps says so, before any app's own round: one that fails or never comes can't leave it out. */
function noteReader(index: string, apps: string[]) {
  const mark = readerMark(library.sharedBase(index), library.shareOf(index)!);
  for (const a of mark ? apps : []) { const key = `utopia:shareBase:${a}`, base = read<Slice>(key, {}); if (base.apps?.[a]) write(key, { ...base, ...mark }); }
}
/** No list of a workspace here, or it was erased here: then the share is kept for the answer to its owner alone. */
const over = (index: string) => !isIndex(index) || !library.get(index) || ending(index);
/**
 * After a round of the index: the record follows it. New apps are taken unless this device has its own under that id (`waiting`); apps taken out become this person's
 * own; the name follows. Returns the apps to sync now. The first round after joining makes the record.
 */
export function settle(index: string): string[] {
  if (over(index)) return [];
  const ws = index.slice(3), i = indexOf(ws), c = shareOf(ws);
  if (!c) return [];
  const had = workspaces.get(ws), r = had ?? joined(ws, c.owner, i.name.trim());
  const out = new Set(i.out.map((x) => x.id)), there = new Set(i.apps.map((x) => x.id)), held = r.apps ?? [];
  const gone = held.filter((a) => out.has(a) && !there.has(a)); // only what someone took out: an app that was never put in is just not shared yet
  const next: Workspace = { ...r, ...(i.name.trim() && i.name !== r.name && { name: unique(i.name.trim(), ws) }), apps: [...held.filter((a) => !gone.includes(a)), ...arriving(ws, i.apps, held)], share: r.share?.owner === c.owner ? r.share : { role: c.role, owner: c.owner } }; // the record travels to one's other devices, each with a role of its own in the share: it changes only with the owner
  const name = next.name ?? "", alone = (a: string) => library.shares()[a] === undefined;
  const stay = erases(ws) ? [] : gone;
  if (stay.length) rightEnded(stay.filter(alone), "gone", name, ws); // where the workspace manages this device they are erased instead (ADR 0172)
  if (JSON.stringify(next) !== JSON.stringify(had)) workspaces.set(next);
  forgetApps(ws, stay); // theirs now, also once erasing is switched on
  if (c.role === "owner") tellTaken(ws, c.me, i.out.filter((x) => gone.includes(x.id)), name);
  const now = next.apps!.filter((a) => there.has(a) && alone(a));
  noteReader(index, now);
  return now;
}
export const nameIn = (ws: string, m: string) => library.sharedBase(indexId(ws)).members?.[m]?.name?.trim() || w("Someone");

/** Leaves (or, for the owner, ends) the share. The apps stay here as this person's own. */
export async function leave(ws: string) {
  if (shareOf(ws)) await library.leave(indexId(ws));
  drop(ws);
}
/** What was changed here goes to the others, then this device leaves the list. Fails when it can't be sent: nothing is left or erased then. */
export async function handIn(ws: string) {
  const id = indexId(ws);
  await heardFirst(id); // else its apps' rounds would send nothing and the leave would lose that
  await library.syncShared(id);
  for (const app of settle(id)) await library.syncShared(app);
  if (shareOf(ws)) await library.leave(id);
}
/** The share is over here (left, removed or ended): the record and the index go, the apps are Personal's. */
export function drop(ws: string) {
  (workspaces.get(ws)?.apps ?? []).forEach(forgetBase);
  if (workspaces.get(ws)) forgetWs(ws);
  library.setShare(indexId(ws), null);
  if (!library.get(indexId(ws))) return;
  library.remove(indexId(ws)); // kept: the list of a share that is over, no app of the person's; the shared apps stay
  write("utopia:trash", library.trash().filter((t) => t.id !== indexId(ws))); // a list of apps, no app: nothing to bring back
}

/** A member whose owner is out of reach goes on without: this copy, as it is here, becomes a share of its own with this person as the owner. The old one is only left here; nothing is written into it. */
export async function anew(id: string) {
  const c = library.shareOf(id);
  if (!c || c.role === "owner") return;
  mayGrow(id);
  staysIn(id, isIndex(id) ? workspaces.get(id.slice(3))?.name : library.get(id)?.name); // before the old share is left
  library.setShare(id, null);
  if (!isIndex(id)) return void (await library.share(id, c.relay, c.name).catch((e) => { if (!library.shareOf(id)) throw e; }));
  const ws = id.slice(3), { share: _, ...r } = record(ws);
  library.change(id, () => ({ apps: [], out: [], runs: [] }) as unknown as JsonObject); // who put what in was said about the old share's members
  workspaces.set(r);
  await share(ws, c.relay);
}

/** May this device run the app's schedule? In a shared workspace one device does: the owner's, or the one an editor chose on that device itself. */
export function runsHere(app: string): boolean {
  const r = sharedHome(app);
  if (!r) return true;
  const c = shareOf(r.id), chosen = indexOf(r.id).runs.find((x) => x.id === app)?.m;
  return !!c && (chosen ? chosen === c.me && keyed(RUNS)[app] !== undefined : c.role === "owner");
}
export function runHere(app: string) {
  const r = sharedHome(app);
  if (!r) return;
  mayWrite(r.id);
  mark(RUNS, app, "1");
  change(r.id, (i) => ({ runs: [...i.runs.filter((x) => x.id !== app), { id: app, m: me(r.id) }] }));
}

const facts = (d: JsonObject | undefined, screen: ReadonlySet<string> = DEVICE_STATE) => Object.fromEntries(Object.entries(d ?? {}).filter(([k]) => !screen.has(k) && !k.startsWith("$")));
/** The share an app belongs to, its own or its workspace's, and what this device may do in it. */
const heldBy = (app: string) => { const c = library.shareOf(app), home = isIndex(app) ? undefined : sharedHome(app); return { c, home, role: c?.role ?? (home && shareOf(home.id)?.role) ?? home?.share?.role }; };
const sameData = (a: JsonObject | undefined, b: JsonObject, screen: ReadonlySet<string>) => JSON.stringify(facts(a, screen)) === JSON.stringify(facts(b, screen));
/** The save changes nothing that is shared: only the app's own data format, or the screen with its half-filled forms. */
const harmless = (app: string, before: JsonObject | undefined, after: JsonObject) => (!!before && before.$version !== after.$version) || sameData(before, after, screenOf(library.get(app)));
/** Why this person may only read the app: they read the share it is in, or wait to be let in. Null when they may write. A game's hidden apps check for themselves. */
export function reading(app: string): UserError | null {
  if (never(app) && !isIndex(app)) return null;
  const { c, home, role } = heldBy(app);
  if (!role || can(role, "write")) return null;
  const name = home?.name ?? library.get(app)?.name ?? app;
  return c && !library.sharedBase(home ? indexId(home.id) : app).members?.[c.me] ? new UserError("Waiting for the owner to let you in. Until then you can't change {name}", { name }) : new UserError("You can read {name}, not change it. Ask its owner", { name });
}
/** Why a save must not happen here: this person only reads the share. Screen state may change. */
export const refusal = (app: string, before: JsonObject | undefined, after: JsonObject): UserError | null => (harmless(app, before, after) ? null : reading(app));

/** What this person may keep of `d`, the app's data as their screen has it: all of it, or, when they only read the share, what is on their own screen. */
export const mayKeep = (app: string, was: JsonObject | undefined, d: JsonObject): JsonObject => (reading(app) ? onMyScreen(was ?? {}, d, screenOf(library.get(app))) : d);

/** How many rows of an app's lists are gone in `after`. */
export const rowsGone = (before: JsonObject | undefined, after: JsonObject | undefined) => Object.entries(facts(before)).reduce((n, [k, v]) => {
  if (!Array.isArray(v)) return n;
  const left = new Set((Array.isArray(after?.[k]) ? (after![k] as { id?: unknown }[]) : []).map((x) => x?.id));
  return n + v.filter((x) => !!x && typeof x === "object" && "id" in x && !left.has((x as { id: unknown }).id as never)).length;
}, 0);
/** From this many rows in one round the owner hears of it, and the state from before is kept apart (History, `MANY`). */
export const MANY_ROWS = 10, MANY = "Before many deletions";
