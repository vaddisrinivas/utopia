// What a device did that lasts after it was removed (ADR 0167): shares and workspaces made, people let in, pages published. Each device writes it down for one's others
// (ownNotes.ts). The review comes after the removal and holds nothing up: it looks at how things are now, and undoing twice does no harm.
import { dh } from "@utopia/runtime/session/shared";
import { open, seal } from "@utopia/runtime/session/sync";
import { info, passRoots } from "@utopia/sync/devicesync";
import { stateOf } from "@utopia/sync/publish";
import { relayAllowed } from "@utopia/net/egress";
import { netFetch } from "@utopia/net/fetch";
import { fingerprint } from "@utopia/spec/sign";
import { UserError, w } from "@utopia/util/say";
import { library, read, write } from "./device";
import { handedBy, takeBack } from "./shareOwners";
import { deviceKey, firstSeen, leaveNote, myDevice, noteAt, notesOf, type Note } from "./ownNotes";
import { isIndex, leave } from "./workspaceShare";
import { isOn } from "@utopia/util/switches";

const DAYS = 14 * 864e5, DONE = "utopia:deedsUndone";
type What = "share" | "workspace" | "letIn" | "page" | "handed";
export type Deed = { id: string; what: What; name: string; who?: string; seen: number; undone: boolean; undo: "yes" | "no"; why?: string };
type Body = { what: What; dev: string; app: string; name: string; owner?: string; m?: string; who?: string; list?: string; relay?: string; /** a page's id and key, for each of one's devices */ keys?: Record<string, string> };

const put = (key: string, b: Omit<Body, "dev">) => void leaveNote(`deed/${myDevice()}/${key}`, { ...b, dev: info(library.syncConfig()).me });
const called = (app: string) => library.get(app)?.name ?? app;
/** Written down as it happens. Without a list of one's own devices nothing is. */
export const didShare = (app: string, owner: string) => put(`share/${owner}`, { what: isIndex(app) ? "workspace" : "share", app, name: called(app), owner });
export const didLetIn = (app: string, m: string, who = "") => put(`in/${app}/${m}`, { what: "letIn", app, name: called(app), m, who });
/** The page's key goes along sealed for each of one's devices, so that any of them can take the page down. */
export function didPublish(app: string, list: string) {
  const s = stateOf(app, list), k = deviceKey();
  if (!s || !k) return;
  const was = notesOf(`deed/${myDevice()}/page/${s.id}`)[0]?.[1].body as Body | undefined, others = passRoots().filter((x) => x !== myDevice());
  if (was?.keys && others.every((x) => was.keys![x])) return; // sealing again would only be a new text for the same
  put(`page/${s.id}`, { what: "page", app, list, name: `${called(app)}, ${list}`, relay: s.relay ?? "", keys: Object.fromEntries(others.map((x) => [x, seal(dh(k, x), `${s.id} ${s.key}`)])) });
}

const keyFor = (n: Note): [id: string, key: string] | null => { const k = deviceKey(), sealed = (n.body as Body).keys?.[myDevice()]; try { return k && sealed ? ((open(dh(k, n.by), sealed) as string).split(" ") as [string, string]) : null; } catch { return null; } };
const undoneHere = (id: string) => read<string[]>(DONE, []).includes(id);
/** Why nothing can be undone in a share somebody else owns: another device of one's own takes it over by itself, a person outside doesn't. */
const notMine = (app: string, name: string) => { const c = library.shareOf(app), owner = Object.values(library.sharedBase(app).members ?? {}).find((x) => x.role === "owner"); return c?.both || noteAt(`share/${app}`)?.body.owner !== c?.owner ? w("{who} owns {name}: only they can change who is in it.", { who: c?.both?.name?.trim() || owner?.name?.trim() || w("Someone"), name }) : w("Another device owns {name}. It takes it over with its next sync; look again then.", { name }); };
/** How a deed stands now: done with, can be undone from here, or why not. */
function stands(id: string, n: Note): Pick<Deed, "undone" | "undo" | "why"> {
  const b = n.body as Body, c = library.shareOf(b.app), mine = c?.role === "owner";
  if (b.what === "page") return undoneHere(id) ? { undone: true, undo: "yes" } : keyFor(n) ? { undone: false, undo: "yes" } : { undone: false, undo: "no", why: w("Only the removed device has this page's key. It goes when you delete it on the relay itself, or turn publishing off there.") };
  if (!c && b.what !== "letIn" && !isOn("workspaceShareAndHandOver")) return { undone: false, undo: "no", why: w("It was shared from the removed device and stays with it. Your own copy is here. To go on with the others, share it anew from this device.") };
  if (!c) return b.what === "letIn" ? { undone: false, undo: "no", why: w("{name} isn't shared on this device, so it can't change who is in it.", { name: b.name }) } : { undone: true, undo: "yes" };
  if (b.what === "letIn" && !library.sharedBase(b.app).members?.[b.m ?? ""]) return { undone: true, undo: "yes" };
  return mine ? { undone: false, undo: "yes" } : { undone: false, undo: "no", why: notMine(b.app, b.name) };
}
/** People in a share that no note explains: a changed Utopia may have left them out. Those who were there when this device first saw the list count as known. */
function unexplained(app: string, explained: Set<string>, now: number): Deed[] {
  const members = Object.entries(library.sharedBase(app).members ?? {}).filter(([, x]) => x.role !== "owner" && !x.heir), known = `utopia:shareSeen:${app}`, had = read<Record<string, number> | null>(known, null);
  const all = Object.fromEntries(members.map(([m]) => [m, had ? (had[m] ?? now) : 0]));
  if (JSON.stringify(all) !== JSON.stringify(had)) write(known, all);
  const c = library.shareOf(app);
  return members.filter(([m]) => now - all[m] < DAYS && !explained.has(`${app}/${m}`) && m !== c?.me).map(([m, x]) => ({ id: `in/${app}/${m}`, what: "letIn", name: called(app), who: x.name?.trim() || fingerprint(x.key), seen: all[m], undone: false, ...(c?.role === "owner" ? { undo: "yes" as const } : { undo: "no" as const, why: notMine(app, called(app)) }) }));
}
/** Keeps who is in each share, so that somebody new is seen as new. With the regular sync. */
export const watchPeople = (now = Date.now()) => Object.keys(library.shares()).forEach((app) => unexplained(app, new Set(), now));

/** What `device` (its id, or its key) did, first seen here in the last 14 days, newest first. `sure: false`: something couldn't be read, the list may lack things. */
export async function deedsOf(device: string, now = Date.now()): Promise<{ deeds: Deed[]; sure: boolean }> {
  const all = notesOf("deed/"), fresh = await Promise.all(Object.keys(library.shares()).map((x) => library.syncShared(x).then(() => true, () => false)));
  const own = all.filter(([, n]) => n.by === device || (n.body as Body).dev === device), byIt = own.filter(([k]) => now - firstSeen(`deed/${k}`, now) < DAYS).map(([k, n]): Deed => { const b = n.body as Body; return { id: k, what: b.what, name: b.name, ...(b.who && { who: b.who }), seen: firstSeen(`deed/${k}`, now), ...stands(k, n) }; });
  const explained = new Set(all.flatMap(([, n]) => { const b = n.body as Body; return b.what === "letIn" ? [`${b.app}/${b.m}`] : []; }));
  const handed = handedBy(device).filter((h) => now - h.at < DAYS).map((h): Deed => ({ id: `handed/${h.app}`, what: "handed", name: called(h.app), who: h.who, seen: h.at, undone: false, undo: "yes" }));
  return { deeds: [...byIt, ...handed, ...Object.keys(library.shares()).flatMap((x) => unexplained(x, explained, now))].sort((a, b) => b.seen - a.seen), sure: fresh.every(Boolean) && !!deviceKey() };
}
async function pageDown(id: string, n: Note) {
  const page = keyFor(n), relay = (n.body as Body).relay ?? "";
  if (!page || !relay || !relayAllowed(relay)) throw new UserError("Only the removed device has this page's key. It goes when you delete it on the relay itself, or turn publishing off there.");
  const r = await netFetch("publish")(`${relay}/p/${page[0]}`, { method: "DELETE", headers: { "x-pub-key": page[1] } }).catch(() => null);
  if (!r?.ok && r?.status !== 404) throw new UserError("The page is still public: the relay didn't take it down. Try again");
  write(DONE, [...read<string[]>(DONE, []), id].slice(-500));
}
/** What a line of the review is about: written down by the device itself, or somebody in a share whom nobody wrote down. */
function deedAt(id: string): { n?: Note; what: What; app: string; m?: string } {
  const n = notesOf("deed/").find(([k]) => k === id)?.[1], [kind, app, m] = id.split("/");
  if (n) return { n, ...(n.body as Body) };
  if (kind !== "in" || !app || !m) throw new UserError("That list changed: look again");
  return { what: "letIn", app, m };
}
/** Undoes one, as things are now. */
export async function undoDeed(id: string): Promise<"undone" | "already"> {
  if (id.startsWith("handed/")) { await takeBack(id.slice(7)); return "undone"; }
  const { n, what, app, m } = deedAt(id);
  if (what === "page") { if (undoneHere(id)) return "already"; await pageDown(id, n!); return "undone"; }
  const c = library.shareOf(app);
  if (!c || (what === "letIn" && !library.sharedBase(app).members?.[m ?? ""])) return "already";
  if (c.role !== "owner") throw new UserError("Another device owns {name}. It takes it over with its next sync; look again then.", { name: called(app) });
  if (what === "letIn") await library.removeMember(app, [m!]); else if (isIndex(app)) await leave(app.slice(3)); else await library.leave(app);
  return "undone";
}
