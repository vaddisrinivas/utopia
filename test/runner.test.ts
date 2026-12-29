// @no-shell
// The always-on runner (scripts/runner.mts + packages/runner/*): config, the headless store, the push seam for N7, and the loop driven
// against a fake relay. No device/native code is loaded here; the loop is exercised with a fake runBackground and fake fetch.
import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULTS, loadConfig } from "@utopia/runner/config";
import { fileStore } from "@utopia/runner/store";
import { EXPO_PUSH_URL, expoPush, pushNative, pushOps, type PushMessage } from "@utopia/runner/push";
import { makeRunner } from "@utopia/runner/loop";
import { makeLedger } from "@utopia/runner/runs";
import { health, serveHealth } from "@utopia/runner/health";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";

describe("config", () => {
  it("is empty by default", () => {
    expect(loadConfig({})).toEqual(DEFAULTS);
  });
  it("reads env: relay (trailing slash trimmed), apps, interval seconds→ms, once", () => {
    const c = loadConfig({ UTOPIA_RELAY: "https://r.example/", UTOPIA_APPS: "tasks, notes ,", UTOPIA_INTERVAL: "30", UTOPIA_ONCE: "1" });
    expect(c).toEqual({ relay: "https://r.example", apps: ["tasks", "notes"], intervalMs: 30_000, store: DEFAULTS.store, once: true, health: 0 });
  });
  it("reads a JSON file, and env wins over it", () => {
    const read = () => JSON.stringify({ relay: "https://file.example", apps: ["a", "b"], interval: 60, store: "/data/s.json" });
    const c = loadConfig({ UTOPIA_RUNNER_CONFIG: "cfg.json", UTOPIA_RELAY: "https://env.example" }, read);
    expect(c.relay).toBe("https://env.example"); // env over file
    expect(c.apps).toEqual(["a", "b"]);
    expect(c.intervalMs).toBe(60_000);
    expect(c.store).toBe("/data/s.json");
  });
  it("ignores a bad interval and a missing/broken file", () => {
    expect(loadConfig({ UTOPIA_INTERVAL: "nope" }).intervalMs).toBe(DEFAULTS.intervalMs);
    expect(loadConfig({ UTOPIA_RUNNER_CONFIG: "x" }, () => { throw new Error("no file"); })).toEqual(DEFAULTS);
  });
});

describe("file store", () => {
  const mem = () => {
    const files = new Map<string, string>();
    return { files, io: { read: (p: string) => { const v = files.get(p); if (v === undefined) throw Object.assign(new Error("none"), { code: "ENOENT" }); return v; }, write: (p: string, s: string) => void files.set(p, s) } };
  };
  it("reads/writes like localStorage and persists across reopen", () => {
    const { io } = mem();
    const s = fileStore("s.json", io);
    s.setItem("utopia:data:tasks", "{}");
    s.setItem("k", "v");
    expect(s.getItem("k")).toBe("v");
    expect(s.length).toBe(2);
    s.removeItem("k");
    expect(s.getItem("k")).toBeNull();
    expect(fileStore("s.json", io).getItem("utopia:data:tasks")).toBe("{}"); // reopened, same file
  });
  it("starts empty when the file is unreadable", () => {
    const { io } = mem();
    expect(fileStore("missing.json", io).length).toBe(0);
  });
  it("keeps an unreadable file as .corrupt instead of overwriting it, and saves by rename", () => {
    const { files, io } = mem();
    files.set("s.json", '{"half":');
    const s = fileStore("s.json", io);
    expect(s.length).toBe(0);
    s.setItem("k", "v");
    expect(files.get("s.json.corrupt")).toBe('{"half":'); // what was there is still on disk
    const dir = mkdtempSync(join(tmpdir(), "utopia-runner-")), path = join(dir, "s.json");
    fileStore(path).setItem("a", "b");
    expect(readdirSync(dir)).toEqual(["s.json"]); // no .tmp left behind
  });
  it("two openers of one file keep each other's changes", () => {
    const path = join(mkdtempSync(join(tmpdir(), "utopia-runner-")), "store.json"), runner = fileStore(path), mcp = fileStore(path);
    runner.setItem("ledger", "1");
    mcp.setItem("utopia:data:tasks", "added by an agent");
    runner.setItem("ledger", "2");
    expect(runner.getItem("utopia:data:tasks")).toBe("added by an agent");
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ ledger: "2", "utopia:data:tasks": "added by an agent" });
    mcp.removeItem("ledger");
    expect(runner.getItem("ledger")).toBeNull();
  });
  it("a lock left behind with a time ahead of the clock doesn't block", () => {
    const path = join(mkdtempSync(join(tmpdir(), "utopia-runner-")), "store.json"), s = fileStore(path), ahead = Date.now() / 1000 + 9000;
    writeFileSync(`${path}.lock`, "");
    utimesSync(`${path}.lock`, ahead, ahead);
    s.setItem("a", "1");
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ a: "1" });
  }, 20_000);
  it("a read that fails once stops that save, and the other's change is still there after", () => {
    let file = '{"a":"1"}', stamp = 1, fail = false;
    const s = fileStore("p", { read: () => { if (fail) { fail = false; throw Object.assign(new Error("busy"), { code: "EMFILE" }); } return file; }, write: (_p, t) => { file = t; stamp++; }, stamp: () => String(stamp) });
    file = '{"a":"1","theirs":"x"}'; stamp++; fail = true;
    expect(() => s.setItem("b", "2")).toThrow("busy");
    s.setItem("b", "2");
    expect(JSON.parse(file)).toEqual({ a: "1", theirs: "x", b: "2" });
  });
  it("two processes writing at once lose nothing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "utopia-runner-")), path = join(dir, "store.json"), code = join(dir, "w.mts");
    writeFileSync(code, `import { fileStore } from ${JSON.stringify(join(process.cwd(), "packages/runner/store.ts"))};\nconst s = fileStore(process.argv[2]);\nfor (let i = 0; i < 100; i++) s.setItem(process.argv[3] + i, "x");\n`);
    await Promise.all(["a", "b"].map((n) => promisify(execFile)("npx", ["tsx", code, path, n])));
    expect(Object.keys(JSON.parse(readFileSync(path, "utf8")))).toHaveLength(200);
    expect(readdirSync(dir).sort()).toEqual(["store.json", "w.mts"]);
  }, 60_000);
  it("round-trips through a real file", () => {
    const path = join(mkdtempSync(join(tmpdir(), "utopia-runner-")), "store.json");
    fileStore(path).setItem("hello", "world");
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ hello: "world" });
    expect(fileStore(path).getItem("hello")).toBe("world");
  });
});

describe("push (N7 seam)", () => {
  it("pushNative turns notify/speak into a push and drops anything else", async () => {
    const push = expoPush({ tokens: () => [], log: () => undefined });
    const native = pushNative(push);
    await native("notify", { title: "T", body: "B", data: { app: "tasks" } }, "workflows");
    await native("speak", "hello", "workflows");
    await native("vibrate", {}, "workflows");
    expect(push.sent).toEqual([{ title: "T", body: "B", data: { app: "tasks" } }, { title: "Utopia", body: "hello", data: undefined }]);
  });

  it("pushOps: due now goes to the phone, later doesn't, a locked app's text never does, and the op itself still runs", async () => {
    const sent: PushMessage[] = [], push = { sent, send: async (m: PushMessage) => void sent.push(m) }, ran: unknown[] = [], ops: Parameters<typeof pushOps>[0] = new Map([["notify", { run: (c) => ran.push(c.args) }]]);
    pushOps(ops, push, (app) => (app === "diary" ? "Diary" : undefined));
    const notify = (a: Record<string, unknown>, app = "workflows") => ops.get("notify")!.run!({ kind: "notify", args: a, a, app });
    await notify({ title: "T", body: "now", inSeconds: 1 });
    for (const later of [{ at: "2030-01-01" }, { repeat: "day" }, { cancel: "x" }, { follows: true }, { inSeconds: 3600 }]) await notify({ title: "T", body: "later", ...later });
    await notify({ title: "T", body: "secret" }, "diary");
    expect(push.sent.map((m) => [m.title, m.body])).toEqual([["T", "now"], ["Diary", "Locked: open the app to see it"]]);
    expect(ran).toHaveLength(7);
  });
  it("scripts/runner.mts: a time rule that notifies reaches the push sender", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "utopia-runner-")), "store.json"), env = { ...process.env, UTOPIA_STORE: store, UTOPIA_ONCE: "1", UTOPIA_RELAY: "" };
    const pass = async () => (await promisify(execFile)("npx", ["tsx", "scripts/runner.mts"], { env })).stdout;
    fileStore(store).setItem("utopia:data:workflows", JSON.stringify({ flows: [{ id: "r", name: "Morning", when: "time", every: "hour", then: "notify", text: "Water the plants", enabled: true }] }));
    await pass(); // the first pass only notes the time
    const s = fileStore(store), seen = JSON.parse(s.getItem("utopia:flowWhen")!) as Record<string, number>;
    s.setItem("utopia:flowWhen", JSON.stringify(Object.fromEntries(Object.keys(seen).map((k) => [k, Date.now() - 864e5]))));
    expect(await pass()).toMatch(/\[push\] no device registered — Morning — Water the plants/);
  }, 90_000);

  describe("expoPush (the real N7 sender, fake Expo)", () => {
    const okResp = (data: unknown[]) => ({ ok: true, status: 200, json: async () => ({ data }) }) as unknown as Response;

    it("logs and sends nothing while no device token exists", async () => {
      const lines: string[] = [];
      const fetch = vi.fn();
      const push = expoPush({ tokens: () => [], fetch: fetch as unknown as typeof globalThis.fetch, log: (l) => lines.push(l) });
      await push.send({ title: "Build done", body: "green" });
      expect(fetch).not.toHaveBeenCalled();
      expect(lines[0]).toContain("no device registered");
      expect(lines[0]).toContain("Build done");
    });

    it("POSTs one message per token to Expo, carrying data", async () => {
      const calls: { url: string; body: unknown }[] = [];
      const fetch = vi.fn(async (url: string, init: { body: string }) => (calls.push({ url, body: JSON.parse(init.body) }), okResp([{ status: "ok" }, { status: "ok" }])));
      const push = expoPush({ tokens: () => ["ExponentPushToken[a]", "ExponentPushToken[b]"], fetch: fetch as unknown as typeof globalThis.fetch, log: () => undefined });
      await push.send({ title: "Hi", body: "there", data: { link: "utopia://run/tasks/clearDone" } });
      expect(calls[0].url).toBe(EXPO_PUSH_URL);
      expect(calls[0].body).toEqual([
        { to: "ExponentPushToken[a]", title: "Hi", body: "there", data: { link: "utopia://run/tasks/clearDone" } },
        { to: "ExponentPushToken[b]", title: "Hi", body: "there", data: { link: "utopia://run/tasks/clearDone" } },
      ]);
    });

    it("dedupes tokens and batches by 100", async () => {
      const bodies: unknown[][] = [];
      const fetch = vi.fn(async (_url: string, init: { body: string }) => (bodies.push(JSON.parse(init.body) as unknown[]), okResp([])));
      const many = Array.from({ length: 150 }, (_, i) => `t${i}`).concat("t0"); // one duplicate
      const push = expoPush({ tokens: () => many, fetch: fetch as unknown as typeof globalThis.fetch, log: () => undefined });
      await push.send({ title: "x", body: "" });
      expect(bodies.map((b) => b.length)).toEqual([100, 50]); // 150 unique, two batches
    });

    it("forgets a DeviceNotRegistered token and logs other errors, never throwing", async () => {
      const gone: string[] = [];
      const lines: string[] = [];
      const fetch = vi.fn(async () => okResp([
        { status: "error", message: "not reg", details: { error: "DeviceNotRegistered" } },
        { status: "error", message: "bad", details: { error: "MessageTooBig" } },
      ]));
      const push = expoPush({ tokens: () => ["dead", "big"], fetch: fetch as unknown as typeof globalThis.fetch, log: (l) => lines.push(l), forget: (t) => gone.push(t) });
      await push.send({ title: "x", body: "" });
      expect(gone).toEqual(["dead"]); // only DeviceNotRegistered is dropped
      expect(lines.join("\n")).toContain("MessageTooBig");
    });

    it("survives a network failure and a non-200 without throwing", async () => {
      const lines: string[] = [];
      let n = 0;
      const fetch = vi.fn(async () => { if (n++ === 0) throw new Error("offline"); return { ok: false, status: 502, json: async () => ({}) } as unknown as Response; });
      const push = expoPush({ tokens: () => ["t"], fetch: fetch as unknown as typeof globalThis.fetch, log: (l) => lines.push(l) });
      await push.send({ title: "a", body: "" });
      await push.send({ title: "b", body: "" });
      expect(lines.join("\n")).toMatch(/send failed: offline/);
      expect(lines.join("\n")).toMatch(/Expo said 502/);
    });
  });
});

describe("loop", () => {
  const cfg = (o: Partial<ReturnType<typeof loadConfig>> = {}) => ({ ...loadConfig({}), ...o });

  it("tick runs one pass and counts it", async () => {
    const runBackground = vi.fn(async () => undefined);
    const r = makeRunner(cfg(), { runBackground, log: () => undefined });
    await r.tick();
    expect(runBackground).toHaveBeenCalledOnce();
    expect(r.stats.passes).toBe(1);
    expect(r.stats.failures).toBe(0);
  });

  it("captures a failing pass and keeps going", async () => {
    const runBackground = vi.fn(async () => { throw new Error("relay down"); });
    const r = makeRunner(cfg(), { runBackground, log: () => undefined });
    await r.tick();
    await r.tick();
    expect(r.stats.passes).toBe(2);
    expect(r.stats.failures).toBe(2);
    expect(r.stats.lastError).toBe("relay down");
  });

  it("once: a single pass, then resolves", async () => {
    const runBackground = vi.fn(async () => undefined);
    const r = makeRunner(cfg({ once: true }), { runBackground, log: () => undefined, setTimer: () => { throw new Error("should not schedule"); } });
    await r.start();
    expect(r.stats.passes).toBe(1);
  });

  it("reschedules every intervalMs until stopped (fake timer)", async () => {
    let pending: (() => void) | null = null;
    const setTimer = vi.fn((fn: () => void) => (pending = fn, 1));
    const clearTimer = vi.fn();
    const runBackground = vi.fn(async () => undefined);
    const flush = () => new Promise((r) => setTimeout(r)); // let tick's async body and its .finally(schedule) settle
    const r = makeRunner(cfg({ intervalMs: 1000 }), { runBackground, log: () => undefined, setTimer, clearTimer });
    void r.start();
    await flush();
    expect(runBackground).toHaveBeenCalledTimes(1);
    expect(setTimer).toHaveBeenCalledWith(expect.any(Function), 1000);
    pending!(); // the interval elapses
    await flush();
    expect(runBackground).toHaveBeenCalledTimes(2);
    r.stop();
    expect(clearTimer).toHaveBeenCalled();
  });

  it("drives a pass against a fake relay and pushes what it drained", async () => {
    // Stand-in for the device background path: drain the relay's hook queue, push each item. Proves the loop + fake fetch + push seam.
    const queue = [{ title: "Build done", body: "CI is green" }];
    const fetch = vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => ({ items: url.includes("/hook/") ? queue.splice(0) : [] }) })) as unknown as typeof globalThis.fetch;
    const push = expoPush({ tokens: () => [], log: () => undefined });
    const native = pushNative(push);
    const runBackground = async () => {
      const r = await fetch("https://relay.example/hook/" + "a".repeat(64), { headers: { "x-hook-key": "k" } });
      const { items } = (await r.json()) as { items: { title: string; body: string }[] };
      for (const it of items) await native("notify", { title: it.title, body: it.body, inSeconds: 1 }, "workflows");
    };
    const r = makeRunner(cfg({ relay: "https://relay.example" }), { runBackground, log: () => undefined });
    await r.tick();
    await r.tick(); // second pass: queue already drained, nothing new
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(push.sent).toEqual([{ title: "Build done", body: "CI is green", data: undefined }]);
  });
});

describe("run ledger", () => {
  it("a pass with no client lands in the store, once, and a failure keeps its error", async () => {
    const mem = new Map<string, string>(), store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const ledger = makeLedger(store);
    let boom = false;
    const r = makeRunner({ ...loadConfig({}) }, { runBackground: async () => { if (boom) throw new Error("relay down"); }, ledger, now: () => 5, log: () => undefined });
    await r.tick();
    await r.tick(); // same instant: not listed twice
    boom = true;
    const t = makeRunner({ ...loadConfig({}) }, { runBackground: async () => { throw new Error("relay down"); }, ledger, now: () => 9, log: () => undefined });
    await t.tick();
    expect(makeLedger(store).list().map(({ at, ok, error }) => ({ at, ok, error }))).toEqual([{ at: 5, ok: true }, { at: 9, ok: false, error: "relay down" }]);
  });
});

describe("health", () => {
  const c = { intervalMs: 60_000, once: false };
  it("is healthy after a good pass, unhealthy after a failed one or a long silence", () => {
    const ok = { passes: 1, failures: 0, lastError: null, lastAt: 1_000_000 };
    expect(health(ok, c, 1_000_000 + 60_000).ok).toBe(true);
    expect(health({ ...ok, lastError: "x" }, c, 1_000_000).ok).toBe(false);
    expect(health(ok, c, 1_000_000 + 4 * 60_000)).toMatchObject({ ok: false, late: true });
    expect(health({ passes: 0, failures: 0, lastError: null, lastAt: null }, c, 10_000, 0).ok).toBe(true); // just started
    expect(health({ passes: 0, failures: 0, lastError: null, lastAt: null }, c, 400_000, 0).ok).toBe(false); // never ran
  });
  it("serves /health on localhost only, 200 or 503", async () => {
    let state = health({ passes: 1, failures: 0, lastError: null, lastAt: 1 }, c, 1);
    const srv = serveHealth(0, () => state);
    await new Promise((r) => srv.once("listening", r));
    expect((srv.address() as { address: string }).address).toBe("127.0.0.1");
    expect((await fetch(`http://127.0.0.1:${(srv.address() as { port: number }).port}/health`)).status).toBe(200);
    state = { ...state, ok: false };
    expect((await fetch(`http://127.0.0.1:${(srv.address() as { port: number }).port}/health`)).status).toBe(503);
    expect((await fetch(`http://127.0.0.1:${(srv.address() as { port: number }).port}/other`)).status).toBe(404);
    srv.close();
  });
  it("UTOPIA_HEALTH_PORT turns it on", () => expect(loadConfig({ UTOPIA_HEALTH_PORT: "8788" }).health).toBe(8788));
});

describe("the runner process", () => {
  it("loads the app's background path in plain Node and runs a pass with no failure", () => {
    const out = execFileSync("npx", ["tsx", "scripts/runner.mts"], { env: { ...process.env, UTOPIA_ONCE: "1", UTOPIA_STORE: join(mkdtempSync(join(tmpdir(), "utopia-runner-")), "s.json") }, encoding: "utf8" });
    expect(out).toContain("stopped after 1 pass(es), 0 failure(s)");
    expect(out).not.toContain("idling");
  }, 90000);
});
it("the runner's store, which holds sign-ins, is for its own user only", () => {
  const p = join(mkdtempSync(join(tmpdir(), "u-")), "s.json");
  fileStore(p).setItem("a", "b");
  expect(statSync(p).mode & 0o777).toBe(0o600);
});
