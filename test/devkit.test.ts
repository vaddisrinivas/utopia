// Devkit acceptance (ADR 0067, RELEASE-2.7 "Developer tools"): what a developer can do.
import { describe, expect, it } from "vitest";
import { app, call, event, path, screen, ui } from "../packages/sdk/src/index";
import { editorSchemas, hotReload, inspect, timeline } from "../packages/forge/devkit";

const def = (label = "n") => app({ name: "Tiny", description: "d", screens: [screen("home", [ui.Text("t", { text: path("/n") }), ui.Button("b", { child: "t", action: event("bump") }), ui.Column("root", { children: ["b"] })], { dataModel: { n: 1, items: [] } })], utopia: { v: 1, id: "tiny", lists: { items: {} }, computed: { "/total": { "@call": "sum", args: { list: { "@path": "/items" }, field: "n" } } }, actions: { bump: [{ set: "/n", to: call("add", { a: path("/n"), b: 1 }) }] } } as never });

describe("devkit", () => {
  it("state inspector: step back and forward through states, see what changed between them", () => {
    const t = timeline({ n: 1 });
    t.record("bump", { n: 2 });
    t.record("bump", { n: 3, seen: true });
    expect(t.back().data).toEqual({ n: 2 });
    expect(t.jump(0).data).toEqual({ n: 1 });
    expect(t.forward().data).toEqual({ n: 2 });
    expect(t.diff(0, 2)).toEqual([{ path: "/n", before: 1, after: 3 }, { path: "/seen", before: undefined, after: true }]);
  });
  it("time travel then record drops the abandoned future", () => {
    const t = timeline({ n: 1 });
    t.record("a", { n: 2 });
    t.back();
    t.record("b", { n: 9 });
    expect(t.entries.map((e) => e.label)).toEqual(["start", "b"]);
  });
  it("hot reload: a valid edit swaps the app and keeps the running data; a broken one keeps the old app", () => {
    const first = hotReload(undefined, def(), { n: 5 });
    expect(first.errors).toEqual([]);
    const edited = def();
    edited.name = "Tiny 2";
    const next = hotReload(first.file, edited, { n: 5 });
    expect(next).toMatchObject({ ok: true, data: { n: 5 }, changed: ["name"] });
    const broken = def();
    broken.screens = [...broken.screens, ...broken.screens];
    const bad = hotReload(next.file, broken, { n: 5 });
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThan(0);
    expect(bad.file).toBe(next.file);
  });
  it("debugger: why a value is what it is, and what writes it", () => {
    const file = JSON.parse(JSON.stringify(def()));
    const r = inspect(file, { total: 5, items: [{ id: "a", n: 2 }, { id: "b", n: 3 }] }, "/total");
    expect(r.sources.path).toBe("/total");
    expect(r.explained?.total).toBe(5);
  });
  it("editor support: schema map points *.utopia.json at the contracts", () => {
    const s = editorSchemas();
    expect(s.find((x) => x.fileMatch.includes("*.utopia.json"))?.url).toMatch(/app\.schema\.json$/);
  });
});
