// @no-shell
// The relay's HTTP protocol, route by route, over real HTTP (scripts/relay.mts). Pins the status codes and bodies that devices
// rely on, so the relay can change underneath without the devices noticing. Runs against whatever relay.mts serves.
import { createHash } from "node:crypto";
import { parse } from "yaml";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "relay-proto-"));
process.env.RELAY_DIR = dir;
process.env.RELAY_PUB = "on";
process.env.RELAY_FWD = "on";
process.env.RELAY_MAX_SIGNAL_BYTES = "100000";
// @ts-expect-error tsx-only script path
const { relay, routes } = await import("../scripts/relay.mts");

const SPACE = "a".repeat(32), SPACE2 = "b".repeat(32), PAGE = "c".repeat(32);
// locks are sha256 of the owner's key; the relay never sees the key itself
const KEY = "owner-key", KEY2 = "other-key";
const lock = (k: string) => createHash("sha256").update(k).digest("hex");
const LOCK = lock(KEY), LOCK2 = lock(KEY2);
let base = "";
beforeAll(async () => {
  await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(relay.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => relay.close(() => r())));

const call = (path: string, init: RequestInit = {}) => fetch(base + path, init);
const json = async (r: Response) => ({ status: r.status, body: await r.json().catch(() => null) });
const put = (path: string, body: unknown) => call(path, { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

describe("/s/<space>: encrypted sync blob", () => {
  it("GET an unknown space is rev 0", async () => {
    expect(await json(await call(`/s/${SPACE}`))).toEqual({ status: 200, body: { rev: 0 } });
  });
  it("PUT with the right rev stores it and bumps the rev", async () => {
    expect(await json(await put(`/s/${SPACE}`, { rev: 0, blob: "abcdef01" }))).toEqual({ status: 200, body: { rev: 1 } });
    expect(await json(await call(`/s/${SPACE}`))).toEqual({ status: 200, body: { rev: 1, blob: "abcdef01", size: 8, limit: 8 << 20 } }); // size and limit let a device warn before a write is refused
    expect(JSON.parse(readFileSync(join(dir, `${SPACE}.json`), "utf8"))).toEqual({ rev: 1, blob: "abcdef01" });
  });
  it("PUT with a stale rev is 409 and returns the current state to merge", async () => {
    expect(await json(await put(`/s/${SPACE}`, { rev: 0, blob: "ff" }))).toEqual({ status: 409, body: { rev: 1, blob: "abcdef01" } });
  });
  it("PUT with a non-hex blob is 400 blob; bad JSON is 400 json", async () => {
    expect(await json(await put(`/s/${SPACE}`, { rev: 1, blob: "xyz" }))).toEqual({ status: 400, body: { error: "blob" } });
    expect(await json(await put(`/s/${SPACE}`, { rev: 1 }))).toEqual({ status: 400, body: { error: "blob" } });
    expect(await json(await call(`/s/${SPACE}`, { method: "PUT", body: "{nope" }))).toEqual({ status: 400, body: { error: "json" } });
  });
  it("a delta is appended after the snapshot; ?since= gives what a device lacks; a snapshot replaces the deltas", async () => {
    const id = "d".repeat(32);
    expect((await json(await put(`/s/${id}`, { rev: 0, blob: "aa", delta: true }))).body).toEqual({ error: "compact" }); // nothing to append to yet
    await put(`/s/${id}`, { rev: 0, blob: "a1" });
    expect(await json(await put(`/s/${id}`, { rev: 1, blob: "b2", delta: true }))).toEqual({ status: 200, body: { rev: 2 } });
    await put(`/s/${id}`, { rev: 2, blob: "b3", delta: true });
    const lim = 8 << 20;
    expect((await json(await call(`/s/${id}?since=0`))).body).toEqual({ rev: 3, snap: { rev: 1, blob: "a1" }, deltas: [{ rev: 2, blob: "b2" }, { rev: 3, blob: "b3" }], size: 2, limit: lim, n: 2, bytes: 4 });
    expect((await json(await call(`/s/${id}?since=2`))).body).toEqual({ rev: 3, deltas: [{ rev: 3, blob: "b3" }], size: 2, limit: lim, n: 2, bytes: 4 });
    expect((await json(await call(`/s/${id}?since=3`))).body).toMatchObject({ rev: 3, deltas: [] });
    expect((await json(await call(`/s/${id}`))).body).toEqual({ rev: 3, blob: "b3", size: 2, limit: lim }); // without since: the newest blob, as before
    expect((await json(await put(`/s/${id}`, { rev: 1, blob: "cc", delta: true }))).status).toBe(409);
    await put(`/s/${id}`, { rev: 3, blob: "a4" });
    expect((await json(await call(`/s/${id}?since=0`))).body).toMatchObject({ rev: 4, snap: { rev: 4, blob: "a4" }, deltas: [] });
    expect((await json(await call(`/s/${id}?since=2`))).body).toMatchObject({ snap: { rev: 4 } }); // behind the snapshot: it comes too
    expect((await json(await call(`/s/${SPACE2}?since=0`))).body).toEqual({ rev: 0 });
  });
  it("a delta over the cap (or the 200th) is 413 compact", async () => {
    const id = "e".repeat(32);
    await put(`/s/${id}`, { rev: 0, blob: "a1" });
    for (let i = 1; i <= 200; i++) await put(`/s/${id}`, { rev: i, blob: "bb", delta: true });
    expect(await json(await put(`/s/${id}`, { rev: 201, blob: "bb", delta: true }))).toEqual({ status: 413, body: { error: "compact" } });
    expect((await json(await put(`/s/${id}`, { rev: 201, blob: "cc" }))).status).toBe(200); // a snapshot is always taken
  });
  it("other methods are 405 method; a bad id is 404 not found; OPTIONS is 204 with CORS", async () => {
    expect(await json(await call(`/s/${SPACE}`, { method: "POST" }))).toEqual({ status: 405, body: { error: "method" } });
    expect(await json(await call(`/s/nothex`))).toEqual({ status: 404, body: { error: "not found" } });
    const o = await call(`/s/${SPACE}`, { method: "OPTIONS" });
    expect(o.status).toBe(204);
    expect(o.headers.get("access-control-allow-origin")).toBe("*");
    expect(o.headers.get("access-control-allow-methods")).toContain("PUT");
    expect(o.headers.get("access-control-allow-headers")).toContain("content-type");
  });
  it("a body over 8 MB is cut off and nothing is stored", async () => {
    const big = "a".repeat((8 << 20) + 10);
    const r = await call(`/s/${SPACE2}`, { method: "PUT", body: JSON.stringify({ rev: 0, blob: big }) }).catch(() => null);
    expect(r?.status === 200).toBeFalsy();
    expect(await json(await call(`/s/${SPACE2}`))).toEqual({ status: 200, body: { rev: 0 } });
  });
  it("answers JSON with a 404 for unknown paths", async () => {
    expect(await json(await call(`/nope`))).toEqual({ status: 404, body: { error: "not found" } });
  });
});

describe("/hook/<id>: webhook queue", () => {
  const H = "d".repeat(64);
  it("PUT registers with a valid lock; bad lock is 400; a different lock later is 409", async () => {
    expect(await json(await put(`/hook/${H}`, { lock: "zz" }))).toEqual({ status: 400, body: { error: "lock" } });
    expect(await json(await put(`/hook/${H}`, { lock: LOCK }))).toEqual({ status: 200, body: { ok: true } });
    expect(await json(await put(`/hook/${H}`, { lock: LOCK2 }))).toEqual({ status: 409, body: { error: "taken" } });
  });
  it("POST to an unknown hook is 404; a GET without the key is 403; wrong method is 405", async () => {
    expect((await json(await call(`/hook/${"e".repeat(64)}`, { method: "POST", body: "x" }))).status).toBe(404);
    expect(await json(await call(`/hook/${H}`))).toEqual({ status: 403, body: { error: "key" } });
    expect(await json(await call(`/hook/${H}`, { method: "PATCH" }))).toEqual({ status: 405, body: { error: "method" } });
  });
  it("POST queues (202); GET with the key drains it and empties the queue", async () => {
    expect(await json(await call(`/hook/${H}`, { method: "POST", body: "hello" }))).toEqual({ status: 202, body: { ok: true } });
    expect(await json(await call(`/hook/${H}`, { headers: { "x-hook-key": KEY2 } }))).toEqual({ status: 403, body: { error: "key" } });
    const got = await json(await call(`/hook/${H}`, { headers: { "x-hook-key": KEY } }));
    expect(got.status).toBe(200);
    expect((got.body as { items: unknown[] }).items).toHaveLength(1);
    expect(await json(await call(`/hook/${H}`, { headers: { "x-hook-key": KEY } }))).toEqual({ status: 200, body: { items: [] } });
  });
  it("a body over 16 KB is 413 too big", async () => {
    expect(await json(await call(`/hook/${H}`, { method: "POST", body: "x".repeat(16_385) }))).toEqual({ status: 413, body: { error: "too big" } });
  });
  it("OPTIONS is 204 with CORS", async () => {
    const o = await call(`/hook/${H}`, { method: "OPTIONS" });
    expect(o.status).toBe(204);
    expect(o.headers.get("access-control-allow-headers")).toContain("x-hook-key");
  });
});

describe("/fwd: connector call passed on", () => {
  it("GET is 405; a non-call is 400 'not a call'; a refused url is 403 with the reason", async () => {
    const g = await call(`/fwd`);
    expect(g.status).toBe(405);
    const bad = await call(`/fwd`, { method: "POST", body: "{nope" });
    expect(bad.status).toBe(400);
    expect(bad.headers.get("x-relay-error")).toBe("not a call");
    const refused = await call(`/fwd`, { method: "POST", body: JSON.stringify({ url: "http://example.com/x", base: "https://example.com" }) });
    expect(refused.status).toBe(403);
    expect(refused.headers.get("x-relay-error")).toBe("https only");
  });
  it("OPTIONS is 204 with CORS, exposing the MCP headers", async () => {
    const o = await call(`/fwd`, { method: "OPTIONS" });
    expect(o.status).toBe(204);
    expect(o.headers.get("access-control-expose-headers")).toContain("mcp-session-id");
  });
});

it("a browser page can read the date of an answer: a device tells by it that its own clock is wrong", async () => {
  const r = await call(`/fwd`, { method: "POST", body: "{nope", headers: { origin: "https://page.example" } });
  expect([r.headers.get("access-control-expose-headers")?.split(",").map((x) => x.trim()).includes("date"), Math.abs(Date.parse(r.headers.get("date") ?? "") - Date.now()) < 60_000]).toEqual([true, true]);
});

describe("/p/<id>: published lists", () => {
  const list = { title: "Shelf", updated: Date.UTC(2026, 0, 2), fields: { name: "text" }, items: [{ id: "1", name: "Dune" }], formats: { json: true, rss: true } };
  it("PUT validates lock and payload", async () => {
    expect(await json(await put(`/p/${PAGE}`, { lock: "x", pub: list }))).toEqual({ status: 400, body: { error: "lock" } });
    expect(await json(await put(`/p/${PAGE}`, { lock: LOCK, pub: { title: 1 } }))).toEqual({ status: 400, body: { error: "payload" } });
    const raw = await call(`/p/${PAGE}`, { method: "PUT", body: "{nope" });
    expect(raw.status).toBe(400);
    expect(raw.headers.get("x-relay-error")).toBe("not json");
  });
  it("PUT stores; GET serves an enabled format; a format that is off is 404", async () => {
    expect(await json(await put(`/p/${PAGE}`, { lock: LOCK, pub: list }))).toEqual({ status: 200, body: { ok: true } });
    const j = await call(`/p/${PAGE}.json`);
    expect(j.status).toBe(200);
    expect(j.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(j.headers.get("last-modified")).toBe(new Date(list.updated).toUTCString());
    expect(JSON.parse(await j.text())).toMatchObject({ title: "Shelf", items: [{ id: "1", name: "Dune" }] });
    const rss = await call(`/p/${PAGE}.rss`);
    expect(rss.headers.get("content-type")).toBe("application/rss+xml; charset=utf-8");
    expect((await call(`/p/${PAGE}.ics`)).status).toBe(404); // not an event list
    expect((await call(`/p/${"f".repeat(32)}`)).status).toBe(404);
  });
  it("a different lock on the same id is 409", async () => {
    expect(await json(await put(`/p/${PAGE}`, { lock: LOCK2, pub: list }))).toEqual({ status: 409, body: { error: "taken" } });
  });
  it("DELETE needs the key; then 404 once gone", async () => {
    expect(await json(await call(`/p/${PAGE}`, { method: "DELETE" }))).toEqual({ status: 403, body: { error: "key" } });
    expect(await json(await call(`/p/${PAGE}`, { method: "DELETE", headers: { "x-pub-key": KEY2 } }))).toEqual({ status: 403, body: { error: "key" } });
    expect(await json(await call(`/p/${PAGE}`, { method: "DELETE", headers: { "x-pub-key": KEY } }))).toEqual({ status: 200, body: { ok: true } });
    expect(await json(await call(`/p/${PAGE}`, { method: "DELETE", headers: { "x-pub-key": KEY } }))).toEqual({ status: 404, body: { error: "no such page" } });
    expect(await json(await call(`/p/${PAGE}`, { method: "POST" }))).toEqual({ status: 405, body: { error: "method" } });
  });
});

describe("/metrics", () => {
  it("counts requests by route group, with no space id anywhere", async () => {
    const id = "ab".repeat(16);
    await call(`/s/${id}`);
    const r = await call(`/metrics`), text = await r.text();
    expect(r.status).toBe(200);
    expect(text).toMatch(/utopia_relay_requests\{route="\/s",status="200"\} \d+/);
    expect(text).not.toContain(id);
  });
});

describe("/signal/<room>/<box>: live play introductions (ADR 0032)", () => {
  const ROOM = "7".repeat(32), A = "a1".repeat(8);
  const post = (box: string, from: string, blob: string, room = ROOM) => call(`/signal/${room}/${box}`, { method: "POST", body: JSON.stringify({ from, blob }), headers: { "content-type": "application/json" } });
  it("a room that was never made is 404, and a letter can't make one", async () => {
    expect((await call(`/signal/${ROOM}/h?wait=0`)).status).toBe(404);
    const r = await post("h", A, "ab");
    expect([r.status, r.headers.get("x-relay-error")]).toEqual([404, "no such room"]);
  });
  it("the host makes it, a letter arrives, reading forgets what was read", async () => {
    expect((await call(`/signal/${ROOM}`, { method: "PUT" })).status).toBe(200);
    expect(await json(await post("h", A, "abcd"))).toEqual({ status: 200, body: { n: 1 } });
    expect(await json(await post("h", A, "ef"))).toEqual({ status: 200, body: { n: 2 } });
    expect((await json(await call(`/signal/${ROOM}/h?after=0`))).body).toEqual({ msgs: [{ n: 1, from: A, blob: "abcd" }, { n: 2, from: A, blob: "ef" }] });
    expect((await json(await call(`/signal/${ROOM}/h?after=1`))).body).toEqual({ msgs: [{ n: 2, from: A, blob: "ef" }] });
    expect((await json(await call(`/signal/${ROOM}/h?after=2`))).body).toEqual({ msgs: [] });
    expect((await json(await call(`/signal/${ROOM}/h?after=0`))).body).toEqual({ msgs: [] }); // forgotten
  });
  it("a read waits for a letter and answers the moment it comes, or empty at the end of the wait", async () => {
    const t = Date.now(), slow = call(`/signal/${ROOM}/${A}?after=0&wait=5000`);
    await new Promise((r) => setTimeout(r, 100));
    await post(A, "h", "0102");
    expect((await json(await slow)).body).toEqual({ msgs: [{ n: 1, from: "h", blob: "0102" }] });
    expect(Date.now() - t).toBeLessThan(2000);
    const t2 = Date.now();
    expect((await json(await call(`/signal/${ROOM}/${A}?after=1&wait=150`))).body).toEqual({ msgs: [] });
    expect(Date.now() - t2).toBeGreaterThanOrEqual(140);
  });
  it("refuses what isn't a letter, a letter that is too big, and a full mailbox or room", async () => {
    expect((await post("h", "x", "ab")).status).toBe(400); // from isn't a box id
    expect((await post("h", A, "not hex")).status).toBe(400);
    expect((await post("h", A, "ab".repeat(9000))).status).toBe(413);
    expect((await call(`/signal/${ROOM}/nope`)).status).toBe(404); // not a box id: no route
    const R2 = "8".repeat(32);
    await call(`/signal/${R2}`, { method: "PUT" });
    for (let i = 0; i < 64; i++) await post("h", A, "ab", R2);
    const full = await post("h", A, "ab", R2);
    expect([full.status, full.headers.get("x-relay-error")]).toEqual([429, "this mailbox is full"]);
    for (let i = 0; i < 15; i++) expect((await post(i.toString(16).padStart(16, "0"), A, "ab", R2)).status).toBe(200);
    expect((await post("f".repeat(16), A, "ab", R2)).status).toBe(429); // 17th mailbox
  });
  it("is memory only: nothing about a room reaches the data directory", async () => {
    expect(readdirSync(dir).filter((f) => f.includes("7".repeat(8)))).toEqual([]);
  });
  it("a room made anew numbers from 1: a reader that had come further still gets every letter", async () => {
    const R3 = "4".repeat(32);
    await call(`/signal/${R3}`, { method: "PUT" });
    for (const b of ["01", "02", "03"]) await post("h", A, b, R3);
    expect((await json(await call(`/signal/${R3}/h?after=37`))).body.msgs).toHaveLength(3);
  });
  it("letters in all rooms together stay under a cap; reading makes room again", async () => {
    const rooms = ["5", "6"].map((c) => c.repeat(32)), big = "ab".repeat(8000);
    for (const r of rooms) await call(`/signal/${r}`, { method: "PUT" });
    const sent = []; // the cap is 100 KB here: six letters of 16 KB
    for (let i = 0; i < 7; i++) sent.push((await post("h", A, big, rooms[i % 2])).status);
    expect(sent).toEqual([200, 200, 200, 200, 200, 200, 507]);
    await call(`/signal/${rooms[0]}/h?after=3`);
    expect((await post("h", A, big, rooms[1])).status).toBe(200);
  });
});

describe("/health and the OpenAPI description", () => {
  it("GET /health is 200 {ok:true}, and says fwd where /fwd can answer", async () => {
    expect(await json(await call(`/health`))).toEqual({ status: 200, body: { ok: true, fwd: true } });
  });
  it("docs/reference/relay-openapi.yaml names every route the relay serves, and no other", async () => {
    const doc = parse(readFileSync(new URL("../docs/reference/relay-openapi.yaml", import.meta.url), "utf8")) as { openapi: string; paths: Record<string, Record<string, unknown>> };
    expect(doc.openapi).toMatch(/^3\./);
    // one spelling for both: parameter names and /p's formats (one route, four paths) aside
    const shape = (paths: string[]) => [...new Set(paths.map((p) => p.replace(/:\w+(\{(?:[^{}]|\{\d+(,\d+)?\})*\})?|\{\w+\}(\.\w+)?/g, "{}")))].sort();
    const served = (routes as { path: string }[]).map((r) => r.path).filter((p) => p !== "/*"); // "/*": logging, CORS, the rate limit
    expect(shape(Object.keys(doc.paths))).toEqual(shape(served));
    expect(Object.keys(doc.paths["/s/{id}"]!)).toEqual(expect.arrayContaining(["get", "put"]));
  });
});
