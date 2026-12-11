// N5 · MCP both ways.
// 1. An MCP server as a connector (transport "mcp"): an app calls MCP tools the same declarative op way (src/utopia/connector.ts).
// 2. Utopia as an MCP server (packages/runner/mcp.ts): it offers this device's apps, data and registered actions to an outside agent.
// Both exercised against a fake MCP server over a fake fetch; the connector relay path is also run through the real relay.
import { mkdtempSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callConnector, callMcp, connectorProblems, fwdRefusal, mcpForget, mcpOAuth, mcpOps, mcpTools, type Connector, type Cred } from "../src/utopia/connector";
import { makeMcpServer, mcpListener, type McpDeps } from "../packages/runner/mcp";
import type { Action } from "../src/utopia/registry";

// --- A fake MCP server: answers JSON-RPC posted to it, remembers what it saw (`seen`: past the handshake; `all`: everything). ---
type Seen = { method: string; params: Record<string, unknown>; headers: Record<string, string>; url: string };
let seen: Seen[] = [], all: Seen[] = [];
let reply: (m: string, p: Record<string, unknown>, h: Record<string, string>) => unknown;
const sse = (obj: unknown) => new Response(`event: message\ndata: ${JSON.stringify(obj)}\n\n`, { headers: { "content-type": "text/event-stream" } });
const fakeMcp: typeof fetch = async (u, init = {}) => {
  const body = JSON.parse(String(init.body ?? "{}")) as { method: string; params?: Record<string, unknown>; id?: unknown };
  const one = { method: body.method, params: body.params ?? {}, headers: (init.headers as Record<string, string>) ?? {}, url: String(u) };
  all.push(one);
  if (body.method !== "initialize" && !body.method.startsWith("notifications/")) seen.push(one);
  const result = reply(body.method, body.params ?? {}, one.headers);
  if (result instanceof Response) return result;
  return Response.json({ jsonrpc: "2.0", id: body.id ?? 1, ...(isErr(result) ? { error: result.error } : { result }) });
};
const isErr = (r: unknown): r is { error: unknown } => !!r && typeof r === "object" && "error" in r;

const MCP: Connector = { id: "demo", name: "Demo MCP", transport: "mcp", base: "https://mcp.example.com/mcp", auth: { type: "bearer" }, ops: { search: { tool: "search_docs", body: { q: "{q}" }, pick: "structuredContent.hits" }, ping: {} } };

beforeEach(() => { seen = []; all = []; mcpForget(); reply = () => ({ content: [{ type: "text", text: "ok" }] }); });

describe("direction 1 — an MCP server as a connector", () => {
  it("one op is one tools/call with the tool name and filled arguments; the token rides along", async () => {
    reply = () => ({ structuredContent: { hits: [{ id: 1 }, { id: 2 }] }, content: [{ type: "text", text: "2 hits" }] });
    const got = await callConnector(MCP, "search", { q: "plans" }, { token: "T" }, fakeMcp);
    expect(got).toEqual([{ id: 1 }, { id: 2 }]); // pick dug into structuredContent
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method: "tools/call", url: "https://mcp.example.com/mcp" });
    expect(seen[0].params).toEqual({ name: "search_docs", arguments: { q: "plans" } });
    expect(seen[0].headers).toMatchObject({ authorization: "Bearer T", accept: "application/json, text/event-stream" });
  });

  it("with no pick, returns structured content, else parsed text, else plain text", async () => {
    const T: Cred = { token: "T" };
    reply = () => ({ structuredContent: { ok: true } });
    expect(await callMcp(MCP, "ping", {}, T, fakeMcp)).toEqual({ ok: true });
    reply = () => ({ content: [{ type: "text", text: '{"n":5}' }] });
    expect(await callMcp(MCP, "ping", {}, T, fakeMcp)).toEqual({ n: 5 });
    reply = () => ({ content: [{ type: "text", text: "just words" }] });
    expect(await callMcp(MCP, "ping", {}, T, fakeMcp)).toBe("just words");
  });

  it("reads a Streamable-HTTP SSE answer", async () => {
    reply = () => sse({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "from sse" }] } });
    expect(await callMcp(MCP, "ping", {}, { token: "T" }, fakeMcp)).toBe("from sse");
  });

  it("a tool error becomes a thrown reason; a JSON-RPC error carries the server's message", async () => {
    reply = () => ({ isError: true, content: [{ type: "text", text: "no such doc" }] });
    await expect(callMcp(MCP, "ping", {}, { token: "T" }, fakeMcp)).rejects.toThrow("Demo MCP: no such doc");
    reply = () => ({ error: { code: -32602, message: "bad arguments" } });
    await expect(callMcp(MCP, "ping", {}, { token: "T" }, fakeMcp)).rejects.toThrow("Demo MCP said bad arguments");
  });

  it("lists the server's tools (tools/list)", async () => {
    reply = (m) => (m === "tools/list" ? { tools: [{ name: "search_docs", description: "Search", inputSchema: { type: "object" } }] } : {});
    expect(await mcpTools(MCP, { token: "T" }, fakeMcp)).toEqual([{ name: "search_docs", description: "Search", inputSchema: { type: "object" } }]);
    expect(seen[0].method).toBe("tools/list");
  });

  it("needs a token when the server authenticates, and a web address", async () => {
    await expect(callMcp(MCP, "ping", {}, {}, fakeMcp)).rejects.toThrow("Connect Demo MCP");
    await expect(callMcp({ ...MCP, base: "ask" }, "ping", {}, { token: "T" }, fakeMcp)).rejects.toThrow("needs a web address");
  });

  it("validates: transport must be known, an MCP op has no path, http ops are unchanged", () => {
    expect(connectorProblems(MCP)).toEqual([]);
    expect(connectorProblems({ ...MCP, transport: "stdio" })).toContain('connector demo: transport must be "http" or "mcp"');
    expect(connectorProblems({ ...MCP, ops: { bad: { path: "/x" } } })).toContain("connector demo.bad: an MCP op has no path (it names a tool)");
    const http: Connector = { id: "h", name: "H", base: "https://api.example.com", auth: { type: "none" }, ops: { get: { path: "/x" } } };
    expect(connectorProblems(http)).toEqual([]);
    expect(connectorProblems({ ...http, ops: { get: { tool: "x" } } })).toContain("connector h.get: path must start with /");
  });

  it("fwdRefusal lets an MCP call reach a url that is exactly the base", () => {
    expect(fwdRefusal("https://mcp.example.com/mcp", "https://mcp.example.com/mcp", [])).toBe("");
    expect(fwdRefusal("https://mcp.example.com/other", "https://mcp.example.com/mcp", [])).toBe("that leaves the connector's base");
  });
});

describe("MCP sessions, tool lists and sign-in", () => {
  const T: Cred = { token: "T" };
  const withSid = (sid: string, body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json", "mcp-session-id": sid } });

  it("initializes once, then every call carries the session id and protocol version", async () => {
    reply = (m) => (m === "initialize" ? withSid("s1", { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18" } }) : { content: [{ type: "text", text: "ok" }] });
    await callMcp(MCP, "ping", {}, T, fakeMcp);
    await callMcp(MCP, "ping", {}, T, fakeMcp);
    expect(all.map((x) => x.method)).toEqual(["initialize", "notifications/initialized", "tools/call", "tools/call"]);
    expect(all[0].headers["mcp-session-id"]).toBeUndefined();
    for (const x of all.slice(1)) expect(x.headers).toMatchObject({ "mcp-session-id": "s1", "mcp-protocol-version": "2025-06-18" });
  });

  it("a forgotten session (404) starts a new one and sends the call again", async () => {
    let n = 0;
    reply = (m, _p, h) =>
      m === "initialize" ? withSid(`s${++n}`, { jsonrpc: "2.0", id: 1, result: {} }) : h["mcp-session-id"] === "s1" ? new Response("gone", { status: 404 }) : { content: [{ type: "text", text: `on ${h["mcp-session-id"]}` }] };
    expect(await callMcp(MCP, "ping", {}, T, fakeMcp)).toBe("on s2");
    expect(all.filter((x) => x.method === "initialize")).toHaveLength(2);
    expect(await callMcp(MCP, "ping", {}, T, fakeMcp)).toBe("on s2"); // and keeps the new one
  });

  it("a stateless server (no session id, or no initialize at all) still works", async () => {
    reply = (m) => (m === "initialize" ? new Response("", { status: 405 }) : { content: [{ type: "text", text: "plain" }] });
    expect(await callMcp(MCP, "ping", {}, T, fakeMcp)).toBe("plain");
    expect(seen[0].headers["mcp-session-id"]).toBeUndefined();
  });

  it("reads the session id and the answer out of an SSE-framed initialize and call", async () => {
    reply = (m) =>
      m === "initialize"
        ? new Response(`event: message\nid: 1\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-03-26" } })}\n\n`, { headers: { "content-type": "text/event-stream", "mcp-session-id": "sse" } })
        : sse({ jsonrpc: "2.0", id: 1, result: { tools: [{ name: "a" }] } });
    expect(await mcpTools(MCP, T, fakeMcp)).toEqual([{ name: "a" }]);
    expect(seen[0].headers).toMatchObject({ "mcp-session-id": "sse", "mcp-protocol-version": "2025-03-26" });
  });

  it("turns a tool list into ops: op-safe keys, the real tool name, description, schema, read-only", async () => {
    reply = (m) => (m === "tools/list" ? { tools: [{ name: "search-docs", description: "Find docs", inputSchema: { type: "object", properties: { q: { type: "string" } } }, annotations: { readOnlyHint: true } }, { name: "2fa.send", title: "Send code" }, { nope: 1 }] } : { structuredContent: { ok: 1 } });
    const ops = mcpOps(await mcpTools(MCP, T, fakeMcp));
    expect(ops).toEqual({
      search_docs: { tool: "search-docs", name: "search-docs", about: "Find docs", input: { type: "object", properties: { q: { type: "string" } } }, ro: true },
      t2fa_send: { tool: "2fa.send", name: "Send code" },
    });
    const made: Connector = { ...MCP, ops };
    expect(connectorProblems(made)).toEqual([]);
    expect(await callMcp(made, "search_docs", { q: "x" }, T, fakeMcp)).toEqual({ ok: 1 });
    expect(seen.at(-1)!.params).toEqual({ name: "search-docs", arguments: { q: "x" } });
  });

  it("keeps a query string on the endpoint (hosted servers put the user there)", async () => {
    await callMcp({ ...MCP, base: "https://mcp.example.com/v3/mcp/abc?user_id=me" }, "ping", {}, T, fakeMcp);
    expect(seen[0].url).toBe("https://mcp.example.com/v3/mcp/abc?user_id=me");
  });

  it("a 401 carries WWW-Authenticate; discovery + registration give the OAuth to sign in with", async () => {
    reply = () => new Response("", { status: 401, headers: { "www-authenticate": 'Bearer resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource/mcp"' } });
    const e = (await callMcp(MCP, "ping", {}, T, fakeMcp).catch((x) => x)) as { status: number; www: string };
    expect(e.status).toBe(401);
    const asked: string[] = [];
    const meta: typeof fetch = async (u, init) => {
      asked.push(`${init?.method ?? "GET"} ${String(u)}`);
      const url = String(u);
      if (url.endsWith("/oauth-protected-resource/mcp")) return Response.json({ authorization_servers: ["https://auth.example.com"], scopes_supported: ["read"] });
      if (url === "https://auth.example.com/.well-known/oauth-authorization-server") return Response.json({ authorization_endpoint: "https://auth.example.com/authorize", token_endpoint: "https://auth.example.com/token", registration_endpoint: "https://auth.example.com/register" });
      if (url.endsWith("/register")) return Response.json({ client_id: "c-123", ...JSON.parse(String(init!.body)) });
      return new Response("", { status: 404 });
    };
    expect(await mcpOAuth(MCP.base, e.www, "https://utopia.test/oauth", meta)).toEqual({ authorize: "https://auth.example.com/authorize", token: "https://auth.example.com/token", clientId: "c-123", scopes: ["read"], params: { resource: MCP.base } });
    expect(asked.at(-1)).toBe("POST https://auth.example.com/register");
  });
});

// --- Through the real relay: an MCP connector call forwarded by scripts/relay.mts /fwd. ---
describe("direction 1 — an MCP call through your relay (/fwd)", () => {
  const dir = mkdtempSync(join(tmpdir(), "mcp-relay-"));
  const real = globalThis.fetch;
  let url = "", server: { close(): void };
  // the relay and the fake server share this process: relay-bound calls are real, the rest answer as the MCP server
  const route = (async (u, init = {}) => (String(u).startsWith(url) ? real(u, init) : fakeMcp(u, init))) as typeof fetch;

  beforeAll(async () => {
    process.env.RELAY_DIR = dir;
    // @ts-expect-error tsx-only script path
    const { relay } = await import("../scripts/relay.mts");
    await new Promise<void>((r) => relay.listen(0, r));
    url = `http://127.0.0.1:${(relay.address() as { port: number }).port}`;
    server = relay;
    vi.stubGlobal("fetch", route); // the relay's own fetch to the service must hit the fake MCP server too
  });
  afterAll(() => (server.close(), vi.unstubAllGlobals()));

  it("forwards the tools/call to the MCP endpoint and streams the result back", async () => {
    reply = (m, p) => (m === "initialize" ? new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }), { headers: { "content-type": "application/json", "mcp-session-id": "via-relay" } }) : { structuredContent: { hits: (p as { name?: string }).name } });
    const got = await callMcp(MCP, "search", { q: "x" }, { token: "T" }, route, url);
    expect(got).toBe("search_docs"); // pick (structuredContent.hits) applied to the forwarded answer
    expect(seen[0].url).toBe("https://mcp.example.com/mcp"); // the relay reached the real endpoint, not /fwd
    expect(seen[0].headers["mcp-session-id"]).toBe("via-relay"); // the relay passed the session id back
    expect(readdirSync(dir).join()).not.toMatch(/fwd/); // the relay kept nothing
  });
});

// --- Direction 2: Utopia offered as an MCP server (packages/runner/mcp.ts). ---
const ACTIONS: Record<string, Action[]> = {
  notes: [{ app: "notes", appName: "Notes", icon: "📝", action: "add", name: "Add note", args: [{ name: "title", type: "text" }, { name: "pinned", type: "bool" }] }],
  secret: [{ app: "secret", appName: "Secret", action: "wipe", name: "Wipe", args: [] }],
};
const deps = (over: Partial<McpDeps> = {}): McpDeps => ({
  apps: () => [{ id: "notes", name: "Notes", icon: "📝" }, { id: "secret", name: "Secret" }],
  actions: (app) => (app ? ACTIONS[app] ?? [] : Object.values(ACTIONS).flat()),
  validate: (app, action, input) => (ACTIONS[app]?.some((a) => a.action === action) ? { ...input } : null),
  run: async (app, action) => ({ ok: true, text: `ran ${app}.${action}` }),
  read: (app) => ({ items: [`${app}-item`] }),
  allowed: (app) => app === "notes", // only Notes is opted in
  token: "sekret",
  ...over,
});

describe("direction 2 — Utopia as an MCP server", () => {
  it("initialize reports the protocol and server info", async () => {
    const r = (await makeMcpServer(deps()).rpc({ id: 1, method: "initialize", params: {} })) as { result: { protocolVersion: string; serverInfo: unknown } };
    expect(r.result.protocolVersion).toBe("2025-06-18");
    expect(r.result.serverInfo).toEqual({ name: "utopia", version: "1" });
  });

  it("tools/list offers list_apps, read_app and a tool per action of opted-in apps only", async () => {
    const r = (await makeMcpServer(deps()).rpc({ id: 2, method: "tools/list" })) as { result: { tools: { name: string }[] } };
    const names = r.result.tools.map((t) => t.name);
    expect(names).toContain("list_apps");
    expect(names).toContain("read_app");
    expect(names).toContain("notes.add");
    expect(names).not.toContain("secret.wipe"); // not opted in
    const add = r.result.tools.find((t) => t.name === "notes.add") as unknown as { inputSchema: { properties: Record<string, unknown> } };
    expect(add.inputSchema.properties).toEqual({ title: { type: "string" }, pinned: { type: "boolean" } });
  });

  it("list_apps and read_app read, gated by consent", async () => {
    const s = makeMcpServer(deps());
    const apps = (await s.rpc({ id: 3, method: "tools/call", params: { name: "list_apps" } })) as { result: { content: { text: string }[] } };
    const listed = JSON.parse(apps.result.content[0].text) as { id: string }[];
    expect(listed.map((a) => a.id)).toEqual(["notes"]); // Secret is hidden
    const read = (await s.rpc({ id: 4, method: "tools/call", params: { name: "read_app", arguments: { app: "secret" } } })) as { result: { isError?: boolean } };
    expect(read.result.isError).toBe(true); // not shared
  });

  it("publish puts an event only on an opted-in app's topic", async () => {
    const got: unknown[] = [], s = makeMcpServer(deps({ publish: (t, d) => void got.push([t, d]) }));
    const call = (topic: string) => s.rpc({ id: 9, method: "tools/call", params: { name: "publish", arguments: { topic, data: { n: 1 } } } }) as Promise<{ result: { isError?: boolean } }>;
    expect((await call("notes.pinged")).result.isError).toBeUndefined();
    expect((await call("secret.pinged")).result.isError).toBe(true);
    expect(got).toEqual([["notes.pinged", { n: 1 }]]);
  });

  it("tools/call runs a registered action; refuses one on an app not opted in or an unknown action", async () => {
    const ran: string[] = [];
    const s = makeMcpServer(deps({ run: async (app, action, event) => (ran.push(`${app}.${action}:${JSON.stringify(event)}`), { ok: true, text: "done" }) }));
    const ok = (await s.rpc({ id: 5, method: "tools/call", params: { name: "notes.add", arguments: { title: "Hi", junk: 1 } } })) as { result: { content: { text: string }[]; isError?: boolean } };
    expect(ok.result.isError).toBeUndefined();
    expect(ran).toEqual(['notes.add:{"title":"Hi","junk":1}']);
    const no = (await s.rpc({ id: 6, method: "tools/call", params: { name: "secret.wipe" } })) as { result: { isError?: boolean } };
    expect(no.result.isError).toBe(true);
    const gone = (await s.rpc({ id: 7, method: "tools/call", params: { name: "notes.nope" } })) as { result: { isError?: boolean } };
    expect(gone.result.isError).toBe(true);
  });

  it("an unknown method errors; a notification gets no reply", async () => {
    const s = makeMcpServer(deps());
    expect((await s.rpc({ id: 8, method: "frobnicate" })) as { error: { code: number } }).toMatchObject({ error: { code: -32601 } });
    expect(await s.rpc({ method: "notifications/initialized" })).toBeUndefined();
  });

  it("over HTTP: 401 without the token, a reply with it, 202 for a notification", async () => {
    const http = createServer((req, res) => void mcpListener(deps())(req, res));
    await new Promise<void>((r) => http.listen(0, r));
    const at = `http://127.0.0.1:${(http.address() as { port: number }).port}`;
    const post = (body: unknown, auth?: string) => fetch(at, { method: "POST", headers: { "content-type": "application/json", ...(auth && { authorization: auth }) }, body: JSON.stringify(body) });
    try {
      expect((await post({ id: 1, method: "tools/list" })).status).toBe(401);
      expect((await post({ id: 1, method: "tools/list" }, "Bearer wrong")).status).toBe(401);
      const ok = await post({ id: 1, method: "initialize" }, "Bearer sekret");
      expect(ok.status).toBe(200);
      expect((await ok.json()).result.protocolVersion).toBe("2025-06-18");
      expect((await post({ method: "notifications/initialized" }, "Bearer sekret")).status).toBe(202);
    } finally {
      http.close();
    }
  });
});
