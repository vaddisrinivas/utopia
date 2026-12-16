import { library } from "../../../packages/device/device";
import { describeApp } from "../../../packages/ai/readable";
import { inbox } from "../../../packages/ai/inbox";
import * as Clipboard from "expo-clipboard";
import { auditLog } from "../../../packages/ai/safety";
import { agents, workspaces } from "../../../packages/runtime/perms";
import { actions } from "../../../packages/runtime/registry";
import { toast } from "../../renderer/ui";
import { ops } from "../capabilities";
import { ago } from "../strings";
import { nm, w } from "../strings/localize";
import { one } from "./kit";
import { startData } from "../../../packages/runtime/demoData";

const DAY = 86_400_000, mine = (id: string) => (e: { who: string }) => e.who === `agent:${id}` || e.who === `job:agent:${id}`;
const wsOf = (id: string) => Object.keys(workspaces.all()).find((ws) => agents.of(ws).some((m) => m.id === id));
const nameOf = (who: string) => { const id = who.replace(/^(job:)?agent:/, ""), ws = wsOf(id); return ws ? agents.of(ws).find((m) => m.id === id)!.name : who; };
const words = (cap: string) => cap.slice(cap.indexOf(".") + 1).replace(/[._-]+/g, " ");
const brief = (v: unknown) => { const t = v === undefined || v === null ? "" : typeof v === "string" ? v : JSON.stringify(v); return t.length > 120 ? `${t.slice(0, 117)}…` : t; };
/** The token an agent was made with, shown once (read by Settings › Workspaces, then dropped). */
let fresh: { name: string; token: string } | null = null;

/** The first of its text fields that names a record: what a person calls it. */
const called = (r: Record<string, unknown>) => { const k = ["title", "name", "text", "label"].find((f) => typeof r[f] === "string" && r[f]); return k ? String(r[k]) : ""; };
/** A held step's arguments in plain words: a record the id names becomes its title (never raw JSON), the rest "key: value". */
const plain = (appId: string, args: unknown) => {
  const pkg = library.get(appId), data = pkg ? (library.data(appId) ?? startData(pkg)) : {}, rows = Object.values(data ?? {}).flatMap((v) => (Array.isArray(v) ? v : [])) as Record<string, unknown>[];
  let what = "";
  const rest = Object.entries(args && typeof args === "object" ? (args as Record<string, unknown>) : {}).flatMap(([k, v]) => {
    const rec = typeof v === "string" ? rows.find((r) => r && r.id === v) : undefined;
    if (rec && called(rec)) return (what ||= called(rec)), [];
    if (k === "id") return [];
    return [`${k.replace(/[._-]+/g, " ")}: ${typeof v === "string" ? v : JSON.stringify(v)}`];
  });
  return { what, rest: brief(rest.join(", ")) };
};
/** What waits for a tap, in plain words and grouped by agent: who asked, what for (the record's own title), in which app, with what. */
export const waitingRows = () => inbox.waiting().map((h) => {
  const appId = h.cap.includes(".") ? h.cap.slice(0, h.cap.indexOf(".")) : "", app = library.get(appId), { what, rest } = plain(appId, h.args), agent = nameOf(h.who);
  return { h, agent, id: h.id, title: w("{agent} wants to {action}{app}", { agent, action: `${words(h.cap)}${what ? ` “${what}”` : ""}`, app: app ? w(" in {name}", { name: nm(app) }) : "" }), data: one(rest, { text: w("With: {data}", { data: rest }) }), ago: ago(h.at) };
}).sort((a, b) => a.agent.localeCompare(b.agent)).map(({ h: _h, ...r }, i, all) => ({ ...r, head: one(!i || all[i - 1].agent !== r.agent, { text: r.agent }) }));
/** The agents of a workspace with their grants, today's budget and latest steps. */
export const agentRows = (ws: string) => agents.of(ws).map((m) => {
  const log = auditLog().filter(mine(m.id)), used = log.filter((e) => e.ok && Date.now() - e.at < DAY).length, cap = m.budget?.callsPerDay;
  return {
    id: m.id, name: m.name, paused: one(m.paused, { id: m.id }), live: one(!m.paused, { id: m.id }), grants: m.grants.map((g) => ({ id: m.id, grant: g, label: w("Revoke {grant}", { grant: g }) })),
    budget: cap === undefined ? w("{used} calls today, no limit", { used }) : w("{used} of {cap} calls today, {left} left", { used, cap, left: Math.max(0, cap - used) }),
    activity: log.slice(0, 3).map((e) => ({ line: `${e.cap} · ${e.ok ? w("done") : w("refused")} · ${ago(e.at)}` })), quiet: one(!log.length, {}),
  };
});
export const newToken = () => one(fresh, fresh);

/** Agents and "what can this app do" (ADR 0062, ADR 0065): the same answers an outside agent gets over MCP, for the assistant and the Settings › Workspaces list. */
ops("apps", {
  describe: ["What an installed app holds and can do: its lists and fields, the actions an outside caller may run, the permissions it asks for (never the person's data)", "app:string", (a) => {
    const p = library.get(String(a.app));
    return p ? describeApp(p, actions(p.utopia.id)) : { error: `No app ${String(a.app)}` };
  }],
});
ops("agents", {
  list: ["Every agent that is a member of a workspace: name, grants, budget and what it did lately", "workspace?:string", (a) => Object.keys(workspaces.all()).filter((id) => !a.workspace || id === a.workspace).flatMap((ws) => agents.of(ws).map((m) => ({ workspace: ws, id: m.id, name: m.name, grants: m.grants, budget: m.budget ?? null, activity: agents.activity(m.id).slice(0, 20) })))],
  waiting: ["Steps an agent could not take on its own (send, delete, pay, share, publish) and that wait for a tap", "", () => inbox.waiting()],
  approve: ["Say yes to a step waiting in the inbox: it runs once, a version of the app is kept first so you can undo it", "id:string", async (a) => { const t = (await (await import("../../../packages/ai/agent")).mcp.approve(String(a.id)))?.text ?? "Nothing waiting with that id"; toast(t || w("Done")); return t; }],
  reject: ["Drop a step waiting in the inbox without running it", "id:string", (a) => { const ok = inbox.reject(String(a.id)); if (ok) toast(w("Rejected")); return ok; }],
  add: ["Make an agent in a workspace: name, what it may do (comma-separated, e.g. notes.*), calls a day; its token is shown once on the Workspaces screen", "workspace:string name:string grants:string calls?:string", (a) => {
    const grants = String(a.grants ?? "").split(/[\s,]+/).filter(Boolean), calls = Number(a.calls);
    const r = agents.add(String(a.workspace), { name: String(a.name ?? "").trim() || w("Agent"), grants, ...(calls > 0 && { budget: { callsPerDay: Math.floor(calls) } }) });
    fresh = { name: String(a.name ?? "").trim() || w("Agent"), token: r.token };
  }],
  grant: ["Let an agent do one more thing (a capability such as notes.add, notes.*, or !money.* to deny)", "id:string grant:string", (a) => { const ws = wsOf(String(a.id)), m = agents.of(ws ?? "").find((x) => x.id === a.id), g = String(a.grant ?? "").trim(); if (ws && m && g && !m.grants.includes(g)) agents.set(ws, m.id, { grants: [...m.grants, g] }); }],
  revoke: ["Take one thing away from an agent", "id:string grant:string", (a) => { const ws = wsOf(String(a.id)), m = agents.of(ws ?? "").find((x) => x.id === a.id); if (ws && m) agents.set(ws, m.id, { grants: m.grants.filter((g) => g !== a.grant) }); }],
  pause: ["Pause an agent (its token and schedules do nothing) or let it run again", "id:string on:boolean", (a) => { const ws = wsOf(String(a.id)); if (ws) agents.set(ws, String(a.id), { paused: a.on !== false }); }],
  remove: ["Remove an agent and its token", "id:string", (a) => { const ws = wsOf(String(a.id)); if (ws) agents.remove(ws, String(a.id)); }],
  copy: ["Copy the token shown once after making an agent", "", async () => { if (fresh) { await Clipboard.setStringAsync(fresh.token); toast(w("Token copied")); } }],
  dismiss: ["Hide the token shown once after making an agent", "", () => { fresh = null; }],
});
