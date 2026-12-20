// WID1: a widget as a small spec (the model fills it, compose expands it), buttons that run app actions, multi-app reads, share/import, 10 eval cases.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
const ran = vi.hoisted(() => [] as unknown[]);
vi.mock("../packages/device/device", () => ({ library: { get: (id: string) => ({ name: id, description: "", messages: [], utopia: { id } }), all: () => [], data: () => ({}) } }));
vi.mock("../packages/device/quick", () => ({ askOf: (a: string, t?: string, args?: object) => ({ a, t, args }), runQuick: async (q: { ask: unknown }) => (ran.push(q.ask), { ok: true, text: "done" }) }));
const S = await import("../packages/device/widgetSpec");
const W = await import("../packages/device/widgets");

const spec = (o: object = {}) => S.WidgetSpec.parse({ title: "Water", kind: "counter", reads: [{ app: "water", path: "/glasses" }], ...o });
beforeEach(() => { store.clear(); ran.length = 0; });

describe("widget spec", () => {
  it("is strict JSON Schema for the model, and fills defaults", () => {
    const j = S.specJsonSchema() as { additionalProperties: boolean; properties: { kind: { enum: string[] } } };
    expect(j.additionalProperties).toBe(false);
    expect(j.properties.kind.enum).toEqual(["counter", "tasks", "countdown", "ring", "chart"]);
    expect(spec().sizes).toEqual(["s", "m"]);
  });
  it("composes to a widget the one checker accepts, for every kind", () => {
    for (const kind of ["counter", "tasks", "countdown", "ring", "chart"] as const) {
      const w = S.compose(spec({ kind, goal: 10 }), "water");
      expect(W.checkWidget(w, { granted: () => true })).toMatchObject({ ok: true });
    }
  });
  it("reads several apps in one widget", () => {
    const w = S.compose(spec({ kind: "countdown", reads: [{ app: "travel", path: "/trip/date" }, { app: "money", path: "/balance", label: "Budget" }] }), "trip");
    expect(w.sources?.map((s) => s.app)).toEqual(["travel", "money"]);
    expect(W.checkWidget(w, { granted: (a) => a === "travel" })).toMatchObject({ ok: false, text: expect.stringContaining("money") });
    expect(W.checkWidget(w, { granted: () => true }).ok).toBe(true);
  });
  it("a button needs its app to be the widget's source; confirm and look carry through", () => {
    const w = S.compose(spec({ button: { label: "+1", app: "water", action: "add", confirm: true }, look: { radius: 20, tint: "wallpaper" } }), "water");
    expect(w.buttons).toEqual([{ label: "+1", app: "water", action: "add", confirm: true }]);
    expect(w.look).toMatchObject({ radius: 20, tint: "wallpaper" });
    expect(W.checkWidget({ ...w, buttons: [{ label: "x", app: "other", action: "a" }] }, { granted: () => true })).toMatchObject({ ok: false, text: expect.stringContaining("other") });
    expect(W.checkWidget({ ...w, look: { radius: 9999 } }, { granted: () => true }).ok).toBe(false);
  });
  it("is backward compatible: a widget without the new fields still checks", () => {
    const old = W.build({ title: "Cash", sources: [{ app: "money", paths: ["/balance"] }], layout: "stat" });
    expect(old.buttons).toBeUndefined();
    expect(W.checkWidget(old, { granted: () => true }).ok).toBe(true);
  });
});

describe("describe a widget", () => {
  it("one model call fills the spec; a bad reply is retried once, then explained", async () => {
    const good = JSON.stringify(spec());
    expect(await S.fromSentence({ name: "m", reply: async () => good }, "water tracker", "water")).toMatchObject({ ok: true });
    let n = 0;
    const bad = await S.fromSentence({ name: "m", reply: async () => (n++, "{}") }, "x", "water");
    expect(bad).toMatchObject({ ok: false });
    expect(n).toBe(2);
  });
  it("the 10 eval cases each compose to a checked widget from a scripted spec", () => {
    const cases = JSON.parse(readFileSync("eval/widgets/prompts.json", "utf8")) as { id: string; kind: never; apps: string[]; button: boolean }[];
    expect(cases).toHaveLength(10);
    for (const c of cases) {
      const s = S.WidgetSpec.parse({ title: c.id, kind: c.kind, reads: c.apps.map((app) => ({ app, path: "/v" })), ...(c.button && { button: { label: "Go", app: c.apps[0], action: "go" } }) });
      expect(W.checkWidget(S.compose(s, c.apps[0]), { granted: () => true }), c.id).toMatchObject({ ok: true });
    }
  });
});

describe("tap round trip", () => {
  it("runs the app's action through the quick-action path, no launch, and a confirm button needs a second tap", async () => {
    const w = S.compose(spec({ button: { label: "+1", app: "water", action: "add", args: { n: "1" }, confirm: true } }), "water");
    const t = S.tapper();
    expect(await t.tap(w, 0, 1000)).toEqual({ ok: true, text: "Tap again: +1", pending: true });
    expect(ran).toHaveLength(0);
    expect(await t.tap(w, 0, 2000)).toMatchObject({ ok: true, text: "done" });
    expect(ran).toEqual([{ a: "water/add", t: undefined, args: { n: "1" } }]);
    expect(await t.tap(w, 0, 99000)).toMatchObject({ pending: true }); // the confirm window ended
  });
  it("a plain button runs at once and tells listeners to redraw", async () => {
    const w = S.compose(spec({ button: { label: "+1", app: "water", action: "add" } }), "water"), seen: number[] = [];
    const t = S.tapper(); t.onDone(() => seen.push(1));
    await t.tap(w, 0, 1);
    expect(ran).toHaveLength(1);
    expect(seen).toEqual([1]);
  });
});

describe("share", () => {
  it("exports JSON with no data or grants; import re-asks every app", () => {
    const w = S.compose(spec({ reads: [{ app: "travel", path: "/d" }, { app: "money", path: "/b" }], kind: "countdown" }), "x");
    W.grants.set(w.id, "money", true);
    const out = W.shareOut(w);
    expect(out).not.toContain("grant");
    const back = W.shareIn(out);
    expect(back).toMatchObject({ ok: true, needs: ["travel", "money"] });
    expect(W.shareIn("{}")).toMatchObject({ ok: false });
  });
});

describe("phone widget data", () => {
  it("counts opt-in AI calls per widget per day, and the cap holds", async () => {
    const { aiUse } = await import("../packages/device/aiBudget");
    const d1 = Date.UTC(2026, 11, 17, 10), d2 = Date.UTC(2026, 11, 18, 10);
    expect([aiUse.take("w", 2, d1), aiUse.take("w", 2, d1), aiUse.take("w", 2, d1)]).toEqual([true, true, false]);
    expect(aiUse.left("w", 2, d1)).toBe(0);
    expect(aiUse.left("other", 2, d1)).toBe(2);
    expect(aiUse.left("w", 2, d2)).toBe(2); // a new day
  });
});

describe("example previews", () => {
  it("a draft shows its sample data until something real can be read; saving drops the sample", () => {
    const w = S.exampleDef("water")!;
    expect(W.dataFor(w, undefined)).toEqual({ water: { glasses: 5 } });
    W.grants.set(w.id, "water", true);
    const saved = W.custom.save(w);
    expect(saved.sample).toBeUndefined();
    expect(S.exampleFor("a water tracker please")?.id).toBe("water");
    expect(S.exampleFor("zzz")).toBeUndefined();
    expect(S.gridTiles().map((t) => t.id)).toEqual(["water", "tasks", "trip", "reading", "caffeine", "focus"]);
    expect(S.gridTiles().every((t) => W.checkWidget(JSON.parse(t.json), { granted: () => true }).ok)).toBe(true); // every tile is a valid widget with its own sample data
  });
});
