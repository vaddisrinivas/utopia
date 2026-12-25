// Workspaces (ADR 0062): the switcher on Home and Settings › Workspaces (apps/system/workspaces.utopia.json). Reads and acts through
// packages/device/workspace.ts; `workspace.current|list|switch` are what Notes (the Notion app) reads to draw its own switcher.
import { library } from "@utopia/device/device";
import { PERSONAL, assign, create, current, holds, leave, managed, nameOf, open, others, rename } from "@utopia/device/workspace";
import * as shared from "@utopia/device/workspaceShare";
import { installed } from "@utopia/device/home";
import { tell } from "@utopia/util/changes";
import { UserError } from "@utopia/util/say";
import { isOn, need } from "@utopia/util/switches";
import { toast } from "@utopia/core/ui";
import { ops, provide, system } from "../capabilities";
import { nm, w } from "../strings/localize";
import { agentRows, newToken } from "./agents";
import { one, lazyApp } from "./kit";
import { moveCard, moveLater, moveNow } from "@utopia/device/shareMove";
import { addFirst, confirmFirst, dropQuestion, note, plan, shareRows } from "@utopia/device/sharePeople";
const app = lazyApp("workspaces");

const personal = () => w("Personal");
const row = (id: string, name: string, now: string) => ({ id, name, personal: id === PERSONAL, current: id === now });
const list = () => { const now = current(); return [row(PERSONAL, personal(), now), ...others().map((x) => row(x.id, nameOf(x.id, personal()), now))]; };
const short = (k: string) => (k.length > 10 ? `${k.slice(0, 8)}…` : k);

/** One workspace other than Personal: who is in it, and whether it can be deleted, left or no longer shared. */
const team = (ws: ReturnType<typeof others>[number], name: string) => {
  const c = shared.shareOf(ws.id), alone = !c && mine(ws);
  return {
    name, mine: one(alone, { asking: one(asking, { yes: true }), noAsk: one(!asking, { yes: true }) }), notMine: one(!c && !alone, { yes: true }), hasGroups: one(Object.keys(ws.groups).length, { yes: true }),
    people: c ? [] : [{ line: w("{name} · owner", { name: isMine(ws) ? w("This device") : short(ws.owner) }) }, ...Object.entries(ws.people).map(([p, g]) => ({ line: `${short(p)} · ${g.join(", ") || w("no group")}` }))],
    ends: one(c, { label: c?.role === "owner" ? w("Stop sharing") : w("Leave this workspace") }),
    groups: Object.entries(ws.groups).map(([g, caps]) => ({ line: `${g} · ${caps.join(", ")}` })),
    devices: Object.entries(ws.devices).map(([d, v]) => ({ line: `${short(d)} · ${short(v.person)}` })),
  };
};
provide("workspaces", "Workspaces (ADR 0062): name and id of the open one, every workspace (id, name, on, count of apps), and for a workspace other than Personal its people, groups, devices; apps with whether each is in the open one, and its agents (grants, budget, activity) and the token of the one just made", () => {
  const id = current(), ws = others().find((x) => x.id === id), name = nameOf(id, personal());
  return {
    id, name, personalOn: id === PERSONAL, personalNote: one(id === PERSONAL, { text: [w("Personal is the default workspace: it can't be renamed or deleted. It is only yours."), ...one(isOn("workspaceShareAndHandOver"), w("To share apps, make a workspace and add them there."))].join(" ") }), several: one(list().length > 1),
    list: list().map((x) => ({ ...x, on: x.current, count: installed().filter((a) => holds(a.utopia.id, x.id)).length })),
    team: ws ? [team(ws, name)] : [],
    share: one(ws && isOn("workspaceShareAndHandOver") && !shared.shareOf(id)), move: moveCard(), ...shareRows(id),
    agentsOn: one(id !== PERSONAL), agentsOff: one(id === PERSONAL), token: newToken(), agents: id === PERSONAL ? [] : agentRows(id),
    apps: installed().map((a) => { const inn = holds(a.utopia.id, id); return { id: a.utopia.id, name: nm(a), note: one(note(id, a.utopia.id, inn), { text: note(id, a.utopia.id, inn) }), add: one(!inn, { id: a.utopia.id }), drop: one(inn && id !== PERSONAL, { id: a.utopia.id }) }; }),
  };
});

/** Leaves a workspace: of one that manages this device its apps and data go (ADR 0172), of any other they stay. */
const goAway = (id: string) => {
  const done = () => { say(w("Left the workspace")); tell(); };
  if (managed(id)) return import("./managed").then((m) => m.leaveManaged(id)).then(done);
  if (shared.shareOf(id)) return shared.leave(id).then(done);
  leave(id); // refuses Personal at once
  done();
};
let asking = false; // the Delete confirm is open
const isMine = (ws: { owner: string }) => ws.owner === (globalThis.localStorage?.getItem("utopia:deviceId") ?? "me"), mine = (ws: { owner: string }) => isMine(ws) && !Object.keys((ws as { people?: object }).people ?? {}).length; // owner and the only person
const say = (m: string) => toast(m);
ops("workspace", {
  current: ["The open workspace: id and name (Personal is id \"personal\")", "", () => ({ id: current(), name: nameOf(current(), personal()) }), "object"],
  list: ["Every workspace you are in: id, name, personal, current", "", list, "object"],
  switch: ["Open a workspace by id: Home and its apps and widgets become that workspace's", "id:string", (a) => { dropQuestion(); open(String(a.id)); }],
  new: ["Make a workspace with this name and open it; returns its id", "name:string", (a) => create(String(a.name ?? "")), "string"],
  ask: ["Open or close the Delete confirm for the open workspace", "on:boolean", (a) => { asking = a.on === true; }],
  delete: ["Delete a workspace (not Personal): its apps are Personal's again, no app data is moved or deleted", "id:string", (a) => { asking = false; leave(String(a.id)); }],
  rename: ["Rename a workspace (not Personal)", "id:string name:string", (a) => { const id = String(a.id); (shared.shareOf(id) ? shared.rename : rename)(id, String(a.name ?? "")); }],
  leave: ["Leave a workspace on this device: its apps are Personal's again, nothing is deleted; of one that manages this device, its apps and data go", "id:string", (a) => goAway(String(a.id))],
  assign: ["Put an app in a workspace (or take it out, back to Personal). In a shared one it asks first, because everyone there gets it; taken out, everyone keeps a copy", "id:string app:string on:boolean", (a) => {
    const id = String(a.id), app = String(a.app), on = a.on !== false;
    if (!shared.shareOf(id)) { const from = shared.sharedHome(app); if (from) throw new UserError("{name} is already in a shared workspace: take it out there first", { name: nm(library.get(app)) }); assign(id, app, on); } else if (on) addFirst(id, app); else { shared.takeOut(id, app); say(w("Taken out. Everyone keeps their copy")); }
  }],
  share: ["Share the open workspace with other people, after showing what they get", "", () => { need("workspaceShareAndHandOver"); const id = current(); confirmFirst(plan(id), w("Share"), async () => { await shared.share(id); tell(); }); }],
  end: ["Leave the open shared workspace, or stop sharing it if it is yours; the apps stay here", "", () => {
    const id = current(), owner = shared.shareOf(id)?.role === "owner";
    confirmFirst([owner ? w("Sharing ends for everyone. Each person keeps the apps as their own copy.") : w("The apps stay on this device as your own copy.")], owner ? w("Stop sharing") : w("Leave"), async () => { if (!owner) return goAway(id); await shared.leave(id); say(w("Not shared any more")); tell(); });
  }],
  moveNow: ["Move the shares an older Utopia made to new codes: their people come along, old links end", "", async () => { const left = await moveNow(); say(left ? w("Not all could move yet: {n} left. The next sync goes on", { n: left }) : w("Moved. Everyone on the lists comes along")); tell(); }],
  moveLater: ["Leave those shares paused for now", "", () => { moveLater(); say(w("They stay paused until you move them")); tell(); }],
  unjoin: ["Take back the request to join a workspace", "id:string", async (a) => { await library.leave(String(a.id)); tell(); }],
  take: ["Settle a shared app you have your own version of: aside (keep mine as a copy), join (mine goes on in it) or skip", "app:string how:string", (a) => { shared.take(current(), String(a.app), a.how === "join" ? "join" : a.how === "skip" ? "skip" : "aside"); tell(); }],
  putBack: ["Put back an app someone took out", "app:string", (a) => { shared.putBack(current(), String(a.app)); tell(); }],
});
export const workspaces = system("workspaces", app);
