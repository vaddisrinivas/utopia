// Utopia as an MCP server (docs/design/mcp.md): it offers this device's apps, their data, and their registered actions
// (packages/runtime/registry.ts `actions()`) to an outside agent — e.g. Claude. Thin and data-only: it maps the registry to MCP tools and
// runs an action only through the same path a link uses. This file is the tool list and the calls (the assistant in the app uses
// them directly, on phones too); the wire protocol is the official SDK, mounted over node:http in ./mcpHttp.ts.
// The always-on runner (packages/runner/README.md) hosts it on the Pi, reachable through your relay or over Tailscale. No keys live
// here: the app list, an app's data, and the run path all come in as injected deps, so this file never touches the device.
//
// Consent, like a connector: nothing is offered until the owner opts an app in (`allowed`), and every request must carry the
// bearer token the owner set (`token`). With no token the server answers nothing — off by default, same as a fresh connector.
import type { Action } from "@utopia/runtime/registry"; // types only; registry.ts is read-only
import { JSON_TYPE, risky } from "@utopia/runtime/capabilities";
import { agents, grantAllows } from "@utopia/runtime/perms";
import { asData, tapped } from "@utopia/runtime/guard";
import { inbox, type Held } from "@utopia/ai/inbox";
import { agentGate, audit, pointOf, type Entry, type Points } from "@utopia/runtime/safety";

/** What the MCP server needs. The runner wires these to the live registry, headless library, and run path; tests pass fakes. */
export type McpDeps = {
  /** This device's apps, for `list_apps` (read of app lists). */
  apps: () => { id: string; name: string; icon?: string }[];
  /** The registered actions (registry.actions), all apps or one. */
  actions: (app?: string) => Action[];
  /** Run an action with the caller's raw input and return its result (capabilities.run: shapes the input, checks consent, runs headless). */
  run: (app: string, action: string, input: Record<string, unknown>) => Promise<{ ok: boolean; text: string }>;
  /** Read one app's data (its lists), for `read_app`. Omit to not offer that tool. */
  read?: (app: string) => unknown;
  /** Put an event on the data channel (channel.ts `inbound("mcp", …)`): only into an allowed app's event topic, never over its lists. Omit to not offer that tool. */
  publish?: (topic: string, data: unknown) => void;
  /** Consent: is this app offered over MCP at all? Off by default — the owner opts each in. */
  allowed: (app: string) => boolean;
  /** The bearer token an outside agent must present (`Authorization: Bearer …`). "" / undefined: the server is off. */
  token?: string;
  /** A version kept before an outside agent changes an app, so the owner can undo it (the assistant's `before`). */
  keep?: (app: string) => Entry["undo"];
  /** Who holds this bearer token as an agent member of a workspace (perms.ts `agents.byToken`), with its grants and budget; null for none. */
  agent?: (token: string) => McpAgent | null;
  /** Reported in `initialize`. */
  info?: { name: string; version: string };
};

/** The version of the tool schemas Utopia offers over MCP (semver): a new optional argument or tool is a minor bump, a removed or retyped one a major. test/mcp.test.ts snapshots the schemas, so a change cannot go out unversioned (docs/guide/mcp.md). */
export const MCP_SCHEMA_VERSION = "1.1.0";
/** An outside agent with its own grants (perms.ts `agents`): it sees and runs only what they allow, every step is audited and counts against its own budget. */
export type McpAgent = { id: string; grants: string[]; callsPerDay?: number };
/** `deps.agent` for a device that holds workspaces: the agent member this token belongs to. */
export const workspaceAgent = (token: string): McpAgent | null => { const a = agents.byToken(token); return a && !a.member.paused ? { id: a.id, grants: a.member.grants, callsPerDay: a.member.budget?.callsPerDay } : null; };
export type McpTool = { name: string; description: string; inputSchema: Record<string, unknown> };
/** What `tools/list` sends: the tool (contract mcp.tool) with MCP's optional hints on it. */
export type McpListed = McpTool & { annotations: { readOnlyHint: boolean; destructiveHint?: boolean } };
export type McpContent = { content: { type: "text"; text: string }[]; isError?: boolean };

const text = (s: string): McpContent => ({ content: [{ type: "text", text: s }] });
const toolError = (s: string): McpContent => ({ content: [{ type: "text", text: s }], isError: true });
/** What the person does when an app is out of reach. It names no app: what is not shared stays unsaid. */
const SHARE = "To share one, the owner lists its id in UTOPIA_MCP_APPS where this server is started, then restarts it.";
const notShared = (app: string) => toolError(`${app || "That app"} isn't shared over MCP. ${SHARE}`);
const READS = { readOnlyHint: true };

/** The tools and what calling one does, transport-free. `tools()` is the live tool list. Auth is the HTTP layer's job. */
export function makeMcpServer(deps: McpDeps) {
  const info = deps.info ?? { name: "utopia", version: MCP_SCHEMA_VERSION };
  const okApps = () => deps.apps().filter((a) => deps.allowed(a.id));

  /** `app.action` carries letters/digits/_ on each side and a single dot, so this split is unambiguous. */
  const actionTool = (a: Action): McpListed => ({
    name: `${a.app}.${a.action}`,
    description: `${a.name} — ${a.appName}`,
    inputSchema: { type: "object", properties: Object.fromEntries(a.args.map((g) => [g.name, { type: JSON_TYPE[g.type] ?? "string" }])), additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: risky(a.action) },
  });
  const capOf = (name: string) => (name === "read_app" ? "data.read" : name === "publish" ? "events.publish" : name);
  const tools = (agent?: McpAgent): McpListed[] => {
    const list: McpListed[] = [{ name: "list_apps", description: "The apps this Utopia offers, each with its actions and their arguments.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: READS }];
    if (deps.read) list.push({ name: "read_app", description: "Read one app's data (its lists), by app id.", inputSchema: { type: "object", properties: { app: { type: "string" } }, required: ["app"], additionalProperties: false }, annotations: READS });
    if (deps.publish) list.push({ name: "publish", description: "Put an event on an app's data-channel topic (\"<app>.<event>\"), for its workflows to hear.", inputSchema: { type: "object", properties: { topic: { type: "string" }, data: {} }, required: ["topic"], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false } });
    for (const a of okApps()) for (const act of deps.actions(a.id)) list.push(actionTool(act));
    return agent ? list.filter((t) => t.name === "list_apps" || grantAllows(agent.grants, capOf(t.name))) : list;
  };

  /** MCP names no request: an agent's calls with less than ten minutes between them are one, with one undo point for each app. */
  const runs = new Map<string, { at: number; points: Points }>();
  const run = (id: string) => {
    const now = Date.now(), had = runs.get(id), points: Points = had && now - had.at < 600_000 ? had.points : new Map();
    runs.set(id, { at: now, points });
    return points;
  };
  /** One call as an outside agent: its grants first, then its budget (audited), a risky step waits in the inbox for the owner's tap, and a change keeps a version to undo. */
  const callAs = async (agent: McpAgent, name: string, args: Record<string, unknown>): Promise<McpContent> => {
    const cap = capOf(name), who = `agent:${agent.id}`;
    if (name === "list_apps") return text(JSON.stringify(okApps().flatMap((a) => { const acts = deps.actions(a.id).filter((x) => grantAllows(agent.grants, `${a.id}.${x.action}`)); return acts.length || grantAllows(agent.grants, "data.read") ? [{ ...a, actions: acts.map((x) => ({ action: x.action, name: x.name, args: x.args })) }] : []; }), null, 2));
    if (!grantAllows(agent.grants, cap)) { audit({ who, cap, ok: false, why: "not granted" }); return toolError(`${cap} isn't in this agent's grants.`); }
    if (tapped(cap)) { const h = inbox.hold(who, name, args); return toolError(`${cap} needs the owner's tap first. It is waiting in the inbox (${h.id}); it has not run.`); }
    const no = agentGate(cap, who, false, Date.now(), { callsPerDay: agent.callsPerDay });
    if (no) return toolError(no);
    const app = name.includes(".") ? name.slice(0, name.indexOf(".")) : "", undo = app && deps.keep ? pointOf(app, run(agent.id), deps.keep) : undefined, r = await call(name, args);
    if (undo && !r.isError) audit({ who, cap, ok: true, undo });
    return name === "read_app" && !r.isError ? text(asData(r.content.map((c) => c.text).join(""), `app ${String(args.app)}`)) : r;
  };
  /** The owner said yes to a held step: run it as that agent (a version kept first). */
  const approve = (id: string) => inbox.approve(id, async (h: Held) => {
    const app = h.cap.slice(0, h.cap.indexOf(".")), undo = deps.keep?.(app), r = await call(h.cap, (h.args ?? {}) as Record<string, unknown>);
    return { ok: !r.isError, text: r.content.map((c) => c.text).join(""), undo };
  });

  const call = async (name: string, args: Record<string, unknown>): Promise<McpContent> => {
    if (name === "list_apps" && !okApps().length) return text(`No app is shared over MCP yet. ${SHARE}`);
    if (name === "list_apps") return text(JSON.stringify(okApps().map((a) => ({ ...a, actions: deps.actions(a.id).map((x) => ({ action: x.action, name: x.name, args: x.args })) })), null, 2));
    if (name === "read_app" && deps.read) {
      const app = String(args.app ?? "");
      if (!deps.allowed(app)) return notShared(app);
      return text(JSON.stringify(deps.read(app) ?? null, null, 2));
    }
    if (name === "publish" && deps.publish) {
      const topic = String(args.topic ?? ""), app = topic.split(".")[0];
      if (!deps.allowed(app)) return notShared(app);
      try { deps.publish(topic, args.data ?? null); } catch (e) { return toolError((e as Error).message); }
      return text(`Published to ${topic}.`);
    }
    const dot = name.indexOf(".");
    if (dot < 1) return toolError(`No tool ${name}.`);
    const app = name.slice(0, dot), action = name.slice(dot + 1);
    if (!deps.allowed(app)) return notShared(app);
    const ran = await deps.run(app, action, args);
    return ran.ok ? text(ran.text || "Done.") : toolError(ran.text || "That action failed.");
  };

  return { tools, call, callAs, approve, info };
}
