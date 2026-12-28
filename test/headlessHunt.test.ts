// A run without a screen keeps what changed while it ran, stays off sample rows, and a locked app doesn't stop the other schedules.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { CATALOG_ID, initialData, parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } })) }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { runHeadless } = await import("@utopia/runner/headless");
const { withSample } = await import("@utopia/runtime/demoData");
const { runDue } = await import("@utopia/runner/schedule");
const { run } = await import("@utopia/runtime/capabilities");
const { makeQueue } = await import("@utopia/runner/queue");
const { inbox } = await import("@utopia/ai/inbox");
const { runFlows, flowRuns } = await import("@utopia/runner/flows");

type Row = Record<string, unknown>;
const app = (id: string, data: Row, actions: Row, more: Row = {}) => ({ name: id, description: id, utopia: { v: 1, id, actions, ...more }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: data, components: [{ id: "root", component: "Text", text: "x" }] } }] }) as unknown as UtopiaPackage;
const install = (...a: Parameters<typeof app>) => (library.install(app(...a)), library.grant(a[0]));
const rows = (id: string) => (library.data(id) as { list: Row[] }).list;
const H = 3_600_000;
beforeEach(() => store.clear());

describe("a headless run", () => {
  it("keeps what the person changed, added and removed while it was running", async () => {
    install("notes", { list: [], runs: 0, title: "" }, { slow: [{ native: "device", into: "/seen" }, { inc: "/runs" }, { add: "/list", item: { text: "from the run" } }] });
    library.save("notes", { list: [{ id: "a", text: "one" }, { id: "b", text: "two" }], runs: 0, title: "" });
    const run = runHeadless("notes", "slow");
    library.save("notes", { list: [{ id: "a", text: "one, edited" }, { id: "c", text: "mine" }], runs: 0, title: "Mine" });
    expect((await run).ok).toBe(true);
    expect(rows("notes").map((r) => r.text).sort()).toEqual(["from the run", "mine", "one, edited"]); // (where a merge puts new rows is not what matters)
    expect(library.data("notes")).toMatchObject({ runs: 1, title: "Mine" });
  });
  it("on an app never opened starts empty, as the app does; examples asked for stay out of the run and are kept for the person", async () => {
    install("bills", { list: [{ id: "s1", text: "Sample rent" }], n: 0 }, { digest: [{ each: { "@path": "/list" }, do: [{ inc: "/n" }] }] }, { sample: ["list"], schedule: [{ run: "digest" }] });
    store.delete("utopia:data:bills"); // never opened
    expect((await runHeadless("bills", "digest")).ok).toBe(true);
    expect((library.data("bills") as { n: number }).n).toBe(0);
    expect(rows("bills")).toEqual([]); // examples come only when asked for (demoData.ts `startData`)
    library.save("bills", withSample(library.get("bills")!, library.data("bills")));
    expect((await runHeadless("bills", "digest")).ok).toBe(true);
    expect((library.data("bills") as { n: number }).n).toBe(0);
    expect(rows("bills").map((r) => [r.text, r.$demo])).toEqual([["Sample rent", true]]);
  });
});

const rows2 = (id: string, k: string) => (library.data(id)?.[k] ?? []) as Record<string, unknown>[];
describe("what a run that changed nothing, or only part, answers", () => {
  const setup = () => {
    install("todo", { list: [], n: 0 }, {
      edit: [{ patch: "/list", id: { "@path": "$event/id" }, with: { done: true } }],
      drop: [{ remove: "/list", id: { "@path": "$event/id" } }],
      half: [{ inc: "/n" }, { patch: "/list", id: "nope", with: { done: true } }],
    }, { schedule: [{ run: "half", every: "1h" }] });
    library.save("todo", { list: [{ id: "a" }], n: 0 });
  };
  it("the assistant hears that nothing changed", async () => {
    setup();
    const r = await run({ cap: "todo.edit", args: { id: "gone" }, caller: { kind: "ai", id: "assistant" }, approved: true });
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/nothing changed/);
    expect(r.text).not.toMatch(/gone|\/list/);
  });
  it("removing what is already gone has reached its goal", async () => {
    setup();
    expect(await runHeadless("todo", "drop", { id: "gone" })).toEqual({ ok: true, text: "There was nothing to remove" });
  });
  it("a part-done run keeps what it saved and is not run again", async () => {
    setup();
    const r = await runHeadless("todo", "half");
    expect(r).toMatchObject({ ok: false, partial: true });
    expect(r.text).toMatch(/Don't run it again/);
    expect((library.data("todo") as { n: number }).n).toBe(1);
    const q = makeQueue({ store: globalThis.localStorage, waits: [], requireJobToken: false, warn: () => undefined, exec: async () => r });
    q.accept({ idempotencykey: "k", source: "d", data: { cap: "todo.half" } } as never);
    await q.drain();
    expect(q.items()[0]).toMatchObject({ status: "dead", attempt: 1 });
  });
  it("an automation whose step found nothing fails, and says so", async () => {
    setup();
    install("log", { lines: [] }, {});
    library.setFlows("todo", true);
    library.setFlows("log", true);
    library.install(app("workflows", { flows: [] }, {}));
    library.save("workflows", { flows: [{ id: "r", name: "R", when: "added", on: "log/lines", steps: [{ run: "todo/edit", args: { id: "gone" } }] }] });
    runFlows("log", { lines: [] } as never, { lines: [{ id: "x" }] } as never);
    for (let i = 0; i < 20 && !flowRuns().length; i++) await new Promise((r) => setTimeout(r, 5));
    expect(flowRuns()[0]).toMatchObject({ ok: false });
    expect(flowRuns()[0].text).toMatch(/nothing changed/);
  });
});

describe("schedules", () => {
  it("one app that can't run doesn't stop the ones after it, and is listed", async () => {
    install("water", { n: 0 }, { tick: [{ inc: "/n" }] }, { schedule: [{ run: "tick", every: "hour" }] });
    install("diary", { list: [] }, { tick: [{ inc: "/n" }] }, { schedule: [{ run: "tick", every: "hour" }] }); // newest first: the locked one comes due first
    const t = Date.now(), seen: { item: string; ok: boolean; text: string; flow: string }[] = [];
    await runDue(t);
    const data = library.data;
    library.data = (id: string) => (id === "diary" ? { $locked: true } : data(id));
    const save = library.save;
    library.save = (id, d) => { if (id === "diary") throw new Error("diary is locked"); save(id, d); };
    try {
      await runDue(t + 2 * H, (r) => void seen.push(r));
    } finally {
      Object.assign(library, { data, save });
    }
    expect((library.data("water") as { n: number }).n).toBe(1);
    expect(seen.map((r) => [r.flow, r.ok])).toEqual([["diary schedule", false], ["water schedule", true]]);
  });
});

describe("a clock that was once ahead", () => {
  it("does not stop schedules until the real time passes it", async () => {
    install("water", { n: 0 }, { tick: [{ inc: "/n" }] }, { schedule: [{ run: "tick", every: "hour" }] });
    const t = Date.now();
    await runDue(t + 9000 * H); // the clock was a year ahead
    await runDue(t);
    await runDue(t + 2 * H);
    expect((library.data("water") as { n?: number } | undefined)?.n).toBe(1);
  });
});

it("a failed workflow takes back what its run step saved, and keeps what was edited since", async () => {
  install("todo", { list: [], n: 0 }, { bump: [{ inc: "/n" }], half: [{ patch: "/list", id: "nope", with: { done: true } }] });
  library.save("todo", { list: [{ id: "a" }], n: 0 });
  install("log", { lines: [] }, {});
  library.setFlows("todo", true);
  library.setFlows("log", true);
  library.install(app("workflows", { flows: [] }, {}));
  library.save("workflows", { flows: [{ id: "r2", name: "R", when: "added", on: "log/lines", steps: [{ run: "todo/bump" }, { run: "todo/half" }] }] });
  runFlows("log", { lines: [] } as never, { lines: [{ id: "x" }] } as never);
  for (let i = 0; i < 20 && !flowRuns().length; i++) await new Promise((r) => setTimeout(r, 5));
  expect(flowRuns()[0].text).toMatch(/put back \(todo\)/);
  expect(library.data("todo")).toEqual({ list: [{ id: "a" }], n: 0 });
});

describe("what runs with nobody watching", () => {
  const records = () => install("rules", { list: [{ id: "a", n: 0 }] }, { check: [{ patch: "/list", id: "a", with: { n: 1 } }] }, { schedule: [{ run: "check", every: "hour" }] }) && library.save("rules", { list: [{ id: "a", n: 0 }] });
  it("a schedule that writes records asks once, then runs", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 7, 10, 30));
      records();
      await runDue(Date.now());
      await runDue(Date.now() + H);
      await runDue(Date.now() + 2 * H);
      expect(inbox.waiting().map((h) => h.cap)).toEqual(["rules.check"]);
      library.save("rules", { list: [{ id: "a", n: 0 }] });
      const done = await inbox.approve(inbox.waiting()[0].id, (h) => run({ cap: h.cap, args: h.args, caller: { kind: "ai", id: "assistant" }, approved: true })); // what the inbox Yes runs (ai/agent.ts)
      expect(done?.status).toBe("done");
      await runDue(Date.now() + 3 * H);
      expect(rows("rules")[0]).toMatchObject({ n: 1 });
      expect(inbox.waiting()).toEqual([]);
      expect(library.inbox()).toEqual([]); // waiting for the answer is not a failure
    } finally { vi.useRealTimers(); }
  });
  it.each([
    ["split-bills", "post_due", "expenses", { id: "rent", expKey: "rent", what: "Rent", amount: 900, currency: "EUR", rate: 1, base: 900, payer: "Ana", payers: ["Ana"], participants: ["Me", "Ana"], splitMethod: "equal", group: "Flat", cat: "Stay", date: "2026-12-01", repeat: "month", next: "2026-12-07", settled: false }, "expenses", { what: "Rent", date: "2026-12-07" }],
    ["automations", "daily_check", "rules", { id: "mine", name: "Water the plants", when: "time", detail: "Every day at 08:00", then: "Notify me", enabled: true, runs: 0 }, "history", { rule: "Water the plants", kind: "ran", result: "Reminded you: Notify me" }],
  ] as const)("the shipped %s app asks once for %s, then its schedule runs and writes what is due", async (id, action, list, row, into, made) => { // RUN-N4
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 7, 10, 30));
      const pkg = parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
      library.install(pkg);
      library.grant(id);
      library.save(id, { ...initialData(pkg), [list]: [row] } as never);
      const cap = `${id}.${action}`, asks = () => inbox.all().filter((h) => h.cap === cap), written = () => rows2(id, into).filter((r) => Object.entries(made).every(([k, v]) => r[k] === v)).length;
      const before = written();
      for (let d = 0; d < 3; d++) await runDue(Date.now() + d * 24 * H);
      expect(asks().map((h) => h.status)).toEqual(["waiting"]);
      expect(written()).toBe(before);
      const done = await inbox.approve(asks()[0].id, (h) => run({ cap: h.cap, args: h.args, caller: { kind: "ai", id: "assistant" }, approved: true }));
      expect(done).toMatchObject({ status: "done" });
      expect(written()).toBe(before + 1);
      await runDue(Date.now() + 4 * 24 * H);
      expect(asks()).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });
  it("after a no, the schedule neither asks again nor reports a failure", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 7, 10, 30));
      records();
      await runDue(Date.now());
      await runDue(Date.now() + H);
      inbox.reject(inbox.waiting()[0].id);
      await runDue(Date.now() + 2 * H);
      expect([inbox.waiting(), library.inbox()]).toEqual([[], []]);
    } finally { vi.useRealTimers(); }
  });
  it("a job from another device may not change data until you allowed it", async () => {
    records();
    const q = makeQueue({ store: globalThis.localStorage, waits: [], requireJobToken: false, warn: () => undefined });
    q.accept({ idempotencykey: "j1", source: "other-device", data: { cap: "rules.check" } } as never);
    await q.drain();
    expect(q.items()[0].error).toMatch(/can't run unattended/);
    expect(rows("rules")[0]).toMatchObject({ n: 0 });
  });
});

it("an app's action that made a call and then failed or could not be saved is run once, by a workflow and by the runner's queue", async () => {
  await import("@utopia/native/device"); const { allowApp } = await import("@utopia/runtime/connectors"), { createServer } = await import("node:http");
  const got: string[] = [], real = globalThis.fetch, shut = createServer(), port = async (x: typeof shut) => { await new Promise<void>((ok) => x.listen(0, "127.0.0.1", ok)); return (x.address() as { port: number }).port; }, down = await port(shut); await new Promise((ok) => shut.close(ok));
  const s = createServer((q, r) => {
    const at = q.url!, hop = Number(at.slice(4)) || 0, json = { "content-type": "application/json" }; got.push(at);
    if (at === "/cut") q.socket.destroy(); else if (at === "/no") r.writeHead(400, json).end('{"message":"connect ECONNREFUSED 10.0.0.5"}');
    else if (hop) r.writeHead(hop, { location: `http://127.0.0.1:${down}/next` }).end(); else r.writeHead(200, { ...json, ...(at === "/page" && { link: '<https://shelf.example/shut>; rel="next"' }) }).end("[]");
  }), up = await port(s);
  vi.stubGlobal("fetch", (u: string, i: RequestInit) => { const x = new URL(u); if (x.pathname === "/shut") got.push("/shut"); return real(x.hostname === "shelf.example" ? `http://127.0.0.1:${x.pathname === "/shut" ? down : up}${x.pathname}` : u, i); });
  const ops = ["ok", "no", "cut", "shut", "hop302", "hop307", "page"], call = (op: string) => ({ native: "connector", args: { use: `shelf.${op}` } }), twice = { gone: [call("ok"), { patch: "/list", id: "nope", with: { done: true } }], full: [call("ok"), { inc: "/n" }], locked: [call("ok"), { inc: "/n" }], half: [call("ok"), call("shut")] };
  const once = [["no", ["/no"]], ["cut", ["/cut"]], ["half", ["/ok", "/shut"]], ["hop302", ["/hop302"]], ["hop307", ["/hop307"]], ["page", ["/page", "/shut"]], ["gone", ["/ok"]], ["shut", ["/shut"]]] as const, set = localStorage.setItem, data = library.data;
  try {
    install("mail", { list: [], n: 0 }, { ...Object.fromEntries(ops.map((o) => [o, [call(o)]])), ...twice }, { permissions: ["web"], connectors: [{ id: "shelf", name: "Shelf", base: "https://shelf.example", auth: { type: "none" }, ops: Object.fromEntries(ops.map((o) => [o, { name: o, method: "POST", path: `/${o}`, body: {}, ...(o === "page" && { page: { type: "link" } }) }])) }] });
    allowApp("mail.shelf", "mail"); install("log", { lines: [] }, {}); library.setFlows("mail", true); library.setFlows("log", true); library.install(app("workflows", { flows: [] }, {}));
    for (const [action, calls] of once) {
      got.length = 0; library.save("workflows", { flows: [{ id: action, name: action, when: "added", on: "log/lines", steps: [{ run: `mail/${action}` }] }] });
      runFlows("log", { lines: [] } as never, { lines: [{ id: action }] } as never);
      await vi.waitFor(() => expect(library.inbox().some((n) => n.title.includes(action))).toBe(true), { timeout: 9000 }); await new Promise((ok) => setTimeout(ok, 1200));
      expect.soft(got, `workflow: ${action}`).toEqual(calls);
      expect.soft(flowRuns()[0].text, `workflow: ${action}`).toMatch(/wasn't sent again|isn't tried again by itself/);
    }
    for (const [action, calls] of [...once, ["full", ["/ok"]], ["locked", ["/ok"]]] as const) {
      got.length = 0; let t = Date.now(); const jobs = new Map<string, string>();
      const q = makeQueue({ store: { getItem: (k: string) => jobs.get(k) ?? null, setItem: (k: string, v: string) => void jobs.set(k, v) } as never, waits: [], now: () => t, exec: () => runHeadless("mail", action), requireJobToken: false, warn: () => undefined });
      if (action === "full") localStorage.setItem = (k, v) => { if (k === "utopia:data:mail") throw new Error("QuotaExceededError"); store.set(k, v); };
      if (action === "locked") library.data = (id) => (id === "mail" && got.length ? { $locked: true } : data(id)) as never; // locked while the call was out
      q.accept({ idempotencykey: action, source: "d", data: { cap: `mail.${action}` } } as never); for (let i = 0; i < 5; i++) { await q.drain(); library.data = data; t += 700_000; } // unlocked again by the next try
      localStorage.setItem = set; library.data = data;
      expect.soft([got, q.items()[0].status], `queue: ${action}`).toEqual([calls, "dead"]);
    }
  } finally { localStorage.setItem = set; library.data = data; vi.stubGlobal("fetch", real); s.close(); }
}, 60_000);
