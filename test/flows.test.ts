// Workflow triggers (`when`: added, changed, removed, time, battery, network, and kinds added with addWhen) and steps (`then`, `set`, `run`).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web" }, AppState: { addEventListener: () => ({ remove() {} }) } })) }));
const mem = vi.hoisted(() => ({ apps: new Map<string, unknown>(), data: new Map<string, unknown>(), notes: [] as { title: string; body: string }[], runs: [] as unknown[][], told: [] as string[], flows: new Set<string>(),
  gate: null as null | Promise<void>, power: null as null | { level: number; charging: boolean }, net: { online: true, wifi: true }, heard: [] as (() => void)[], hooks: [] as unknown[] }));
vi.mock("@utopia/runner/webhooks", async (orig) => ({ ...(await orig<object>()), drainHooks: async () => mem.hooks.splice(0) }));
vi.mock("@utopia/device/device", async () => { const { changeIn } = await import("@utopia/util/libraryPort"); return {
  library: {
    change(id: string, e: never, s?: never) { return changeIn(this as never, id, e, s); },
    get: (id: string) => mem.apps.get(id) ?? null, mayUse: (id: string) => mem.apps.get(id) ?? null, narrow: (p: UtopiaPackage) => p, openAsks: () => [], all: () => [...mem.apps.values()], ids: () => [...mem.apps.keys()], data: (id: string) => mem.data.get(id), flows: (id: string) => mem.flows.has(id),
    note: (n: { title: string; body: string }) => void mem.notes.push(n), inbox: () => [], onSave: () => () => undefined, onSynced: () => () => undefined, daySeen: () => undefined,
    save(id: string, d: Record<string, unknown>) {
      const before = mem.data.get(id) as Record<string, unknown> | undefined;
      if (JSON.stringify(before) === JSON.stringify(d)) return; // as library.save: nothing changed, nothing fires
      mem.data.set(id, d);
      mem.told.push(id); // as library.save: the open screens hear of it
      void import("@utopia/runner/flows").then(({ runFlows }) => runFlows(id, before as never, d as never)); // as library.save: the rules see it
    },
  },
  native: async () => undefined,
  power: async () => mem.power, net: async () => mem.net,
  onPower: (f: () => void) => (mem.heard.push(f), () => undefined), onNet: (f: () => void) => (mem.heard.push(f), () => undefined),
}; });
vi.mock("@utopia/runner/headless", () => ({
  allowed: () => true,
  runHeadless: async (...a: unknown[]) => (mem.runs.push(a.slice(0, 3).filter((x) => x !== undefined)), a[1] === "slow" && await mem.gate, a[1] === "answered" ? { ok: false, text: "Shelf said 400: connect ECONNREFUSED 10.0.0.5:5432", partial: true } : a[1] === "unsent" ? { ok: false, text: "fetch failed: ECONNREFUSED" } : a[1] === "broken" ? { ok: false, text: "Tasks has no list" } : { ok: true, text: "Done" }),
}));
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { resetBudgets } = await import("@utopia/net/guard");
const { consent } = await import("@utopia/runtime/capabilities");
const by = (kind: "app" | "flow" | "ai" | "link") => ({ kind, id: "x" });
const { addWhen, checkWhens, flowRuns, runFlows, startFlows, testFlow } = await import("@utopia/runner/flows");
const { backgroundRun } = await import("@utopia/runner/background");
const { library } = await import("@utopia/device/device");

type Row = Record<string, unknown>;
const app = (id: string, data: Row, actions: Row = {}) => ({ name: id[0].toUpperCase() + id.slice(1), description: "", utopia: { v: 1, id, actions }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "x", dataModel: data, components: [] } }] }) as unknown as UtopiaPackage;
const rules = (...flows: Row[]) => mem.data.set("workflows", { flows: flows.map((f, i) => ({ id: `r${i}`, name: `Rule ${i}`, ...f })) });
const tasks = (...items: Row[]) => ({ tasks: items }) as never;
const list = (id: string, key: string) => (mem.data.get(id) as Record<string, Row[]>)[key];
const H = 3_600_000, at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

beforeEach(() => {
  resetBudgets();
  mem.apps.clear();
  mem.data.clear();
  Object.assign(mem, { gate: null, notes: [], runs: [], told: [], flows: new Set(["tasks", "log"]) });
  mem.apps.set("tasks", app("tasks", tasks(), { archive: [{ inc: "/n" }], broken: [{ inc: "/n" }], slow: [{ inc: "/n" }], pick: [{ native: "scan", into: "/x" }], send_digest: [{ inc: "/n" }] }));
  mem.apps.set("log", app("log", { lines: [{ id: "l0", text: "", n: 0 }] }));
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
});

describe("save triggers", () => {
  const a = { id: "a", title: "Call", done: false }, b = { id: "b", title: "Shop", done: false };
  it("added is the default; old rules with only on and then work as before", () => {
    rules({ on: "tasks/tasks", then: "log/lines", item: { text: "New {title}" } }, { when: "added", on: "tasks/tasks", then: "log/lines", item: { text: "Again {title}" } });
    runFlows("tasks", tasks(a), tasks(a, b));
    expect(list("log", "lines").slice(1).map((l) => l.text)).toEqual(["New Shop", "Again Shop"]);
  });

  it("changed fires on any change, or only on its field, and with is only when it became that", () => {
    rules({ when: "changed", on: "tasks/tasks", then: "log/lines", item: { text: "Any {title}" } }, { when: "changed", on: "tasks/tasks", field: "done", then: "log/lines", item: { text: "Done? {title}" } },
      { when: "changed", on: "tasks/tasks", field: "done", is: "true", then: "log/lines", item: { text: "Done {title}" } });
    runFlows("tasks", tasks(a, b), tasks({ ...a, title: "Call mum" }, b, { id: "c", title: "New" })); // added isn't changed
    runFlows("tasks", tasks(a, b), tasks({ ...a, done: true }, b));
    runFlows("tasks", tasks({ ...a, done: true }), tasks(a));
    expect(list("log", "lines").slice(1).map((l) => l.text)).toEqual(["Any Call mum", "Any Call", "Done? Call", "Done Call", "Any Call", "Done? Call"]);
  });

  it("removed fires with the item that went, which set can't change", () => {
    rules({ when: "removed", on: "tasks/tasks", then: "log/lines", item: { text: "Gone {title}" } }, { when: "removed", on: "tasks/tasks", set: { done: "true" } });
    runFlows("tasks", tasks(a, b), tasks(b));
    expect(list("log", "lines").at(-1)).toMatchObject({ text: "Gone Call" });
    expect(flowRuns()[0]).toMatchObject({ flow: "Rule 1", item: "Call", ok: false, text: expect.stringMatching(/no item to change/) });
  });

  it("a rule's apps must be opted in; a disabled rule and an unknown when never fire", () => {
    rules({ when: "removed", on: "tasks/tasks", then: "log/lines", enabled: false }, { when: "someday", on: "tasks/tasks", then: "log/lines" });
    runFlows("tasks", tasks(a), tasks());
    expect(mem.data.get("log")).toBeUndefined();
    expect(testFlow({ id: "x", when: "someday" })).toEqual({ ok: false, text: 'This Utopia doesn\'t know when "someday".' });
  });
});

describe("steps", () => {
  const a = { id: "a", title: "Call", done: false, points: 1 };
  it("set changes the item that started it, typed like its fields, and tells its open screen; it stops itself", async () => {
    rules({ when: "changed", on: "tasks/tasks", field: "done", is: "true", set: { title: "✓ {title}", points: "5" } }, { when: "changed", on: "tasks/tasks", field: "title", set: { title: "{title}" } }); // fires on rule 0's change, changes nothing
    mem.data.set("tasks", tasks({ ...a, done: true }));
    expect(testFlow({ id: "t", when: "changed", on: "tasks/tasks", set: { points: "9" } })).toEqual({ ok: true, text: "Would set points: 9" });
    runFlows("tasks", tasks(a), tasks({ ...a, done: true }));
    await vi.waitFor(() => expect(list("tasks", "tasks")).toEqual([{ ...a, done: true, title: "✓ Call", points: 5 }]));
    expect(mem.told).toEqual(["tasks"]);
    expect(flowRuns().map((r) => r.text)).toContain("Set title: ✓ Call, points: 5");
  });

  it("run runs an opted-in app's action headless with the item as its event; a failure goes to the inbox", async () => {
    rules({ on: "log/lines", run: "tasks/archive" }, { on: "log/lines", run: "tasks/broken" }, { on: "log/lines", then: "notify", run: "tasks/archive", text: "{text}" });
    runFlows("log", { lines: [] }, { lines: [{ id: "x", text: "Hi" }] });
    expect(mem.runs).toEqual([["tasks", "archive", { id: "x", text: "Hi" }], ["tasks", "broken", { id: "x", text: "Hi" }], ["tasks", "archive", { id: "x", text: "Hi" }]]);
    expect(flowRuns().map((r) => r.text)).toEqual(["Notified: Hi · Ran Tasks › Archive", "Ran Tasks › Broken", "Ran Tasks › Archive"]);
    await vi.waitFor(() => expect(mem.notes).toContainEqual({ app: "workflows", title: "Rule 1 failed", body: "Tasks has no list", src: { kind: "workflow" } }));
    expect(testFlow({ id: "t", on: "log/lines", run: "tasks/archive" })).toEqual({ ok: true, text: "Would run Tasks › Archive" });
    expect(testFlow({ id: "t", on: "log/lines", run: "tasks/nope" }).text).toBe("The rule runs no action here (tasks/nope).");
    mem.flows.delete("tasks");
    expect(testFlow({ id: "t", on: "log/lines", run: "tasks/archive" }).text).toBe("Tasks is not switched on for workflows (Your data).");
  });

  it("a run whose action is refused (the device couldn't save) is not listed as done", async () => {
    rules({ on: "log/lines", run: "tasks/broken" });
    runFlows("log", { lines: [] }, { lines: [{ id: "x", text: "Hi" }] });
    await vi.waitFor(() => expect(mem.notes).toHaveLength(1));
    expect(flowRuns().map((r) => [r.ok, r.text])).toEqual([[false, "Tasks has no list"]]);
  });

  it("connector targets still work as then, with any trigger", () => {
    rules({ when: "changed", on: "tasks/tasks", then: "connector:notion/addPage", item: { title: "{title}" } });
    mem.data.set("tasks", tasks(a));
    expect(testFlow((mem.data.get("workflows") as { flows: never[] }).flows[0])).toEqual({ ok: true, text: "Would send to notion › addPage: Call" });
  });
});

describe("time and other outside triggers", () => {
  it("time fires once when due, never on first sight and never a backlog, with {date} and {time}", async () => {
    rules({ when: "time", every: "day", at: "08:00", then: "log/lines", item: { text: "Morning {date} {time}" } });
    await checkWhens(at(1, 7));
    await checkWhens(at(1, 9)); // first seen at 7: 8:00 came due since
    await checkWhens(at(1, 10));
    await checkWhens(at(5, 9)); // days away: once
    expect(list("log", "lines").slice(1).map((l) => l.text)).toEqual(["Morning 2026-12-01 09:00", "Morning 2026-12-05 09:00"]);
    expect(testFlow((mem.data.get("workflows") as { flows: never[] }).flows[0]).text).toMatch(/^Would add to Log: Morning \d{4}-\d\d-\d\d \d\d:\d\d/);
  });

  it("a rule first seen, or edited, only starts counting; a disabled one forgets", async () => {
    rules({ when: "time", every: "hour", then: "log/lines" });
    await checkWhens(at(1, 7, 30));
    rules({ when: "time", every: "hour", then: "log/lines", item: { text: "Edited" } });
    await checkWhens(at(1, 9)); // edited: seen anew
    expect(mem.data.get("log")).toBeUndefined();
    await checkWhens(at(1, 9) + H);
    expect(list("log", "lines").at(-1)).toMatchObject({ text: "Edited" });
  });

  it("addWhen registers a new kind: fires on a change of what it reads, with its item; null reads change nothing", async () => {
    let level: number | null = 50, check = () => undefined as void;
    addWhen("test-level", { read: () => level, test: (f, v: number, was: boolean | undefined) => {
      const low = v < (f as { below?: number }).below!;
      return { note: low, fire: low && was === false ? { level: v } : undefined };
    }, listen: (c) => ((check = c), () => undefined) });
    rules({ when: "test-level", below: 20, then: "log/lines", item: { text: "Low {level}" } });
    for (const v of [50, 10, 5, null, 30, null, 10]) {
      level = v;
      await checkWhens();
    }
    expect(list("log", "lines").slice(1).map((l) => l.text)).toEqual(["Low 10", "Low 10"]);
    expect(check).toBeTypeOf("function");
  });
});

describe("battery and network", () => {
  const texts = () => ((mem.data.get("log") as { lines: Row[] } | undefined)?.lines ?? []).slice(1).map((l) => l.text);
  const levels = async (...steps: ([number, boolean] | null)[]) => {
    for (const p of steps) {
      mem.power = p && { level: p[0], charging: p[1] };
      await checkWhens();
    }
  };
  it("below fires on crossing, not again while it stays below, and again after it went back up", async () => {
    rules({ when: "battery", below: 20, then: "log/lines", item: { text: "Low {level}" } }, { when: "battery", above: 90, then: "log/lines", item: { text: "High {level}" } });
    await levels([15, false], [12, false], [25, false], [19, false], [18, false], [10, false], [95, true], [96, true]);
    expect(texts()).toEqual(["Low 19", "High 95"]); // first seen at 15 only notes
  });

  it("charging true or false fires when it's plugged in or out", async () => {
    rules({ when: "battery", charging: true, then: "log/lines", item: { text: "Plugged in at {level}" } }, { when: "battery", charging: false, then: "log/lines", item: { text: "Unplugged" } });
    await levels([50, false], [51, true], [52, true], [60, false]);
    expect(texts()).toEqual(["Plugged in at 51", "Unplugged"]);
  });

  it("a browser without the Battery API reads null: nothing fires and what was noted stays", async () => {
    rules({ when: "battery", below: 20, then: "log/lines", item: { text: "Low {level}" } });
    await levels([30, false], null, null, [10, false]);
    expect(texts()).toEqual(["Low 10"]);
    mem.data.delete("log");
    await levels(null, null);
    expect(mem.data.get("log")).toBeUndefined();
  });

  it("network fires on going offline, coming online, and joining Wi-Fi", async () => {
    rules({ when: "network", is: "offline", then: "log/lines", item: { text: "Offline" } }, { when: "network", is: "online", then: "log/lines", item: { text: "Online" } }, { when: "network", is: "wifi", then: "log/lines", item: { text: "Wi-Fi" } });
    for (const n of [[true, false], [false, false], [false, false], [true, false], [true, true], [true, true]]) {
      mem.net = { online: n[0], wifi: n[1] };
      await checkWhens();
    }
    expect(texts()).toEqual(["Offline", "Online", "Wi-Fi"]);
  });

  it("startFlows listens to the battery and the network, and a change checks at once", async () => {
    rules({ when: "battery", below: 20, then: "log/lines", item: { text: "Low {level}" } });
    mem.power = { level: 50, charging: false };
    mem.heard = [];
    const stop = startFlows();
    expect(mem.heard).toHaveLength(2);
    await checkWhens(); // the start's check
    mem.power = { level: 5, charging: false };
    mem.heard.forEach((f) => f());
    await checkWhens();
    expect(texts()).toEqual(["Low 5"]);
    stop();
  });
});

describe("place triggers (geofencing)", () => {
  const texts = () => ((mem.data.get("log") as { lines: Row[] } | undefined)?.lines ?? []).slice(1).map((l) => l.text);
  const cross = (...c: { id: string; type: string }[]) => globalThis.localStorage.setItem("utopia:geoCrossings", JSON.stringify(c.map((x) => ({ ...x, at: 0 }))));
  it("an arrive rule fires on its region's arrival and a leave rule on its departure, each crossing once", async () => {
    rules({ when: "place", on: "arrive", lat: 40, lng: -74, radius: 200, then: "log/lines", item: { text: "Arrived" } },
      { when: "place", on: "leave", lat: 40, lng: -74, radius: 200, then: "log/lines", item: { text: "Left" } });
    cross({ id: "r0", type: "arrive" }, { id: "r1", type: "leave" }, { id: "r0", type: "leave" }); // r0 ignores its own leave
    await checkWhens();
    expect(texts()).toEqual(["Arrived", "Left"]);
    await checkWhens(); // the queue was drained: the same crossings don't fire again
    expect(texts()).toEqual(["Arrived", "Left"]);
  });
});

describe("a background run while Utopia is closed", () => {
  it("runs apps' due schedules and time rules once each, into the run list, and nothing on first sight", async () => {
    (mem.apps.get("tasks") as UtopiaPackage).utopia.schedule = [{ run: "archive", at: "06:00" }];
    rules({ when: "time", every: "day", at: "08:00", then: "log/lines", item: { text: "Morning {time}" } });
    expect(await backgroundRun(at(1, 5))).toBe(true); // first sight: both only start counting
    expect(mem.runs).toEqual([]);
    expect(await backgroundRun(at(3, 9))).toBe(true); // two days away: once each
    expect(await backgroundRun(at(3, 9, 15))).toBe(true); // the next run, 15 minutes on: nothing new
    expect(mem.runs).toEqual([["tasks", "archive"]]);
    expect(list("log", "lines").slice(1).map((l) => l.text)).toEqual(["Morning 09:00"]);
    expect(flowRuns().map((r) => r.flow)).toEqual(expect.arrayContaining(["Tasks schedule", "Rule 0"]));
  });
  it("waits for a slow step, a delayed one and an older rule's action; a check in the open app doesn't", async () => {
    const { checkToEnd } = await import("@utopia/runner/flows"), time = { when: "time", every: "day", at: "08:00" };
    for (const rule of [{ ...time, steps: [{ run: "tasks/slow" }, { then: "log/lines", item: { text: "end" } }] }, { ...time, run: "tasks/slow" }, { ...time, steps: [{ delay: "1m" }, { run: "tasks/slow" }] }] as Row[]) {
      let open: () => void = () => undefined, ended = false;
      mem.gate = new Promise<void>((r) => (open = r));
      mem.runs = [];
      rules(rule);
      await checkWhens(at(1, 7));
      await checkWhens(at(1, 9)); // resolves, though the step is still going
      const run = checkToEnd("delay" in (rule.steps as Row[] ?? [{}])[0] ? Date.now() + 90_000 : at(1, 9, 30)).then(() => (ended = true));
      await new Promise((r) => setTimeout(r, 30));
      expect([mem.runs.length, ended], JSON.stringify(rule)).toEqual([1, false]);
      open();
      await run;
    }
    expect(list("log", "lines").at(-1)!.text).toBe("end");
  });
  it("a failure is logged, not thrown, so the system hears Failed", async () => {
    const gone = vi.spyOn(library as unknown as { ids: () => string[] }, "ids").mockImplementation(() => { throw new Error("disk gone"); }); // for every part: a failed backup alone is told to the person (backups.ts), not to the system
    try { expect(await backgroundRun(at(3, 9))).toBe(false); } finally { gone.mockRestore(); }
  });
  it("one part that fails is enough for Failed, and those after it still run", async () => {
    const { setPlan } = await import("@utopia/device/backups");
    setPlan({ every: "off" }); // else the one failure is the backup's, which tells the person itself
    rules({ when: "time", every: "day", at: "08:00", then: "log/lines", item: { text: "Morning" } });
    expect(await backgroundRun(at(1, 5))).toBe(true);
    const once = vi.spyOn(await import("@utopia/device/modes"), "catchUpFocus").mockRejectedValueOnce(new Error("disk gone"));
    expect(await backgroundRun(at(3, 9))).toBe(false);
    expect([once.mock.calls.length, list("log", "lines").at(-1)!.text]).toEqual([1, "Morning"]);
    once.mockRestore();
  });
});

describe("the Workflows app's editor", () => {
  const editor = parsePackage(JSON.parse(readFileSync("apps/workflows.utopia.json", "utf8")));
  const save = async (draft: Row) => {
    const toasts: string[] = [], rt = new AppRuntime(editor, undefined, { toast: (m) => void toasts.push(m), native: async () => undefined });
    await rt.run([{ patch: "/draft", with: draft }, ...(editor.utopia.actions!.save as never[])], {});
    return { flows: [rt.data.yamlIn as Row], toasts }; // handed to the engine as Apply hands it text: it approves and lists it (flow-review.test.ts)
  };
  it("saves each trigger and step as a rule the engine reads", async () => {
    expect((await save({ when: ["changed"], on: "tasks/tasks", onLabel: "Tasks", field: "done", is: "true", doSet: true, thenLabel: "✏️ Change the item", f1: "title", t1: "✓ {title}" })).flows[0])
      .toMatchObject({ when: "changed", on: "tasks/tasks", field: "done", is: "true", then: "", run: "", set: { title: "✓ {title}" }, item: {}, name: "When Tasks changes → ✏️ Change the item" });
    expect((await save({ when: ["time"], every: ["week"], at: "09:30", then: "notify", thenLabel: "Notify", text: "Weekly" })).flows[0]).toMatchObject({ when: "time", on: "", every: "week", at: "09:30", then: "notify" });
    expect((await save({ when: ["removed"], on: "tasks/tasks", run: "log/archive", thenLabel: "▶️ Run Log › Archive" })).flows[0]).toMatchObject({ when: "removed", run: "log/archive", then: "" });
    expect((await save({ when: ["battery"], power: ["below"], pct: "15", then: "notify", text: "Low" })).flows[0]).toMatchObject({ when: "battery", on: "", below: "15", above: "", charging: "", name: "When 🔋 the battery drops below 15% → …" });
    expect((await save({ when: ["battery"], power: ["unplugged"], then: "notify" })).flows[0]).toMatchObject({ charging: false, below: "" });
    expect((await save({ when: ["network"], net: ["wifi"], then: "notify" })).flows[0]).toMatchObject({ when: "network", is: "wifi" });
    expect((await save({ when: ["changed"], then: "notify" })).toasts).toEqual(["Pick what starts it (When…)"]);
    expect((await save({ when: ["time"] })).toasts).toEqual(["Pick what happens (Then…)"]);
  });
  it("saves rules on a connector (what it watches and one setting) and on a webhook (an optional field filter)", async () => {
    expect((await save({ when: ["connector"], use: "notion/rows", useLabel: "📝 Notion › Rows of a database", a1: "database", v1: "db1", then: "notify", thenLabel: "Notify", text: "{title}" })).flows[0])
      .toMatchObject({ when: "connector", on: "", use: "notion/rows", args: { database: "db1" }, name: "When 🔌 📝 Notion › Rows of a database has something new → Notify" });
    expect((await save({ when: ["connector"], then: "notify" })).toasts).toEqual(["Pick what to watch"]);
    expect((await save({ when: ["webhook"], field: "kind", is: "order", then: "notify", thenLabel: "Notify" })).flows[0]).toMatchObject({ when: "webhook", on: "", use: "", args: {}, field: "kind", is: "order", name: "When 🪝 a webhook arrives → Notify" });
  });
  it("a battery rule the editor saved fires once below its percent", async () => {
    rules((await save({ when: ["battery"], power: ["below"], pct: "15", then: "log/lines", f1: "text", t1: "Low {level}" })).flows[0]);
    for (const level of [50, 10, 8]) {
      mem.power = { level, charging: false };
      await checkWhens();
    }
    expect(list("log", "lines").slice(1).map((l) => l.text)).toEqual(["Low 10"]);
  });
});

describe("rules on the data channel", () => {
  const a = { id: "a", title: "Call", done: false };
  const texts = () => ((mem.data.get("log") as { lines?: Row[] } | undefined)?.lines ?? [{}]).slice(1).map((l) => l.text);
  const tick = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
  const done = { "@call": "eq", args: { a: { "@path": "/item/done" }, b: true } };

  it("a topic and an if filter; steps feed each other with {steps.N}", async () => {
    rules({ when: "changed", topic: "tasks.tasks", if: done, steps: [{ then: "log/lines", item: { text: "Done {title}" } }, { then: "log/lines", item: { text: "After {steps.1.text}" } }] });
    runFlows("tasks", tasks(a), tasks({ ...a, title: "Shop" })); // not done: the filter stops it
    runFlows("tasks", tasks(a), tasks({ ...a, done: true }));
    await tick();
    expect(texts()).toEqual(["Done Call", "After Done Call"]);
    expect(flowRuns()[0]).toMatchObject({ ok: true, text: "Added to Log: Done Call · Added to Log: After Done Call" });
  });

  it("an if can be JsonLogic, over item, before and steps; a bad operator fails the run", async () => {
    rules({ when: "changed", topic: "tasks.tasks", if: { and: [{ "==": [{ var: "item.done" }, true] }, { "!": { var: "before.done" } }] }, steps: [{ then: "log/lines", item: { text: "Done {title}" } }, { if: { in: ["Done", { var: "steps.1.text" }] }, do: [{ then: "log/lines", item: { text: "yes" } }] }] });
    runFlows("tasks", tasks(a), tasks({ ...a, title: "Shop" }));
    runFlows("tasks", tasks(a), tasks({ ...a, done: true }));
    await tick();
    expect(texts()).toEqual(["Done Call", "yes"]);
    mem.data.set("tasks", tasks(a));
    expect(testFlow({ id: "t", on: "tasks/tasks", if: { nope: [1] } } as never)).toMatchObject({ ok: false, text: expect.stringMatching(/Unrecognized operation/) });
  });

  it("a run step awaits the action; if/else picks a branch; a test run says it all without doing it", async () => {
    const f = { topic: "tasks.tasks", steps: [{ run: "tasks/archive", args: { what: "{title}" } }, { if: { "@path": "/steps/1/ok" }, do: [{ then: "log/lines", item: { text: "ok {steps.1.text}" } }], else: [{ then: "log/lines", item: { text: "no" } }] }] };
    rules(f);
    mem.data.set("tasks", tasks(a));
    expect(testFlow({ id: "t", ...f } as never).text).toBe("Would run Tasks › Archive · Would add to Log: no"); // the run's output isn't there in a test run
    runFlows("tasks", tasks(), tasks(a));
    await tick();
    expect(mem.runs).toEqual([["tasks", "archive", { what: "Call" }]]);
    expect(texts()).toEqual(["ok Done"]);
  });

  it("a delay keeps the rest for later; a delay inside an if is refused", async () => {
    rules({ topic: "tasks.tasks", steps: [{ delay: "10m" }, { then: "log/lines", item: { text: "Later {title}" } }] });
    runFlows("tasks", tasks(), tasks(a));
    await tick();
    expect(texts()).toEqual([]);
    await checkWhens(Date.now() + 11 * 60_000);
    await tick();
    expect(texts()).toEqual(["Later Call"]);
    await checkWhens(Date.now() + 30 * 60_000); // once
    expect(texts()).toEqual(["Later Call"]);
    mem.data.set("tasks", tasks(a));
    expect(testFlow({ id: "t", on: "tasks/tasks", steps: [{ if: true, do: [{ delay: "1m" }] }] } as never)).toMatchObject({ ok: false, text: expect.stringMatching(/delay can't sit inside an if/) });
  });

  it("an event topic (a command, an app's publish) fires its rules; a rule for another device never fires here", async () => {
    const { onTopic, deviceId } = await import("@utopia/runner/flows");
    rules({ when: "event", topic: "command.*", steps: [{ then: "log/lines", item: { text: "ran {ok}" } }] }, { topic: "tasks.tasks", device: "elsewhere", then: "log/lines", item: { text: "no" } },
      { topic: "tasks.tasks", device: deviceId(), then: "log/lines", item: { text: "here {title}" } });
    onTopic({ topic: "command.reset_app", from: "shell", data: { ok: true } });
    runFlows("tasks", tasks(), tasks(a));
    await tick();
    expect(texts()).toEqual(["ran true", "here Call"]);
  });

  it("start claims rules with no device for this one, so synced devices never run them twice", async () => {
    const { deviceId } = await import("@utopia/runner/flows");
    rules({ on: "tasks/tasks", then: "log/lines" });
    const stop = startFlows();
    expect((mem.data.get("workflows") as { flows: Row[] }).flows[0].device).toBe(deviceId());
    stop();
  });

  it("recipes come from what's installed; Ask AI drafts a rule that is only saved when added", async () => {
    const { addFlow, draftFlow, recipes } = await import("@utopia/runner/flows");
    mem.apps.set("tasks", { ...mem.apps.get("tasks")!, utopia: { ...(mem.apps.get("tasks") as UtopiaPackage).utopia, accepts: { tasks: { text: "title" } } } } as never);
    mem.apps.set("log", { ...mem.apps.get("log")!, utopia: { ...(mem.apps.get("log") as UtopiaPackage).utopia, accepts: { lines: { text: "text" } } } } as never);
    expect(recipes().map((r) => [(r.triggers as Row[])[0].entity_id, (r.actions as Row[])[0].target])).toEqual([["tasks/tasks", "log/lines"], ["log/lines", "tasks/tasks"]]);
    const ai = { reply: async () => '```json\n{"name": "Log tasks", "topic": "tasks.tasks", "then": "log/lines"}\n```' };
    const f = await draftFlow(ai, "log every new task");
    expect(f).toMatchObject({ name: "Log tasks", topic: "tasks.tasks", enabled: true });
    expect(mem.data.get("workflows")).toBeUndefined(); // nothing saved yet
    mem.apps.set("workflows", app("workflows", { flows: [] }));
    addFlow(f);
    expect((mem.data.get("workflows") as { flows: Row[] }).flows).toHaveLength(1);
    expect(recipes().map((r) => (r.triggers as Row[])[0].entity_id)).toEqual(["log/lines"]);
  });
});

describe("automations (Home Assistant's format)", () => {
  const a = { id: "a", title: "Call", done: false }, b = { id: "b", title: "Shop", done: false };
  const logs = () => list("log", "lines").slice(1).map((l) => l.text);
  const go = async (data: Row = {}) => (await import("@utopia/runner/flows")).onTopic({ topic: "command.go", from: "shell", data });
  it("one rule per trigger, conditions all must hold, actions in order with {fields} and {steps.N}", async () => {
    rules({
      alias: "Tasks to log", id: "t2l",
      triggers: [{ trigger: "state", entity_id: "tasks/tasks", event: "added" }, { trigger: "state", entity_id: "tasks/tasks", event: "changed", attribute: "done", to: true, id: "done" }],
      conditions: [{ condition: "not", conditions: [{ condition: "state", attribute: "title", state: "Skip" }] }],
      actions: [{ action: "add_item", target: "log/lines", data: { text: "{title} via {title}" } }, { action: "add_item", target: "log/lines", data: { text: "again {steps.1.text}" } }],
    });
    runFlows("tasks", tasks(a), tasks(a, b, { id: "s", title: "Skip" }));
    await vi.waitFor(() => expect(logs()).toEqual(["Shop via Shop", "again Shop via Shop"]));
    runFlows("tasks", tasks(a, b), tasks({ ...a, done: true }, b));
    await vi.waitFor(() => expect(logs()).toHaveLength(4));
    expect(flowRuns()[0].flow).toBe("Tasks to log");
  });

  it("choose, if/then/else, variables, repeat, parallel and stop", async () => {
    const say = (text: string) => ({ action: "add_item", target: "log/lines", data: { text } });
    rules({
      alias: "Flow control", id: "fc", triggers: [{ trigger: "event", event_type: "command.go" }], mode: "parallel",
      actions: [
        { variables: { who: "{name}" } },
        { choose: [{ conditions: [{ condition: "template", value_template: { "==": [{ var: "item.name" }, "x"] } }], sequence: [say("x")] }, { conditions: [{ condition: "state", attribute: "name", state: "y" }], sequence: [say("y")] }], default: [say("other {who}")] },
        { if: [{ condition: "numeric_state", attribute: "n", above: 2 }], then: [say("big")], else: [say("small")] },
        { repeat: { count: 2, sequence: [say("r{repeat.index}")] } },
        { repeat: { for_each: [{ t: "p" }, { t: "q" }], sequence: [say("e{repeat.item.t}")] } },
        { parallel: [say("par1"), { sequence: [say("par2")] }] },
        { stop: "done here" },
        say("never"),
      ],
    });
    await go({ name: "zed", n: 5 });
    await vi.waitFor(() => expect(flowRuns()[0]?.text).toBe("Stopped: done here"));
    expect(logs()).toEqual(["other zed", "big", "r1", "r2", "ep", "eq", "par1", "par2"]);
  });

  it("a delay inside an if is refused; an automation without a trigger says so", async () => {
    rules({ alias: "D", id: "d", triggers: [{ trigger: "event", event_type: "command.go" }], actions: [{ if: [true], then: [{ delay: "1m" }] }] }, { alias: "N", id: "n", actions: [{ action: "notify" }] });
    await go();
    await vi.waitFor(() => expect(flowRuns().some((r) => !r.ok && /delay can't sit inside/.test(r.text))).toBe(true));
    const flows = (mem.data.get("workflows") as { flows: never[] }).flows;
    expect(testFlow(flows[0]).ok).toBe(false);
    expect(testFlow(flows[1])).toEqual({ ok: false, text: "N: needs a trigger." });
  });

  it("mode single skips a run while one is going; a second run goes once the first is done", async () => {
    mem.apps.set("tasks", app("tasks", tasks(), { slow: [{ inc: "/n" }] }));
    let open: () => void = () => undefined;
    mem.gate = new Promise<void>((r) => (open = r));
    rules({ alias: "S", id: "s", triggers: [{ trigger: "event", event_type: "command.go" }], actions: [{ action: "run_action", target: "tasks/slow" }] });
    await go();
    await go();
    await vi.waitFor(() => expect(flowRuns()[0].text).toBe("Skipped: still running"));
    open();
    await vi.waitFor(() => expect(flowRuns()[0].text).toBe("Ran Tasks › Slow"));
    await go();
    await vi.waitFor(() => expect(flowRuns()).toHaveLength(3));
  });

  it("each item of one firing gets its run, whatever the mode; a separate trigger meanwhile is still skipped", async () => {
    let open: () => void = () => undefined;
    mem.gate = new Promise<void>((r) => (open = r));
    const made = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, title: `T${i}` }));
    rules(...["single", "restart", "queued", "parallel"].map((mode) => ({ alias: mode, id: mode, mode, ...(mode === "parallel" && { max: 5 }), triggers: [{ trigger: "state", entity_id: "tasks/tasks", event: "added" }], actions: [{ action: "run_action", target: "tasks/slow" }, { action: "add_item", target: "log/lines", data: { text: `${mode} {title}` } }] })));
    runFlows("tasks", tasks(a), tasks(a, ...made));
    runFlows("tasks", tasks(a), tasks(a, b));
    expect(flowRuns().map((r) => [r.flow, r.item, r.text])).toEqual([["parallel", "Shop", "Skipped: too many running"], ["single", "Shop", "Skipped: still running"]]);
    open();
    await vi.waitFor(() => expect(flowRuns().length).toBeGreaterThanOrEqual(50));
    for (const mode of ["single", "queued", "parallel"]) for (const m of made) expect(logs(), mode).toContain(`${mode} ${m.title}`);
    expect(logs()).toEqual(expect.arrayContaining(["restart Shop", ...made.slice(1).map((m) => `restart ${m.title}`)])); // the separate trigger ended the one going (T0), as restart says
    expect(logs()).not.toContain("restart T0");
  });

  it("a state trigger's `from` holds; one with `for` is refused in words", async () => {
    const { fromAutomation } = await import("@utopia/runner/automation");
    const rule = (t: Row) => ({ alias: "F", id: "f", triggers: [{ trigger: "state", entity_id: "tasks/tasks", attribute: "status", to: "done", ...t }], actions: [{ action: "add_item", target: "log/lines", data: { text: "{title}" } }] });
    rules(rule({ from: "review" }));
    runFlows("tasks", tasks({ ...a, status: "open" }, { ...b, status: "review" }), tasks({ ...a, status: "done" }, { ...b, status: "done" }));
    await vi.waitFor(() => expect(logs()).toEqual(["Shop"]));
    expect(fromAutomation(rule({ from: ["review", "open"] }) as never)[0].if).toBeDefined();
    for (const k of ["for", "not_from", "not_to"]) expect(() => fromAutomation(rule({ [k]: "00:05:00" }) as never), k).toThrow(`\`${k}\` isn't supported`);
  });

  it("time_pattern fires once per period; an unknown action says so", async () => {
    rules({ alias: "P", id: "p", triggers: [{ trigger: "time_pattern", minutes: "/15" }], actions: [{ action: "add_item", target: "log/lines", data: { text: "tick" } }] });
    for (const m of [1, 5, 16, 17]) await checkWhens(at(1, 8, m));
    await vi.waitFor(() => expect(logs()).toEqual(["tick"]));
    rules({ alias: "Bad", id: "bad", triggers: [{ trigger: "time", at: "08:00" }], actions: [{ action: "teleport" }] });
    expect(testFlow((mem.data.get("workflows") as { flows: never[] }).flows[0]).text).toBe('Action "teleport" isn\'t one this Utopia knows.');
  });

  it("a template trigger polls and fires on the false → true edge only", async () => {
    const seen = [{ t: 10 }, { t: 40 }, { t: 41 }, { t: 5 }, { t: 50 }];
    const real = globalThis.fetch;
    globalThis.fetch = (async () => ({ ok: true, text: async () => JSON.stringify(seen.shift()) })) as never;
    rules({ alias: "Hot", id: "hot", triggers: [{ trigger: "template", poll: { url: "https://example.com/t", every: "1m" }, value_template: { ">": [{ var: "value.t" }, 30] } }], actions: [{ action: "add_item", target: "log/lines", data: { text: "hot {t}" } }] });
    for (let i = 0; i < 5; i++) await checkWhens(at(1, 8, i * 2));
    await vi.waitFor(() => expect(logs()).toEqual(["hot 40", "hot 50"]));
    globalThis.fetch = real;
  });

  it("old rules show as automations and run the same; YAML is applied through the app's data", async () => {
    const { toAutomation, applyYaml, flowsYaml } = await import("@utopia/runner/automation");
    const old = { id: "o", name: "Old", when: "changed", on: "tasks/tasks", field: "done", is: "true", then: "log/lines", item: { text: "Done {title}" } };
    expect(toAutomation(old)).toMatchObject({ alias: "Old", triggers: [{ trigger: "state", entity_id: "tasks/tasks", event: "changed", attribute: "done", to: "true" }], actions: [{ action: "add_item", target: "log/lines", data: { text: "Done {title}" } }] });
    rules(toAutomation(old) as Row);
    runFlows("tasks", tasks(a), tasks({ ...a, done: true }));
    await vi.waitFor(() => expect(logs()).toEqual(["Done Call"]));
    const text = flowsYaml([old as never]);
    expect(text).toContain("trigger: state");
    expect(applyYaml(text, []).map((f) => f.id)).toEqual(["o"]);
    expect(applyYaml("alias: One\nid: one\ntriggers: [{trigger: time, at: '07:00'}]\nactions: [{action: notify, data: {message: hi}}]", [old as never])).toHaveLength(2);
    expect(() => applyYaml("alias: X\nid: x\nactions: []", [])).toThrow(/needs a trigger/);
    // the app saves the text into its own data: the engine applies it, clears it, and says what's wrong
    mem.apps.set("workflows", app("workflows", { flows: [], yamlIn: "", yamlErr: "" }));
    mem.data.set("workflows", { flows: [], yamlIn: "", yamlErr: "" });
    const { takeYaml } = await import("@utopia/runner/flows");
    takeYaml("alias: Y\nid: y\ntriggers: [{trigger: time, at: '07:00'}]\nactions: [{action: notify}]");
    expect((mem.data.get("workflows") as { flows: Row[] }).flows.map((f) => f.id)).toEqual(["y"]);
    expect(mem.data.get("workflows")).toMatchObject({ yamlIn: "", yamlErr: "" });
    takeYaml("alias: Z\nid: z\ntriggers: []\nactions: []");
    expect((mem.data.get("workflows") as Row).yamlErr).toMatch(/needs a trigger/);
    expect((mem.data.get("workflows") as { flows: Row[] }).flows).toHaveLength(1); // not applied
  });
});

describe("what a run records (trace.ts): the values behind each branch, each step's result, what was not reached", () => {
  const a = { id: "a", title: "Call", done: false };
  const tick = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
  it("keeps the condition's values and which way it went, and the steps done", async () => {
    rules({ when: "changed", topic: "tasks.tasks", if: { "==": [{ var: "item.done" }, true] }, steps: [{ then: "log/lines", item: { text: "Done {title}" } }, { if: { "==": [{ var: "item.priority" }, "high"] }, do: [{ then: "log/lines", item: { text: "high" } }], else: [] }, { then: "log/lines", item: { text: "end" } }] });
    runFlows("tasks", tasks(a), tasks({ ...a, done: true }));
    await tick();
    const t = flowRuns()[0].trace!;
    expect(t.ifs[0]).toMatchObject({ values: { "item.done": true }, held: true, unknown: [] });
    expect(t.ifs[1]).toMatchObject({ values: {}, unknown: ["item.priority"], held: false }); // the field was never there: the run says so
    expect(t.steps.map((s) => s.status)).toEqual(["done", "done"]);
    const { summary } = await import("@utopia/runner/trace");
    expect(summary(t)).toContain("item.done = true → yes");
    expect(summary(t)).toContain("unknown: item.priority");
  });
  it("a failure keeps the steps that ran, the one that failed, and how many were not reached", async () => {
    rules({ when: "changed", topic: "tasks.tasks", steps: [{ then: "log/lines", item: { text: "one" } }, { run: "tasks/broken" }, { then: "log/lines", item: { text: "never" } }, { then: "log/lines", item: { text: "never2" } }] });
    runFlows("tasks", tasks(a), tasks({ ...a, done: true }));
    await tick();
    const r = flowRuns()[0];
    expect(r.ok).toBe(false);
    expect(r.trace!.steps.map((s) => s.status)).toEqual(["done", "failed", "skipped", "skipped"]);
    expect((await import("@utopia/runner/trace")).summary(r.trace)).toMatch(/✓ then log\/lines · ✗ run tasks\/broken: Tasks has no list · 2 not reached/);
  });
  it("a webhook-fired run is listed in the run ledger beside the passes (K15)", async () => {
    const { makeLedger } = await import("@utopia/runner/runs");
    rules({ when: "webhook", then: "log/lines", item: { text: "hook {kind}" } });
    mem.hooks.push({ kind: "order" });
    await checkWhens();
    await tick();
    const l = makeLedger(globalThis.localStorage).list().filter((x) => x.source === "webhook");
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ ok: true, flow: "Rule 0" });
  });
  it("a webhook delivered twice within seconds runs once; two different ones run twice", async () => {
    const { firstRun } = await import("@utopia/runner/trace");
    expect([firstRun("w", { id: 1 }, undefined, 1000), firstRun("w", { id: 1 }, undefined, 3000), firstRun("w", { id: 2 }, undefined, 3000), firstRun("w", { id: 1 }, undefined, 9000)]).toEqual([true, false, true, true]);
  });
  it("a network that blinks is tried again (bounded); a real failure is not", async () => {
    const { retry } = await import("@utopia/runner/trace");
    let n = 0;
    const refused = () => new Error("fetch failed: ECONNREFUSED"); // only a request that never left: a bare "Network error" may have arrived
    expect(await retry(async () => { if (++n < 3) throw refused(); return "ok"; }, [1, 1])).toBe("ok");
    n = 0;
    await expect(retry(async () => { n++; throw refused(); }, [1, 1])).rejects.toThrow("ECONNREFUSED");
    expect(n).toBe(3);
    n = 0;
    await expect(retry(async () => { n++; throw new Error("No list"); }, [1, 1])).rejects.toThrow("No list");
    expect(n).toBe(1);
  });
  it("an app's action that had sent something is run once, also when its answer quotes a refused connection; one that sent nothing is tried again", async () => {
    vi.useFakeTimers();
    for (const [action, times] of [["answered", 1], ["unsent", 3]] as const) {
      mem.apps.set("tasks", app("tasks", { tasks: [] }, { [action]: [] })); mem.apps.set("log", app("log", { lines: [] })); mem.runs = [];
      rules({ when: "added", topic: "tasks.tasks", steps: [{ run: `tasks/${action}` }] });
      runFlows("tasks", tasks(), tasks({ id: action, title: "Milk" }));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(mem.runs.map((r) => r[1])).toEqual(Array(times).fill(action));
    }
    vi.useRealTimers();
  });
  it("a run that worked never counts as news: every inbox note but a failure, a stopped workflow or a place alert is informational", () => {
    const src = readFileSync("packages/runner/flows.ts", "utf8"), calls = [...src.matchAll(/library\.note\(\{[^\n]*/g)].map((m) => m[0]);
    expect(calls.length).toBeGreaterThanOrEqual(4);
    for (const c of calls) expect(/info: true|failed`|isn't running"/.test(c) || /^library\.note\(\{ app: "workflows", title, body \}\)/.test(c), c).toBe(true); // the place one (syncPlaces) is the person's own alert
  });
});

describe("workflow safety (guard.ts): review, irreversible steps, all-or-nothing, audit", () => {
  const a = { id: "a", title: "Call", done: false };
  const tick = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
  const lines = () => ((mem.data.get("log") as { lines?: unknown[] } | undefined)?.lines ?? []).length;
  it("a failed run puts back what it changed, and keeps what it replaced", async () => {
    const before = lines();
    rules({ when: "changed", topic: "tasks.tasks", steps: [{ then: "log/lines", item: { text: "one" } }, { run: "tasks/broken" }] });
    runFlows("tasks", tasks(a), tasks({ ...a, done: true }));
    await tick();
    const r = flowRuns()[0];
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/put back \(log\)/);
    expect(lines()).toBe(before || 1); // never saved before: back to what it showed (its starting row), not emptied
    expect((mem.data.get("log") as { lines: Row[] }).lines.map((l) => l.id)).toEqual(["l0"]);
    const { flowUndo } = await import("@utopia/runner/flows");
    expect(flowUndo()[0]).toMatchObject({ app: "log" }); // the half-done state is kept, not lost
  });
  it.each(["the app", "a full disk"])("a failed run that %s won't let put back says so, and the other apps still go back", async (who) => {
    mem.apps.set("notes", app("notes", { lines: [] })); mem.flows.add("notes");
    mem.data.set("log", { lines: [] }); mem.data.set("notes", { lines: [] });
    rules({ when: "changed", topic: "tasks.tasks", steps: [{ then: "log/lines", item: { text: "one" } }, { then: "notes/lines", item: { text: "two" } }, { run: "tasks/slow" }, { run: "tasks/broken" }] });
    let go!: () => void;
    mem.gate = new Promise<void>((r) => (go = r));
    runFlows("tasks", tasks(a), tasks({ ...a, done: true }));
    await tick();
    const save = library.save, set = localStorage.setItem, full = who === "a full disk";
    if (full) localStorage.setItem = (k: string, v: string) => { if (k === "utopia:flowUndo") throw new Error("QuotaExceededError"); set(k, v); };
    else (library as { save: unknown }).save = (id: string, d: never) => { if (id === "notes") throw new Error("You can read Notes, not change it"); return save(id, d); };
    try { go(); await tick(); } finally { (library as { save: unknown }).save = save; localStorage.setItem = set; }
    expect(flowRuns()[0]).toMatchObject({ ok: false, text: expect.stringContaining(full ? "It couldn't all be put back (notes, log)" : "It couldn't all be put back (notes)") });
    expect(list("log", "lines")).toHaveLength(full ? 1 : 0);
  });
  it("taking a failed run back keeps what the person changed while it ran", async () => {
    mem.data.set("log", { lines: [{ id: "k", text: "kept" }], note: "old" });
    let go!: () => void;
    mem.gate = new Promise<void>((r) => (go = r));
    rules({ when: "changed", topic: "tasks.tasks", steps: [{ then: "log/lines", item: { text: "one" } }, { run: "tasks/slow" }, { run: "tasks/broken" }] });
    runFlows("tasks", tasks(a), tasks({ ...a, done: true }));
    await tick();
    const d = mem.data.get("log") as { lines: Row[] };
    mem.data.set("log", { note: "new", lines: [...d.lines.map((l) => (l.id === "k" ? { ...l, text: "edited" } : l)), { id: "m", text: "mine" }] });
    go();
    await tick();
    expect(flowRuns()[0].ok).toBe(false);
    expect(mem.data.get("log")).toEqual({ note: "new", lines: [{ id: "k", text: "edited" }, { id: "m", text: "mine" }] });
  });
  it("a failed run puts the item it changed back too", async () => {
    mem.data.set("tasks", tasks({ ...a, done: true, status: "new" }));
    rules({ when: "changed", topic: "tasks.tasks", field: "done", steps: [{ set: { status: "filed" } }, { run: "log/broken" }] });
    mem.flows.add("log");
    mem.apps.set("log", app("log", { lines: [] }, { broken: [{ inc: "/n" }] }));
    runFlows("tasks", tasks({ ...a, status: "new" }), tasks({ ...a, done: true, status: "new" }));
    await tick();
    expect(flowRuns()[0].text).toMatch(/put back \(tasks\)/);
    expect(list("tasks", "tasks")[0].status).toBe("new");
  });
  it("the run says what triggered it", async () => {
    rules({ when: "changed", topic: "tasks.tasks", steps: [{ then: "log/lines", item: { text: "x" } }] });
    runFlows("tasks", tasks(a), tasks({ ...a, done: true }));
    await tick();
    expect(flowRuns()[0].by).toBe("changed");
  });
  it("one from outside, or changed since approved, doesn't run until reviewed", async () => {
    const { approve } = await import("@utopia/net/guard");
    const flow = { id: "r0", name: "Rule 0", when: "changed", topic: "tasks.tasks", steps: [{ then: "log/lines", item: { text: "x" } }] };
    mem.data.set("workflows", { flows: [{ ...flow, from: "catalog" }] });
    runFlows("tasks", tasks(a), tasks({ ...a, done: true }));
    await tick();
    expect(flowRuns()).toHaveLength(0);
    const { heldFlows } = await import("@utopia/runner/flows");
    expect(heldFlows().map((f) => f.id)).toEqual(["r0"]);
    approve({ ...flow, from: "catalog" });
    runFlows("tasks", tasks(a), tasks({ ...a, done: true }));
    await tick();
    expect(flowRuns()).toHaveLength(1);
  });
  it("an irreversible step needs a standing approval", async () => {
    const { approve } = await import("@utopia/net/guard");
    const flow = { id: "r0", name: "Rule 0", when: "changed", topic: "tasks.tasks", steps: [{ run: "tasks/send_digest" }] };
    rules(flow);
    runFlows("tasks", tasks(a), tasks({ ...a, done: true }));
    await tick();
    expect(flowRuns()[0].text).toMatch(/can't be undone/);
    approve({ ...flow }, true);
    runFlows("tasks", tasks(a), tasks({ ...a, done: true }));
    await tick();
    expect(flowRuns()[0].text).not.toMatch(/can't be undone/); // it ran
  });
});

describe("one engine, consent per caller (capabilities.run)", () => {
  it("an app always runs; the AI and outside callers need a yes for what takes something away", () => {
    expect(consent(by("app"), "tasks.delete_all").ok).toBe(true);
    expect(consent(by("ai"), "tasks.delete_all").ok).toBe(false);
    expect(consent(by("ai"), "tasks.delete_all", { approved: true }).ok).toBe(true);
    expect(consent(by("link"), "tasks.add_task").ok).toBe(true);
    expect(consent(by("link"), "tasks.clear_done").ok).toBe(false);
  });
  it("an outside caller runs only what the app declares callable", () => {
    expect(consent(by("link"), "tasks.private_thing", {}, false).ok).toBe(false);
  });
  it("a workflow needs its standing approval for steps that can't be undone", () => {
    expect(consent(by("flow"), "mailer.send_email").ok).toBe(false);
    expect(consent(by("flow"), "mailer.send_email", { standing: true }).ok).toBe(true);
    expect(consent(by("flow"), "tasks.add_task").ok).toBe(true);
  });
});
