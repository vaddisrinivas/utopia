// The watch codec and its one adapter (packages/device/watch.ts, packages/device/watchLink.ts; docs/decisions/0033-watch-companions.md).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { decodeAsk, watchDone, watchGlance } from "@utopia/device/watch";

const mod = vi.hoisted(() => ({ sent: [] as string[], listener: null as null | ((m: { json: string }) => void), removed: 0 }));
vi.mock("expo", async () => ({
  ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined,
  requireOptionalNativeModule: () => ({
    send: (j: string) => mod.sent.push(j),
    addListener: (_: string, f: (m: { json: string }) => void) => ((mod.listener = f), { remove: () => (mod.removed++, (mod.listener = null)) }),
  }),
}));
const { watchAsks, watchGlanceAlso, watchGlanceTo } = await import("../packages/device/watchLink");

describe("the glance and the asks (ADR 0033 update)", () => {
  const ask = (o: object) => JSON.stringify({ v: 1, t: "ask", id: "7", ...o });
  const g = { v: 1 as const, at: 5, stat: { label: "today", value: "2" }, items: Array.from({ length: 20 }, (_, i) => ({ key: `a/${i}` })), apps: Array.from({ length: 9 }, (_, i) => ({ id: `a${i}`, name: "A", icon: "", view: [{ t: "text", text: "A" }], stats: [], actions: [] })), media: [], places: [], messages: [] };
  beforeEach(() => (mod.sent.length = 0));

  it("cuts the glance to what a watch draws", () => {
    const w = JSON.parse(watchGlance(g as never));
    expect(w).toMatchObject({ v: 1, t: "glance", at: 5, stat: { value: "2" } });
    expect(w.items).toHaveLength(8);
    expect(w.apps).toHaveLength(6);
    expect(Object.keys(w.apps[0]).sort()).toEqual(["icon", "id", "name", "view"]);
    expect(JSON.parse(watchDone("7", "x".repeat(300))).text).toHaveLength(200);
  });
  it("sends the glance only when it changed", () => {
    watchGlanceTo(g as never);
    watchGlanceTo({ ...g, at: 6 } as never);
    watchGlanceTo({ ...g, stat: { label: "today", value: "3" } } as never);
    expect(mod.sent.map((j) => JSON.parse(j).t)).toEqual(["glance", "glance"]);
  });
  it("reads the asks a watch may make and nothing else", () => {
    expect(decodeAsk(ask({ do: "run", app: "water", action: "water_up" }))).toMatchObject({ id: "7", do: "run", app: "water", action: "water_up" });
    expect(decodeAsk(ask({ do: "check", app: "tasks", item: "tasks/1" }))).toMatchObject({ do: "check", item: "tasks/1" });
    expect(decodeAsk(ask({ do: "say", text: "add milk to groceries" }))).toMatchObject({ do: "say" });
    for (const bad of [ask({ do: "open", app: "x" }), ask({ do: "run", app: "x" }), ask({ do: "check", app: "x" }), ask({ do: "say" }), ask({ do: "run", app: 5, action: "a" }), ask({ do: "say", text: "x".repeat(600) }), JSON.stringify({ v: 2, t: "ask" }), "{", ask({ do: "run", app: "x", action: "y", pad: "z".repeat(4100) })])
      expect(decodeAsk(bad)).toBeNull();
  });
  it("answers each ask with a line the watch shows", async () => {
    const answers: string[] = [];
    const off = watchAsks(async (a) => (answers.push(a.do), "Done"));
    mod.listener!({ json: ask({ do: "run", app: "water", action: "water_up" }) });
    mod.listener!({ json: ask({ do: "open", app: "water" }) });
    await Promise.resolve();
    await Promise.resolve();
    expect(answers).toEqual(["run"]);
    expect(JSON.parse(mod.sent.at(-1)!)).toEqual({ v: 1, t: "done", id: "7", text: "Done" });
    off();
    expect(mod.removed).toBeGreaterThan(0);
  });
  it("also hands a changed glance to the relay mailbox of a watch on its own, until stopped", () => {
    const got: string[] = [], off = watchGlanceAlso((j) => got.push(j));
    watchGlanceTo({ v: 1, at: 1, stat: { label: "a", value: "1" }, items: [], apps: [], media: [], places: [], messages: [] });
    expect(got).toHaveLength(1);
    expect(JSON.parse(got[0])).toMatchObject({ t: "glance" });
    off();
    watchGlanceTo({ v: 1, at: 2, stat: { label: "a", value: "2" }, items: [], apps: [], media: [], places: [], messages: [] });
    expect(got).toHaveLength(1);
  });
});
