// @no-shell
// A body that stops arriving ends (an idle limit, never a total one), and an oversize connector answer is given up while it arrives. Localhost only.
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { net, netFetch } from "@utopia/net/fetch";
import { callConnector, type Connector } from "@utopia/runtime/connector";

let base = "", was = { ...net }, sent = 0;
const open = new Set<ServerResponse>();
const server = createServer((req, res) => {
  open.add(res);
  res.on("close", () => open.delete(res));
  res.writeHead(200, { "content-type": req.url === "/events" ? "text/event-stream" : "application/json" });
  if (req.url === "/slow") {
    let n = 0;
    const t = setInterval(() => (++n < 8 ? res.write("x") : (clearInterval(t), res.end("x"))), 200);
    res.on("close", () => clearInterval(t));
  } else if (req.url === "/huge") {
    const mb = Buffer.alloc(1 << 20, "x");
    const more = () => { while (sent < 200 && !res.destroyed) { sent++; if (!res.write(mb)) return void res.once("drain", more); } res.end(); };
    more();
  } else res.write('{"half":'); // headers and part of the body, then silence
});
beforeAll(async () => { await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
afterAll(() => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }));
beforeEach(() => { was = { ...net }; Object.assign(net, { retries: 0, idleMs: 1000, streamIdleMs: 1000 }); });
afterEach(() => { Object.assign(net, was); open.forEach((r) => r.destroy()); });

const get = (path: string, init?: RequestInit) => netFetch("t")(`${base}${path}`, init);

describe("the body is under a limit too", () => {
  it.each(["/json", "/events"])("a body that stops ends the read: %s", async (path) => {
    const r = await get(path);
    await expect(r.text()).rejects.toThrow(/took too long/);
  });
  it("a slow but steady body outlives the idle limit", async () => {
    const t0 = Date.now(), r = await get("/slow");
    expect(await r.text()).toBe("x".repeat(8));
    expect(Date.now() - t0).toBeGreaterThan(net.idleMs);
  });
  it("the caller can still cancel once the headers are in", async () => {
    Object.assign(net, { idleMs: 60_000 });
    const stop = new AbortController(), r = await get("/json", { signal: stop.signal });
    setTimeout(() => stop.abort(), 50);
    await expect(r.text()).rejects.toThrow();
  });
});

describe("a connector's answer", () => {
  const c: Connector = { id: "s", name: "Shelf", base: "ask", auth: { type: "none" }, ops: { json: { path: "/json" }, huge: { path: "/huge" }, file: { path: "/huge", as: "bytes" } as never } };
  it("that stalls fails the call", async () => {
    await expect(callConnector(c, "json", {}, { base })).rejects.toThrow(/broke off/);
  });
  it.each(["huge", "file"])("past 25 MB is refused while it arrives: %s", async (op) => {
    sent = 0;
    await expect(callConnector(c, op, {}, { base })).rejects.toThrow(/too big/);
    expect(sent).toBeLessThan(80);
  });
});
