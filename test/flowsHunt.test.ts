// Faults in workflows: an event dropped because other runs were going, list items past the twentieth, and a delayed rule edited while it waited.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UtopiaPackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web" }, AppState: { addEventListener: () => ({ remove() {} }) } })) }));
const mem = vi.hoisted(() => ({ apps: new Map<string, unknown>(), data: new Map<string, unknown>(), gate: null as null | Promise<void>, listed: [] as { id: string; item: unknown }[], since: [] as (number | undefined)[] }));
vi.mock("@utopia/runtime/connectors", async (orig) => ({ ...(await orig<object>()), watchOnce: async (_: string, __: unknown, since?: number) => (mem.since.push(since), mem.listed) }));
vi.mock("@utopia/device/device", async () => { const { changeIn } = await import("@utopia/util/libraryPort"); return {
  library: {
    change(id: string, e: never, s?: never) { return changeIn(this as never, id, e, s); },
    get: (id: string) => mem.apps.get(id) ?? null, all: () => [...mem.apps.values()], ids: () => [...mem.apps.keys()], data: (id: string) => mem.data.get(id), flows: () => true,
    note: () => undefined, inbox: () => [], onSave: () => () => undefined, onSynced: () => () => undefined,
    save(id: string, d: Record<string, unknown>) {
      const before = mem.data.get(id) as Record<string, unknown> | undefined;
      if (JSON.stringify(before) === JSON.stringify(d)) return;
      mem.data.set(id, d);
      flows.runFlows(id, before as never, d as never); // as library.save: the rules see it at once
    },
  },
  native: async () => undefined, power: async () => null, net: async () => ({ online: true, wifi: true }), onPower: () => () => undefined, onNet: () => () => undefined,
}; });
vi.mock("@utopia/runner/headless", () => ({ allowed: () => true, onRan: () => () => undefined, told: () => undefined, runHeadless: async () => (await mem.gate, { ok: true, text: "Done" }) }));
const { resetBudgets } = await import("@utopia/net/guard");
const flows = await import("@utopia/runner/flows");
const { library } = await import("@utopia/device/device");

type Row = Record<string, unknown>;
const app = (id: string, data: Row, actions: Row = {}) => ({ name: id[0].toUpperCase() + id.slice(1), description: "", utopia: { v: 1, id, actions }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "x", dataModel: data, components: [] } }] }) as unknown as UtopiaPackage;
const rules = (...all: Row[]) => mem.data.set("workflows", { flows: all.map((f, i) => ({ id: `r${i}`, name: `Rule ${i}`, ...f })) });
const list = (id: string, key: string) => ((mem.data.get(id) as Record<string, Row[]> | undefined)?.[key] ?? []);
const add = (id: string, key: string, row: Row) => library.save(id, { ...(mem.data.get(id) as object), [key]: [...list(id, key), row] } as never);
const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => {
  resetBudgets();
  mem.apps.clear();
  mem.data.clear();
  Object.assign(mem, { gate: null, listed: [], since: [] });
  mem.apps.set("tasks", app("tasks", { tasks: [] }, { slow: [{ inc: "/n" }] }));
  mem.apps.set("log", app("log", { lines: [], seen: [] }));
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
});

describe("events while runs are going", () => {
  it("are not dropped, however many runs are waiting", async () => {
    let open = () => undefined as void;
    mem.gate = new Promise<void>((r) => (open = r));
    rules({ on: "tasks/tasks", steps: [{ run: "tasks/slow" }] }, { on: "log/seen", then: "log/lines", item: { text: "Saw {title}" } });
    for (let i = 0; i < 6; i++) add("tasks", "tasks", { id: `t${i}`, title: `T${i}` });
    add("log", "seen", { id: "s1", title: "mail" });
    expect(list("log", "lines").map((l) => l.text)).toEqual(["Saw mail"]);
    open();
    await settle();
  });
  it("a rule that feeds itself still stops, also after a step that waits", async () => {
    rules({ on: "log/lines", steps: [{ run: "tasks/slow" }, { then: "log/lines", item: { text: "again" } }] });
    add("log", "lines", { id: "l1", text: "go" });
    await settle();
    expect(list("log", "lines").length).toBeGreaterThan(1);
    expect(list("log", "lines").length).toBeLessThanOrEqual(5);
  });
});

describe("a connector list", () => {
  const items = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => ({ id: `m${from + i}`, item: { title: `M${from + i}` } }));
  it("runs every new item, 20 at a check, and keeps asking from the same time until it has", async () => {
    const T = Date.UTC(2026, 11, 21);
    rules({ when: "connector", use: "gh/list", then: "log/lines", item: { text: "{title}" } });
    mem.listed = items(0, 1);
    await flows.checkWhens(T);
    mem.listed = items(0, 251);
    for (let i = 1; i <= 14; i++) (resetBudgets(), await flows.checkWhens(T + i * 6 * 60_000)); // (checks minutes apart: the run-rate budget has refilled)
    const got = list("log", "lines").map((l) => l.text);
    expect(new Set(got).size).toBe(250);
    expect(got).toHaveLength(250);
    expect(mem.since.slice(1, 4)).toEqual([T, T, T]);
  });
});

describe("a delayed rule", () => {
  const rule = (steps: Row[]) => rules({ on: "tasks/tasks", steps });
  it("that was edited while waiting does not carry on at the old position", async () => {
    rule([{ delay: "1m" }, { then: "log/lines", item: { text: "after" } }]);
    add("tasks", "tasks", { id: "t1", title: "T" });
    await settle();
    rule([{ then: "log/lines", item: { text: "new first" } }, { then: "log/lines", item: { text: "new second" } }]);
    await flows.checkWhens(Date.now() + 120_000);
    await settle();
    expect(list("log", "lines")).toEqual([]);
    expect(flows.flowRuns()[0].text).toMatch(/changed while/);
  });
  it("left alone carries on, also one saved before runs noted their rule", async () => {
    rule([{ delay: "1m" }, { then: "log/lines", item: { text: "after" } }]);
    add("tasks", "tasks", { id: "t1", title: "T" });
    await settle();
    localStorage.setItem("utopia:flowLater", JSON.stringify([...JSON.parse(localStorage.getItem("utopia:flowLater")!), { flow: "r0", at: Date.now(), item: { id: "old" }, outs: [], next: 1 }]));
    await flows.checkWhens(Date.now() + 120_000);
    await settle();
    expect(list("log", "lines").map((l) => l.text)).toEqual(["after", "after"]);
  });
});
