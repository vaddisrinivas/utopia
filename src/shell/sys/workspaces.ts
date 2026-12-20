// Workspaces (ADR 0062): the switcher on Home and Settings › Workspaces (apps/system/workspaces.utopia.json). Reads and acts through
// packages/device/workspace.ts; `workspace.current|list|switch` are what Notes (the Notion app) reads to draw its own switcher.
import { library } from "../../../packages/device/device";
import { PERSONAL, assign, create, current, holds, leave, nameOf, open, others, rename } from "../../../packages/device/workspace";
import { toast } from "../../renderer/ui";
import { ops, provide, system } from "../capabilities";
import { nm, w } from "../strings/localize";
import { agentRows, newToken } from "./agents";
import { one, lazyApp } from "./kit";
const app = lazyApp("workspaces");

const personal = () => w("Personal");
const row = (id: string, name: string, now: string) => ({ id, name, personal: id === PERSONAL, current: id === now });
const list = () => { const now = current(); return [row(PERSONAL, personal(), now), ...others().map((x) => row(x.id, nameOf(x.id, personal()), now))]; };
const short = (k: string) => (k.length > 10 ? `${k.slice(0, 8)}…` : k);

provide("workspaces", "Workspaces (ADR 0062): name and id of the open one, every workspace (id, name, on, count of apps), and for a workspace other than Personal its people, groups, devices; apps with whether each is in the open one, and its agents (grants, budget, activity) and the token of the one just made", () => {
  const id = current(), ws = others().find((x) => x.id === id), name = nameOf(id, personal());
  return {
    id, name, personalOn: id === PERSONAL, personalNote: one(id === PERSONAL), several: one(list().length > 1),
    list: list().map((x) => ({ ...x, on: x.current, count: library.all().filter((a) => holds(a.utopia.id, x.id)).length })),
    team: one(ws, {
      name, mine: one(ws && mine(ws), { asking: one(asking, { yes: true }), noAsk: one(!asking, { yes: true }) }), notMine: one(ws && !mine(ws), { yes: true }), hasGroups: one(Object.keys(ws?.groups ?? {}).length, { yes: true }),
      people: [{ line: w("{name} · owner", { name: short(ws?.owner ?? "") }) }, ...Object.entries(ws?.people ?? {}).map(([p, g]) => ({ line: `${short(p)} · ${g.join(", ") || w("no group")}` }))],
      groups: Object.entries(ws?.groups ?? {}).map(([g, caps]) => ({ line: `${g} · ${caps.join(", ")}` })),
      devices: Object.entries(ws?.devices ?? {}).map(([d, v]) => ({ line: `${short(d)} · ${short(v.person)}` })),
    }),
    agentsOn: one(id !== PERSONAL), agentsOff: one(id === PERSONAL), token: newToken(), agents: id === PERSONAL ? [] : agentRows(id),
    apps: library.all().map((a) => { const inn = holds(a.utopia.id, id); return { id: a.utopia.id, name: nm(a), add: one(!inn, { id: a.utopia.id }), drop: one(inn && id !== PERSONAL, { id: a.utopia.id }) }; }),
  };
});

let asking = false; // the Delete confirm is open
const mine = (ws: { owner: string }) => ws.owner === (globalThis.localStorage?.getItem("utopia:deviceId") ?? "me") && !Object.keys((ws as { people?: object }).people ?? {}).length; // owner and the only person
const say = (m: string) => toast(m);
ops("workspace", {
  current: ["The open workspace: id and name (Personal is id \"personal\")", "", () => ({ id: current(), name: nameOf(current(), personal()) }), "object"],
  list: ["Every workspace you are in: id, name, personal, current", "", list, "object"],
  switch: ["Open a workspace by id: Home and its apps and widgets become that workspace's", "id:string", (a) => { open(String(a.id)); }],
  new: ["Make a workspace with this name and open it; returns its id", "name:string", (a) => create(String(a.name ?? "")), "string"],
  ask: ["Open or close the Delete confirm for the open workspace", "on:boolean", (a) => { asking = a.on === true; }],
  delete: ["Delete a workspace (not Personal): its apps are Personal's again, no app data is moved or deleted", "id:string", (a) => { asking = false; leave(String(a.id)); }],
  rename: ["Rename a workspace (not Personal)", "id:string name:string", (a) => { rename(String(a.id), String(a.name ?? "")); }],
  leave: ["Leave a workspace on this device: its apps are Personal's again, nothing is deleted", "id:string", (a) => { leave(String(a.id)); say(w("Left the workspace")); }],
  assign: ["Put an app in a workspace (or take it out, back to Personal)", "id:string app:string on:boolean", (a) => assign(String(a.id), String(a.app), a.on !== false)],
});
export const workspaces = system("workspaces", app);
