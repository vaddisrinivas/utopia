// The watch codec and its one adapter (packages/device/watch.ts, packages/device/watchLink.ts; docs/decisions/0033-watch-companions.md).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { decodeAsk, decodeWatch, watchDone, watchGlance, watchLayout, watchSession } from "@utopia/device/watch";

const mod = vi.hoisted(() => ({ sent: [] as string[], listener: null as null | ((m: { json: string }) => void), removed: 0 }));
vi.mock("expo", async () => ({
  ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined,
  requireOptionalNativeModule: () => ({
    send: (j: string) => mod.sent.push(j),
    addListener: (_: string, f: (m: { json: string }) => void) => ((mod.listener = f), { remove: () => (mod.removed++, (mod.listener = null)) }),
  }),
}));
const { watchAsks, watchGlanceAlso, watchGlanceTo, watchTo } = await import("../packages/device/watchLink");

const msg = (o: object) => JSON.stringify({ v: 1, t: "in", ms: 1000, src: "watch", ...o });

describe("decodeWatch", () => {
  it("reads each input kind", () => {
    expect(decodeWatch(msg({ k: "btn", id: "a", down: true }))).toEqual({ v: 1, t: "in", ms: 1000, src: "watch", k: "btn", id: "a", down: true });
    expect(decodeWatch(msg({ k: "axis", id: "crown", x: 0.25 }))).toMatchObject({ k: "axis", id: "crown", x: 0.25 });
    expect(decodeWatch(msg({ k: "tap", x: 0.5, y: -0.5 }))).toMatchObject({ k: "tap", x: 0.5, y: -0.5 });
    expect(decodeWatch(msg({ k: "tilt", x: 0.1, y: 0.2 }))).toMatchObject({ k: "tilt", x: 0.1, y: 0.2 });
    expect(decodeWatch(msg({ k: "hr", bpm: 71.6 }))).toMatchObject({ k: "hr", bpm: 72 });
  });
  it("sets src to watch whatever the sender said, and drops unknown fields", () => {
    const m = decodeWatch(msg({ k: "btn", id: "b", down: false, src: "phone", name: "Sam", extra: 1 }))!;
    expect(m.src).toBe("watch");
    expect(Object.keys(m).sort()).toEqual(["down", "id", "k", "ms", "src", "t", "v"]);
  });
  it("clamps numbers into range", () => {
    expect(decodeWatch(msg({ k: "axis", id: "crown", x: 9 }))).toMatchObject({ x: 1 });
    expect(decodeWatch(msg({ k: "tilt", x: -9, y: 9 }))).toMatchObject({ x: -1, y: 1 });
    expect(decodeWatch(msg({ k: "hr", bpm: 900 }))).toMatchObject({ bpm: 255 });
  });
  it.each([
    ["not json", "{"], ["not an object", "5"], ["null", "null"],
    ["wrong version", JSON.stringify({ v: 2, t: "in", ms: 1, k: "hr", bpm: 70 })],
    ["wrong type", JSON.stringify({ v: 1, t: "layout", ms: 1 })],
    ["no clock", JSON.stringify({ v: 1, t: "in", k: "hr", bpm: 70 })],
    ["unknown kind", msg({ k: "motion", x: 0, y: 0 })],
    ["unknown button", msg({ k: "btn", id: "z", down: true })],
    ["button without down", msg({ k: "btn", id: "a" })],
    ["a number that is a string", msg({ k: "tap", x: "0.5", y: 0 })],
    ["a heart rate no heart has", msg({ k: "hr", bpm: 3 })],
    ["a heart rate that is NaN", '{"v":1,"t":"in","ms":1,"k":"hr","bpm":null}'],
    ["over 4 KB", msg({ k: "btn", id: "a", down: true, pad: "x".repeat(4100) })],
  ])("drops %s", (_, raw) => expect(decodeWatch(raw)).toBeNull());
});

describe("what the phone tells the watch", () => {
  it("lists only known parts, in a fixed order", () => expect(JSON.parse(watchLayout(["hr", "x", "buttons"]))).toEqual({ v: 1, t: "layout", parts: ["buttons", "hr"] }));
  it("lets the watch measure heart rate only inside a session that asks for it", () => {
    expect(JSON.parse(watchSession(true, true))).toEqual({ v: 1, t: "session", on: true, hr: true });
    expect(JSON.parse(watchSession(true, false)).hr).toBe(false);
    expect(JSON.parse(watchSession(false, true)).hr).toBe(false);
  });
});

describe("watchTo (the live link's way in)", () => {
  beforeEach(() => (watchTo(), (mod.sent = []), (mod.listener = null), (mod.removed = 0)));
  it("forwards checked input to the sink and tells the watch the session and its layout", () => {
    const got: unknown[] = [];
    mod.sent = [];
    watchTo((m) => got.push(m), ["buttons", "hr"]);
    expect(mod.sent.map((s) => JSON.parse(s).t)).toEqual(["session", "layout"]);
    expect(JSON.parse(mod.sent[0]).hr).toBe(true);
    mod.listener!({ json: msg({ k: "btn", id: "x", down: true }) });
    mod.listener!({ json: "junk" });
    mod.listener!({ json: msg({ k: "hr", bpm: 88 }) });
    expect(got).toMatchObject([{ k: "btn", id: "x" }, { k: "hr", bpm: 88 }]);
  });
  it("stops listening, and stops heart rate, when the session ends", () => {
    watchTo(() => undefined, ["hr"]);
    mod.sent = [];
    watchTo();
    expect(mod.removed).toBe(1);
    expect(mod.listener).toBeNull();
    expect(JSON.parse(mod.sent[0])).toEqual({ v: 1, t: "session", on: false, hr: false });
  });
  it("with no live session nothing is listening, so a reading has nowhere to go", () => expect(mod.listener).toBeNull());
});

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
