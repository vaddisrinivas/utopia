// @no-shell
// A call that may have reached the service is never repeated on its own: one send, and the run says so. Localhost only.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { UNSURE } from "@utopia/net/fetch";
import { callConnector, mcpForget, type Connector } from "@utopia/runtime/connector";
import { retry } from "@utopia/runner/trace";

let base = "", status = 502, after: Record<string, string> = {}, fails = 99, hits: string[] = [];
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
    res.end(JSON.stringify(m.method ? { jsonrpc: "2.0", id: m.id, result: { content: [] } } : {}));
  });
});
beforeAll(async () => { await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
afterAll(() => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }));
beforeEach(() => { status = 502; after = {}; fails = 99; hits = []; mcpForget(); });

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
