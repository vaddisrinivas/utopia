// What a network fault may and may not do: a share's read with a bad status, a lost AI reply, a cut-off job, the words a failure gets, a web page where the tool index should be.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { client, ask } from "@utopia/ai/ai";
import { UNSURE } from "@utopia/net/fetch";
import { makeQueue } from "@utopia/runner/queue";
import { close, newShare } from "@utopia/runtime/session/shared";
import { setToolBase, toolIndex } from "@utopia/runtime/toolload";
import { plain } from "@utopia/sync/syncStatus";
import { howToFix } from "@utopia/util/failure";

it.each(["Failed to fetch", "Network request failed", "Load failed"])("an AI request on a device that says it is offline didn't run; where it can't say, both are told: %s", async (msg) => {
  let n = 0;
  vi.stubGlobal("localStorage", { getItem: () => null }); vi.stubGlobal("fetch", async () => { n++; throw new TypeError(msg); });
  const said = async (onLine?: boolean) => { vi.stubGlobal("navigator", { onLine }); return ask(client("sk-x")!, "hi").then(() => "", (e: Error) => howToFix(e, true)); };
  expect(await said(false)).toMatch(/^Can't connect\..*Nothing was lost\.$/);
  expect(await said()).toBe(`No internet connection. (${UNSURE})`);
  expect(n).toBe(2); // each asked once
});
afterEach(() => vi.unstubAllGlobals());

it("NET-15: a share whose relay refuses the read is not taken for an empty one", async () => {
  const methods: string[] = [];
  vi.stubGlobal("fetch", async (_u: string, init?: RequestInit) => (methods.push(init?.method ?? "GET"), new Response(JSON.stringify({ error: "slow down" }), { status: 429 })));
  await expect(close(newShare("http://127.0.0.1:1", "todo"))).rejects.toThrow(/429/);
  expect(methods).not.toContain("PUT");
});

describe("NETWAIT-aiRetry: an AI request is sent again only when it surely did not run", () => {
  const tries = async (answer: () => Promise<unknown>) => {
    let n = 0;
    vi.stubGlobal("fetch", async () => (n++, answer()));
    vi.stubGlobal("localStorage", { getItem: () => null }); // ask() looks up which server is set, to see whether it is allowed here
    const error = await ask(client("sk-x")!, "hi").then(() => "", (e: Error) => e.message);
    return { n, error };
  };
  const status = (s: number) => async () => ({ ok: false, status: s, json: async () => ({ error: { message: `said ${s}` } }) });
  it("a server error or a lost reply: once, and it says it may have run", async () => {
    for (const a of [status(500), status(503), async () => { throw new TypeError("Failed to fetch"); }]) {
      const r = await tries(a);
      expect(r.n).toBe(1);
      expect(r.error).toContain(UNSURE);
    }
  });
  it("asked to wait, or refused before it left: three times", async () => {
    for (const a of [status(429), status(529), async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }); }]) expect((await tries(a)).n).toBe(3);
  }, 30_000);
  it("one that arrived is not paid for twice: passed on (302, 307) to an address that refuses, or its answer lost", async () => {
    const listen = async (s: Server) => { await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok)); return `http://127.0.0.1:${(s.address() as AddressInfo).port}`; };
    const shut = createServer(), down = await listen(shut); await new Promise((ok) => shut.close(ok));
    let how = "", n = 0;
    const s = createServer((q, r) => { n++; q.resume().on("end", () => { if (how === "cut") q.socket.destroy(); else if (how === "half") { r.writeHead(200, { "content-type": "application/json", "content-length": "99" }); r.write('{"choices":'); setTimeout(() => q.socket.destroy(), 20); } else r.writeHead(Number(how), { location: `${down}/v1` }).end(); }); }), base = await listen(s);
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (u: string, i?: RequestInit) => real(u.startsWith("https:") ? `${base}/v1` : u, i)); vi.stubGlobal("localStorage", { getItem: () => null });
    try {
      for (how of ["302", "307", "cut", "half"]) {
        n = 0;
        const said = await ask(client("sk-x")!, "hi").then(() => "", (e: Error) => e.message);
        expect.soft(n, how).toBe(1);
        expect.soft(said.split(UNSURE), how).toHaveLength(2); // said, and once
      }
    } finally { s.close(); }
  }, 60_000);
});

const queue = (exec: () => Promise<{ ok: boolean; text: string }>) => {
  const mem = new Map<string, string>(), make = () => makeQueue({ store: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) }, waits: [1], backoff: [0], exec, roots: () => [], warn: () => undefined });
  make().accept({ idempotencykey: "k", source: "d", data: { cap: "web.post", args: {} } } as never);
  return make;
};

it("NETWAIT-jobResume: a job cut off mid-run waits for the person, it is not sent again", async () => {
  let n = 0;
  const q = queue(() => (n++ ? Promise.resolve({ ok: true, text: "sent again" }) : new Promise<never>(() => undefined)));
  void q().drain();
  await new Promise((r) => setTimeout(r, 5));
  await q().drain(); // the next start
  expect(n).toBe(1);
  expect(q().dead()[0].error).toContain(UNSURE);
});

it("NETWAIT-uncertain: a send with a lost reply is one run, whoever sent it", async () => {
  for (const text of ["Failed to fetch", "The network took too long to answer", "read ECONNRESET"]) {
    let n = 0;
    const q = queue(async () => (n++, { ok: false, text }));
    for (let i = 0; i < 6; i++) await q().drain();
    expect([text, n]).toEqual([text, 1]);
    expect(q().dead()[0].error).toContain(UNSURE);
  }
});

it("AUDIT285-14: only a size limit reads as the relay's size limit", () => {
  for (const m of ["You hit a rate limit", "Daily limit of 20 rooms reached", "The time limit passed"]) expect([m, plain(m).why]).not.toEqual([m, "limit"]);
  expect(plain("You hit a rate limit").why).toBe("pause");
  for (const m of ["Sync relay said 413", "Your synced data (9.0 MB) is over this relay's 8 MB limit", "Your synced data is over this relay's size limit", "payload too large"]) expect([m, plain(m).why]).toEqual([m, "limit"]);
});

it("AUDIT285-17: only a network failure reads as no internet", () => {
  for (const m of ["The printer is offline", "The lock timed out", "The game took too long to load"]) expect(howToFix(new Error(m))).toBe(m);
  for (const m of ["Failed to fetch", "The network took too long to answer", "The Internet connection appears to be offline.", "connect ETIMEDOUT 10.0.0.1", "signal timed out", "The request timed out."]) expect([m, howToFix(new Error(m))]).toEqual([m, expect.stringMatching(/Check your internet/)]);
});

it("NET-16: a web page where the tool index should be is refused, and does not replace the kept copy", async () => {
  setToolBase("http://tools.test");
  vi.stubGlobal("fetch", async () => new Response("<!doctype html><p>Sign in to this Wi-Fi", { status: 200, headers: { "content-type": "text/html" } }));
  await expect(toolIndex(true)).rejects.toThrow(/Couldn't get the tools/);
});

it("FIRSTRUN-offline: getting a pack offline says to check the connection, not the browser's words", async () => {
  const { getPack } = await import("@utopia/native/discover");
  vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); });
  const g = await getPack({ id: "p", name: "P", folder: "P", apps: ["notes"], rules: [] } as never, [{ name: "Notes", description: "", utopia: { v: 1, id: "notes" }, url: "/x.utopia.json" } as never]);
  expect(g.skipped.join(" ")).toMatch(/Check your internet/);
  expect(g.skipped.join(" ")).not.toMatch(/Failed to fetch/);
});
