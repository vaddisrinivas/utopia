// @no-shell
// A call that may have reached the service is never repeated on its own: one send, and the run says so. Localhost only.
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { UNSURE, unsent } from "@utopia/net/fetch";
import { callConnector, mcpForget, type Connector } from "@utopia/runtime/connector";
import { retry } from "@utopia/runner/trace";

let base = "", status = 502, after: Record<string, string> = {}, fails = 99, hits: string[] = [], says: unknown;
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d)).on("end", () => {
    const m = body.startsWith("{") ? (JSON.parse(body) as { id?: number; method?: string; params?: { name?: string } }) : {};
    if (req.url === "/mcp" && m.method !== "tools/call") {
      res.writeHead(m.id === undefined ? 202 : 200, { "content-type": "application/json" });
      return void res.end(m.id === undefined ? "" : JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "s", version: "1" } } }));
    }
    hits.push(`${req.method} ${m.params?.name ?? req.url}`); // the service did its work, then answers
    const bad = hits.length <= fails;
    res.writeHead(bad ? status : 200, { "content-type": "application/json", ...(bad ? after : {}) });
    res.end(JSON.stringify(m.method ? { jsonrpc: "2.0", id: m.id, result: (says ?? { content: [] }) as object } : says ?? {}));
  });
});
beforeAll(async () => { await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
afterAll(() => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }));
beforeEach(() => { status = 502; after = {}; fails = 99; hits = []; says = undefined; mcpForget(); });

const c: Connector = { id: "s", name: "Shelf", base: "ask", auth: { type: "none" }, retry: { max: 3, base: 1 }, ops: {
  send: { method: "POST", path: "/send", body: "{m}" }, find: { method: "POST", path: "/find", body: "{m}", ro: true }, list: { path: "/list" }, put: { method: "PUT", path: "/put", body: "{m}" },
} };
/** As a workflow step calls it: the step's own retry around the connector's. */
const step = (op: string, via = c) => retry(() => callConnector(via, op, { m: "hi" }, { base }), [1, 1]);

describe("a send that may have arrived", () => {
  it.each([500, 502, 503, 504])("is made once when the service acts and then answers %i, and says so", async (s) => {
    status = s;
    await expect(step("send")).rejects.toThrow(UNSURE);
    expect(hits).toHaveLength(1);
  });
  it.each([500, 502])("is made once when the %i answer tells of a refused connection behind the service", async (s) => {
    status = s; says = { message: "connect ECONNREFUSED 10.0.0.5:5432" };
    await expect(step("send")).rejects.toThrow(/ECONNREFUSED.*wasn't sent again/);
    expect(hits).toHaveLength(1);
    await expect(retry(async () => { hits.push("app"); throw new Error(`Shelf said 500: ECONNREFUSED: ${UNSURE}`); }, [1, 1])).rejects.toThrow(UNSURE); // as an app's action passes it on: text only
    expect(hits).toHaveLength(2);
  });
  it("is made once when a tool on an MCP server fails with such a text", async () => {
    fails = 0; says = { isError: true, content: [{ type: "text", text: "getaddrinfo ENOTFOUND db" }] };
    const via: Connector = { id: "m", name: "M", transport: "mcp", base: `${base}/mcp`, auth: { type: "none" }, ops: { send: { tool: "send" } } };
    await expect(step("send", via)).rejects.toThrow(/ENOTFOUND/);
    expect(hits).toHaveLength(1);
  });
  it("is made once when the answer never comes", async () => {
    let n = 0;
    const lost = (async () => { n++; throw new TypeError("fetch failed"); }) as typeof fetch;
    await expect(retry(() => callConnector(c, "send", { m: "hi" }, { base }, lost), [1, 1])).rejects.toThrow(UNSURE);
    expect(n).toBe(1);
  });
  it("a refused connection never left, so it is tried again and isn't called unsure", async () => {
    let n = 0;
    const none = (async () => { n++; throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }); }) as typeof fetch;
    const e = await retry(() => callConnector(c, "send", { m: "hi" }, { base }, none), [1, 1]).catch((x: Error) => x.message);
    expect(e).not.toContain(UNSURE);
    expect(n).toBe(3);
  });
  it.each([[429, {}], [503, { "retry-after": "0" }]])("%i says it was not processed: tried again", async (s, h) => {
    status = s; after = h as Record<string, string>; fails = 1;
    await step("send");
    expect(hits).toHaveLength(2);
  });
  it.each(["find", "list", "put"])("a read or an idempotent method keeps the connector's tries, not multiplied: %s", async (op) => {
    await expect(step(op)).rejects.toThrow(/502/);
    expect(hits).toHaveLength(4);
  });
  it("an MCP tool that isn't read-only is called once", async () => {
    const m: Connector = { id: "m", name: "Tools", base: "ask", transport: "mcp", auth: { type: "none" }, retry: { max: 3, base: 1 }, ops: { send: { tool: "send" } } };
    const at = `${base}/mcp`;
    await expect(retry(() => callConnector(m, "send", {}, { base: at }), [1, 1])).rejects.toThrow(UNSURE);
    expect(hits).toEqual(["POST send"]);
  });
});

it("a send that is redirected goes on as fetch itself would take it", async () => {
  const seen: unknown[] = [], listen = async (s: ReturnType<typeof createServer>) => { await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok)); return `http://127.0.0.1:${(s.address() as AddressInfo).port}`; };
  const end = createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)).on("end", () => { seen.push([q.method, b, q.headers["content-type"], q.headers.authorization, q.headers["x-own"]]); r.writeHead(200, { "content-type": "application/json" }).end("{}"); }); }), to = await listen(end);
  const way = createServer((q, r) => { const [, code, near] = q.url!.split("/"); if (code === "end") return void end.emit("request", q, r); q.resume(); r.writeHead(Number(code), { location: near ? "/end" : `${to}/end` }).end(); }), from = await listen(way);
  try {
    for (const method of ["POST", "PATCH", "PUT", "DELETE"] as const) for (const code of [301, 302, 303, 307, 308]) for (const near of ["", "/near"]) {
      seen.length = 0;
      await fetch(`${from}/${code}${near}`, { method, headers: { accept: "application/json", "x-own": "1", "content-type": "application/json", authorization: "Bearer t" }, body: '{"a":1}' });
      await callConnector({ id: "s", name: "S", base: from, headers: { "x-own": "1" }, auth: { type: "bearer" }, ops: { go: { name: "go", method, path: `/${code}${near}`, body: { a: 1 } } } } as Connector, "go", {}, { token: "t" }, fetch);
      expect.soft(seen, `${method} ${code}${near}`).toHaveLength(2);
      expect.soft(seen[1], `${method} ${code}${near}`).toEqual(seen[0]);
    }
  } finally { end.close(); way.close(); }
});

it("where fetch can't show a redirect (a browser, the phone app) only our own refusal counts as not sent, and fetch follows by itself", async () => {
  vi.stubGlobal("process", { ...process, versions: {} }); vi.resetModules();
  try {
    const { callConnector: call } = await import("@utopia/runtime/connector"), how: unknown[] = [];
    const go = (e: Error, method = "POST") => call({ id: "s", name: "S", base: "https://s.example", auth: { type: "none" }, ops: { go: { name: "go", method, path: "/a", body: {} } } } as Connector, "go", {}, {}, (async (_u: string, i: RequestInit) => { how.push(i.redirect); throw e; }) as typeof fetch).catch((x: Error & { unsent?: boolean }) => x);
    for (const m of ["POST", "PUT"]) {
      const e = await go(Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }), m) as Error & { unsent?: boolean };
      expect(e.message.split(UNSURE), m).toHaveLength(2); expect(e.unsent).toBeUndefined();
      expect(await go(Object.assign(new Error("doesn't allow reaching s.example"), { unsent: true }), m)).toMatchObject({ unsent: true });
    }
    expect(how).toEqual([undefined, undefined, undefined, undefined]);
  } finally { vi.unstubAllGlobals(); vi.resetModules(); }
});

it.each(["EHOSTUNREACH", "ENETUNREACH"])("%s on an open connection, after the send arrived: made once; while connecting it never left", async (code) => {
  let line: { destroy(e: Error): void } | undefined, n = 0;
  const open = (m: unknown) => { line = (m as { socket: typeof line }).socket; }, s = createServer((q) => { n++; q.resume().on("end", () => line!.destroy(Object.assign(new Error(`read ${code}`), { code, syscall: "read" }))); }); // the route goes away: what the system then says of the open connection
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok)); subscribe("undici:client:connected", open);
  try {
    await expect(retry(() => callConnector(c, "send", { m: "hi" }, { base: `http://127.0.0.1:${(s.address() as AddressInfo).port}` }), [1, 1])).rejects.toThrow(UNSURE);
    expect(n).toBe(1);
  } finally { unsubscribe("undici:client:connected", open); s.close(); }
  const failed = (cause: object) => unsent(Object.assign(new TypeError("fetch failed"), { cause: { code, ...cause } }));
  expect([failed({ syscall: "connect" }), failed({ syscall: "getaddrinfo" }), failed({ errors: [{ syscall: "connect" }, { syscall: "connect" }] }), failed({ syscall: "write" }), failed({})]).toEqual([true, true, true, false, false]);
});
