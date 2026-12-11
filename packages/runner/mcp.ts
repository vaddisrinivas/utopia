// Utopia as an MCP server (docs/design/mcp.md): it offers this device's apps, their data, and their registered actions
// (src/utopia/registry.ts `actions()`) to an outside agent — e.g. Claude — over MCP's Streamable HTTP (JSON-RPC 2.0 on one
// endpoint). Thin and data-only: it maps the registry to MCP tools and runs an action only through the same path a link uses.
// The always-on runner (packages/runner/README.md) hosts it on the Pi, reachable through your relay or over Tailscale. No keys live
// here: the app list, an app's data, and the run path all come in as injected deps, so this file never touches the device.
//
// Consent, like a connector: nothing is offered until the owner opts an app in (`allowed`), and every request must carry the
// bearer token the owner set (`token`). With no token the server answers nothing — off by default, same as a fresh connector.
import type { Action, ArgType } from "../../src/utopia/registry"; // types only; registry.ts is read-only

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** What the MCP server needs. The runner wires these to the live registry, headless library, and run path; tests pass fakes. */
export type McpDeps = {
  /** This device's apps, for `list_apps` (read of app lists). */
  apps: () => { id: string; name: string; icon?: string }[];
  /** The registered actions (registry.actions), all apps or one. */
  actions: (app?: string) => Action[];
  /** A caller's input shaped into an `$event`, or null when the action isn't callable here (registry.validate). */
  validate: (app: string, action: string, input: Record<string, unknown>) => Record<string, unknown> | null;
  /** Run an action and return its result (headless.runHeadless). */
  run: (app: string, action: string, event: Record<string, unknown>) => Promise<{ ok: boolean; text: string }>;
  /** Read one app's data (its lists), for `read_app`. Omit to not offer that tool. */
  read?: (app: string) => unknown;
  /** Put an event on the data channel (channel.ts `inbound("mcp", …)`): only into an allowed app's event topic, never over its lists. Omit to not offer that tool. */
  publish?: (topic: string, data: unknown) => void;
  /** Consent: is this app offered over MCP at all? Off by default — the owner opts each in. */
  allowed: (app: string) => boolean;
  /** The bearer token an outside agent must present (`Authorization: Bearer …`). "" / undefined: the server is off. */
  token?: string;
  /** Reported in `initialize`. */
  info?: { name: string; version: string };
};

export type McpTool = { name: string; description: string; inputSchema: Record<string, unknown> };
type McpContent = { content: { type: "text"; text: string }[]; isError?: boolean };
type Rpc = { jsonrpc?: string; id?: unknown; method?: unknown; params?: unknown };

const PROTOCOL = "2025-06-18";
/** A registry arg type → a JSON Schema type (best effort; most land as strings). */
const JSON_TYPE: Record<ArgType, string> = { text: "string", longtext: "string", number: "number", choice: "string", bool: "boolean", date: "string", image: "string", url: "string" };
const text = (s: string): McpContent => ({ content: [{ type: "text", text: s }] });
const toolError = (s: string): McpContent => ({ content: [{ type: "text", text: s }], isError: true });

/**
 * The JSON-RPC core, transport-free so it is easy to test. `rpc(message)` handles one message and returns the reply object,
 * or `undefined` for a notification (which gets no reply). `tools()` is the live tool list. Auth is the HTTP layer's job.
 */
export function makeMcpServer(deps: McpDeps) {
  const info = deps.info ?? { name: "utopia", version: "1" };
  const okApps = () => deps.apps().filter((a) => deps.allowed(a.id));

  /** `app.action` carries letters/digits/_ on each side and a single dot, so this split is unambiguous. */
  const actionTool = (a: Action): McpTool => ({
    name: `${a.app}.${a.action}`,
    description: `${a.name} — ${a.appName}`,
    inputSchema: { type: "object", properties: Object.fromEntries(a.args.map((g) => [g.name, { type: JSON_TYPE[g.type] ?? "string" }])), additionalProperties: false },
  });
  const tools = (): McpTool[] => {
    const list: McpTool[] = [{ name: "list_apps", description: "The apps this Utopia offers, each with its actions and their arguments.", inputSchema: { type: "object", properties: {}, additionalProperties: false } }];
    if (deps.read) list.push({ name: "read_app", description: "Read one app's data (its lists), by app id.", inputSchema: { type: "object", properties: { app: { type: "string" } }, required: ["app"], additionalProperties: false } });
    if (deps.publish) list.push({ name: "publish", description: "Put an event on an app's data-channel topic (\"<app>.<event>\"), for its workflows to hear.", inputSchema: { type: "object", properties: { topic: { type: "string" }, data: {} }, required: ["topic"], additionalProperties: false } });
    for (const a of okApps()) for (const act of deps.actions(a.id)) list.push(actionTool(act));
    return list;
  };

  const call = async (name: string, args: Record<string, unknown>): Promise<McpContent> => {
    if (name === "list_apps") return text(JSON.stringify(okApps().map((a) => ({ ...a, actions: deps.actions(a.id).map((x) => ({ action: x.action, name: x.name, args: x.args })) })), null, 2));
    if (name === "read_app" && deps.read) {
      const app = String(args.app ?? "");
      if (!deps.allowed(app)) return toolError(`${app || "That app"} isn't shared over MCP.`);
      return text(JSON.stringify(deps.read(app) ?? null, null, 2));
    }
    if (name === "publish" && deps.publish) {
      const topic = String(args.topic ?? ""), app = topic.split(".")[0];
      if (!deps.allowed(app)) return toolError(`${app || "That app"} isn't shared over MCP.`);
      try { deps.publish(topic, args.data ?? null); } catch (e) { return toolError((e as Error).message); }
      return text(`Published to ${topic}.`);
    }
    const dot = name.indexOf(".");
    if (dot < 1) return toolError(`No tool ${name}.`);
    const app = name.slice(0, dot), action = name.slice(dot + 1);
    if (!deps.allowed(app)) return toolError(`${app} isn't shared over MCP.`);
    const event = deps.validate(app, action, args);
    if (!event) return toolError(`${app} has no action ${action} that can run here.`);
    const ran = await deps.run(app, action, event);
    return ran.ok ? text(ran.text || "Done.") : toolError(ran.text || "That action failed.");
  };

  async function rpc(msg: Rpc): Promise<object | undefined> {
    const id = msg.id ?? null;
    const reply = (result: object) => ({ jsonrpc: "2.0", id, result });
    const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
    const method = typeof msg.method === "string" ? msg.method : "";
    if (method.startsWith("notifications/")) return undefined; // a notification (e.g. initialized): no reply
    switch (method) {
      case "initialize": return reply({ protocolVersion: PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: info });
      case "ping": return reply({});
      case "tools/list": return reply({ tools: tools() });
      case "tools/call": {
        const p = isObj(msg.params) ? msg.params : {};
        return reply(await call(String(p.name ?? ""), isObj(p.arguments) ? p.arguments : {}));
      }
      default: return fail(-32601, `Method not found: ${method || "(none)"}`);
    }
  }

  return { rpc, tools };
}

// --- HTTP layer: Streamable HTTP on one endpoint. Minimal, so the runner can mount it with node:http. ---
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST,OPTIONS", "access-control-allow-headers": "content-type,authorization,mcp-session-id" };
const MAX = 1 << 20;
const bearer = (h: string | string[] | undefined) => (/^Bearer (.+)$/i.exec(Array.isArray(h) ? h[0] ?? "" : h ?? "")?.[1] ?? "").trim();
const bodyOf = (req: { on: (e: string, f: (c?: unknown) => void) => void }, max: number) => new Promise<string | null>((done) => {
  const parts: Buffer[] = [];
  let n = 0;
  req.on("data", (c) => { const b = c as Buffer; (n += b.length) <= max && parts.push(b); });
  req.on("end", () => done(n > max ? null : Buffer.concat(parts).toString("utf8")));
  req.on("error", () => done(null));
});
type ReqLike = { method?: string; headers: Record<string, string | string[] | undefined>; on: (e: string, f: (c?: unknown) => void) => void };
type ResLike = { writeHead: (code: number, headers: Record<string, string>) => void; end: (body?: string) => void };
const errBody = (code: number, message: string) => JSON.stringify({ jsonrpc: "2.0", id: null, error: { code, message } });

/**
 * A `node:http` request listener for the MCP endpoint: POST a JSON-RPC message, get one back (or 202 for a notification).
 * Every request must carry the owner's bearer token; without it, or without a configured token, the server answers 401.
 */
export function mcpListener(deps: McpDeps) {
  const server = makeMcpServer(deps);
  return async (req: ReqLike, res: ResLike): Promise<void> => {
    const send = (code: number, body?: string) => (res.writeHead(code, { "content-type": "application/json", ...CORS }), res.end(body));
    if (req.method === "OPTIONS") return void res.writeHead(204, CORS), void res.end();
    if (req.method !== "POST") return void send(405, errBody(-32600, "POST a JSON-RPC message"));
    if (!deps.token || bearer(req.headers.authorization) !== deps.token) return void send(401, errBody(-32001, "Unauthorized: present the owner's MCP token."));
    const raw = await bodyOf(req, MAX);
    if (raw === null) return void send(413, errBody(-32600, "Too big"));
    let msg: Rpc;
    try { msg = JSON.parse(raw || ""); } catch { return void send(400, errBody(-32700, "Parse error")); }
    if (!isObj(msg)) return void send(400, errBody(-32600, "Invalid request"));
    const out = await server.rpc(msg);
    if (out === undefined) return void send(202); // a notification
    send(200, JSON.stringify(out));
  };
}
