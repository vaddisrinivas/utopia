// @utopia/forge/sdk contract: the typed builders compile to the app JSON; problems() and validateFile() report on it.
import { describe, expect, it } from "vitest";
import { app, call, compile, demo, el, event, machine, path, problems, screen, step, ui, type AppDef } from "@utopia/forge/sdk/src";
import { validateFile } from "@utopia/forge/sdk/src/validate";

const def = (over: Partial<AppDef> = {}): AppDef => app({
  name: "Probe", description: "contract probe", utopia: { id: "probe" },
  screens: [screen("home", [ui.Column("root", { children: ["t"] }), ui.Text("t", { text: "hi" })])],
  ...over,
});

describe("sdk exports", () => {
  it("has the expected kinds", () => {
    for (const f of [el, path, call, event, screen, compile, app, problems, step, demo, machine, validateFile]) expect(typeof f).toBe("function");
    expect(typeof ui).toBe("object");
    expect(typeof ui.Text).toBe("function");
  });
});

describe("builders", () => {
  it("make plain JSON nodes", () => {
    expect(el("Text", "a", { text: "x" })).toEqual({ id: "a", component: "Text", text: "x" });
    expect(ui.Text("a", { text: "x" })).toEqual(el("Text", "a", { text: "x" }));
    expect(path("/a")).toEqual({ "@path": "/a" });
    expect(call("f", { x: 1 })).toEqual({ "@call": "f", args: { x: 1 } });
    expect(event("tap")).toEqual({ event: { name: "tap" } });
  });
});

describe("compile", () => {
  it("writes spec 2 with messages from screens, spec 3 once a v3 field is used", () => {
    const f = compile(def());
    expect(f).toMatchObject({ spec: "2", name: "Probe", utopia: { id: "probe" } });
    expect(f.messages).toHaveLength(1);
    expect(compile(def({ uses: ["tool"] })).spec).toBe("3");
  });
});

describe("problems", () => {
  it("is empty for a clean app and names duplicate ids and a demo step with no component", () => {
    expect(problems(def())).toEqual([]);
    const dup = def({ screens: [screen("home", [ui.Text("t", {}), ui.Text("t", {})])] });
    expect(problems(dup).join("\n")).toMatch(/component id t is used twice/);
    expect(problems(def({ demo: demo([step("ghost", "caption")]) })).join("\n")).toMatch(/no component "ghost"/);
  });
});

describe("validateFile", () => {
  it("returns a list of sentences (a file with no messages is not clean)", () => {
    const out = validateFile({ name: "x" });
    expect(Array.isArray(out)).toBe(true);
    expect(out.length).toBeGreaterThan(0);
  });
});
