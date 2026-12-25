// @no-shell
// TEST-WILD B8: the relay answers late, twice, in the wrong order, or not at all; its disk is full. Two devices over the real relay; the faults stand between A and it.
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { httpIo, space } from "@utopia/runtime/session/sync";
import { plain } from "@utopia/sync/syncStatus";
import { clock, device, mailbox, promises, settle, type Device, type S } from "./support/wildRounds";

type Send = () => Promise<Response>;
/** What happens to one request of A. `hits` counts how often it did something: a fault that never ran proves nothing. */
let fault: ((method: string, path: string, send: Send) => Promise<Response>) | null = null, hits = 0;
let base = "", asA = "", dir = "", spaces = 0, server: { close(): void };
const real = globalThis.fetch;
beforeAll(async () => {
  dir = process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-b8-"));
  process.env.RELAY_RATE = "100000";
  const { relay: r } = await import("../scripts/relay.mts" as string);
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  asA = `${base}/A`;
  server = r;
  globalThis.fetch = ((input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith(`${asA}/`)) return real(input, init);
    const to = base + url.slice(asA.length), send: Send = () => real(to, init);
    return fault ? fault((init?.method ?? "GET").toUpperCase(), new URL(to).pathname, send) : send();
  }) as typeof fetch;
});
afterAll(() => ((globalThis.fetch = real), server.close()));
beforeEach(() => { clock(); fault = null; hits = 0; });
afterEach(() => void vi.useRealTimers());

const row = (id: string, num: number) => ({ id, text: `[${id}]`, num });
const start = { order: ["n"], apps: { n: { name: "Lists", utopia: { id: "n" } } }, data: { n: { items: [row("one", 1), row("two", 2)] } } };
const add = (d: Device, id: string, num: number) => d.change((n) => n.items.push(row(id, num)));
const stored = (at: string): string => readdirSync(at, { withFileTypes: true }).map((f) => (f.isDirectory() ? stored(join(at, f.name)) : readFileSync(join(at, f.name), "utf8"))).join("\n");

/** A and B in step; then A deletes one row and adds one, not yet sent. A's relay address has an /A in it (taken off again before it is sent), so only its requests meet the fault. */
async function pair() {
  const id = space(`wild-b8-code-${++spaces}`).id, io = httpIo(base, id), ioA = httpIo(asA, id), a = device(start), b = device(start);
  await settle(io, [a, b]);
  a.change((n) => (n.items = n.items.filter((x: S) => x.id !== "two")));
  add(a, "three", 3);
  return { a, b, io, ioA };
}
/** A round that may fail: what it says must tell the person that nothing is lost. */
const tried = async (round: Promise<unknown>, says = /saved here/) => {
  const error = await round.then(() => null, (e: unknown) => e);
  if (error) expect(plain(error).msg).toMatch(says);
  return error;
};
/** The relay is well again: both meet, and the promises are checked. */
async function kept(x: Awaited<ReturnType<typeof pair>>, ids: string[], sum: number) {
  fault = null;
  await settle(x.io, [x.a, x.b]);
  promises([x.a, x.b], { ...mailbox(), blob: stored(dir) }, ids.map((id) => `[${id}]`), "after the fault");
  const items = x.b.lib.data.n.items as S[];
  expect(items.map((r) => r.id).sort(), "nothing lost, nothing back").toEqual([...ids].sort());
  expect(items.reduce((s, r) => s + r.num, 0), "the sum").toBe(sum);
  for (const d of [x.a, x.b]) expect(d.clashes()).toEqual([]);
}
const gate = () => { let open!: () => void, shut!: (e: Error) => void; const wait = new Promise<void>((ok, no) => { open = ok; shut = no; }); return { wait, open, shut }; };

describe("B8: a relay that misbehaves", () => {
  it("late: the answer to A's write comes after B has synced", async () => {
    const x = await pair(), held = gate(), reached = gate();
    fault = async (method, _path, send) => { const r = await send(); if (method === "PUT" && !hits++) { reached.open(); await held.wait; } return r; };
    const round = tried(x.a.sync(x.ioA));
    await reached.wait;
    await x.b.sync(x.io); add(x.b, "four", 4); await x.b.sync(x.io);
    held.open();
    await round;
    expect(hits).toBeGreaterThan(0);
    add(x.a, "five", 5);
    await kept(x, ["one", "three", "four", "five"], 13);
  }, 60_000);

  it("twice: every write of A reaches the relay twice and A hears the second answer", async () => {
    const x = await pair();
    fault = async (method, _path, send) => { if (method !== "PUT") return send(); hits++; await send(); return send(); };
    await tried(x.a.sync(x.ioA));
    add(x.a, "five", 5);
    await tried(x.a.sync(x.ioA));
    expect(hits).toBeGreaterThan(0);
    add(x.b, "four", 4);
    await kept(x, ["one", "three", "four", "five"], 13);
  }, 60_000);

  it("wrong order: A is handed an answer the relay gave earlier, after newer ones", async () => {
    const x = await pair(), earlier = new Map<string, Response>();
    fault = async (method, path, send) => { const r = await send(); if (method === "GET" && !earlier.has(path)) earlier.set(path, r.clone()); return r; };
    await x.a.sync(x.ioA);
    add(x.b, "four", 4); await x.b.sync(x.io);
    await x.a.sync(x.ioA);
    add(x.a, "five", 5);
    fault = async (method, path, send) => { const old = method === "GET" ? earlier.get(path) : undefined; if (!old) return send(); hits++; return old.clone(); };
    // an older copy is refused on purpose, and says so instead of "saved here"; kept() below proves nothing was lost
    expect(await tried(x.a.sync(x.ioA), /relay sent an older copy/), "refused").not.toBeNull();
    expect(hits).toBeGreaterThan(0);
    await kept(x, ["one", "three", "four", "five"], 13);
  }, 60_000);

  it.each([["the write never gets there", false], ["the relay takes the write and never answers", true]] as const)("not at all: %s; A goes on typing", async (_, taken) => {
    const x = await pair(), held = gate(), reached = gate();
    fault = async (method, _path, send) => { if (method !== "PUT") return send(); hits++; if (taken) await send(); reached.open(); await held.wait; return send(); };
    const round = tried(x.a.sync(x.ioA));
    await reached.wait;
    add(x.a, "five", 5);
    held.shut(new TypeError("fetch failed")); // the connection gives up
    expect(await round, "the round says it failed").not.toBeNull();
    add(x.b, "four", 4);
    await kept(x, ["one", "three", "four", "five"], 13);
  }, 60_000);

  it("full: the relay's disk takes no write; A says so plainly, keeps everything, and sends it when there is room", async () => {
    const x = await pair(), full = "this relay's storage is full";
    fault = async (method, _path, send) => (method === "PUT" ? (hits++, new Response(JSON.stringify({ error: full }), { status: 507, headers: { "content-type": "application/json", "x-relay-error": full } })) : send()); // as scripts/relay.mts answers
    expect(await tried(x.a.sync(x.ioA)), "the round says it failed").not.toBeNull();
    add(x.a, "five", 5);
    expect(await tried(x.a.sync(x.ioA))).not.toBeNull();
    expect((x.a.lib.data.n.items as S[]).map((r) => r.id).sort()).toEqual(["five", "one", "three"]);
    expect(hits).toBeGreaterThan(0);
    add(x.b, "four", 4);
    await kept(x, ["one", "three", "four", "five"], 13);
  }, 60_000);
});
