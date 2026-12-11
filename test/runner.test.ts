// The always-on runner (scripts/runner.mts + packages/runner/*): config, the headless store, the push seam for N7, and the loop driven
// against a fake relay. No device/native code is loaded here; the loop is exercised with a fake runBackground and fake fetch.
import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULTS, loadConfig } from "../packages/runner/config";
import { fileStore } from "../packages/runner/store";
import { EXPO_PUSH_URL, expoPush, logSender, pushNative } from "../packages/runner/push";
import { makeRunner } from "../packages/runner/loop";

describe("config", () => {
  it("is empty by default", () => {
    expect(loadConfig({})).toEqual(DEFAULTS);
  });
  it("reads env: relay (trailing slash trimmed), apps, interval seconds→ms, once", () => {
    const c = loadConfig({ UTOPIA_RELAY: "https://r.example/", UTOPIA_APPS: "tasks, notes ,", UTOPIA_INTERVAL: "30", UTOPIA_ONCE: "1" });
    expect(c).toEqual({ relay: "https://r.example", apps: ["tasks", "notes"], intervalMs: 30_000, store: DEFAULTS.store, once: true });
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
    return { files, io: { read: (p: string) => { const v = files.get(p); if (v === undefined) throw new Error("none"); return v; }, write: (p: string, s: string) => void files.set(p, s) } };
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
  it("round-trips through a real file", () => {
    const path = join(mkdtempSync(join(tmpdir(), "utopia-runner-")), "store.json");
    fileStore(path).setItem("hello", "world");
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ hello: "world" });
    expect(fileStore(path).getItem("hello")).toBe("world");
  });
});

describe("push (N7 seam)", () => {
  it("logSender records and logs each message", async () => {
    const lines: string[] = [];
    const push = logSender((l) => lines.push(l));
    await push.send({ title: "Hi", body: "there" });
    expect(push.sent).toEqual([{ title: "Hi", body: "there", data: undefined }]);
    expect(lines[0]).toContain("Hi — there");
  });
  it("pushNative turns notify/speak into a push and drops anything else", async () => {
    const push = logSender(() => undefined);
    const native = pushNative(push);
    await native("notify", { title: "T", body: "B", data: { app: "tasks" } }, "workflows");
    await native("speak", "hello", "workflows");
    await native("vibrate", {}, "workflows");
    expect(push.sent).toEqual([{ title: "T", body: "B", data: { app: "tasks" } }, { title: "Utopia", body: "hello", data: undefined }]);
  });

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
    const push = logSender(() => undefined);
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
