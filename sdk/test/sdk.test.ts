// SDK (ADR 0067): typed TS compiles to the app JSON; notes written in the SDK equals apps/notes.utopia.json; spec 3 fields validate.
import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { app, call, el, compile, demo, event, machine, path, problems, screen, step, ui } from "@utopia/forge/sdk/src";
import { decompile } from "@utopia/forge/sdk/src/decompile";
import { validateFile } from "@utopia/forge/sdk/src/validate";
import tinyExample from "@utopia/forge/sdk/examples/tiny";

const tiny = (extra = {}) => app({ name: "Tiny", description: "d", screens: [screen("home", [ui.Text("t", { text: path("/n") }), ui.Button("b", { child: "t", action: event("bump") }), ui.Column("root", { children: ["b"] })], { dataModel: { n: 1 } })], utopia: { v: 1, id: "tiny", actions: { bump: [{ set: "/n", to: call("add", { a: path("/n"), b: 1 }) }] } }, ...extra });

describe("sdk", () => {
  // decompile the app file to SDK source, run it, compile: the result is the file again
  const roundTrip = (file: string) => {
    const j = JSON.parse(readFileSync(file, "utf8")), src = decompile(j).replace(/^import .*$/m, "").replace("export default app(", "return app(");
    const def = new Function("app", "screen", "ui", "el", src)(app, screen, ui, el);
    expect(compile(def)).toEqual(j);
    expect(problems(def)).toEqual([]);
    return j;
  };
  it.each(["apps/notes.utopia.json", "apps/action-items.utopia.json", "apps/system/nav.utopia.json"])("%s: decompile, run, compile equals the file", (f) => {
    const j = roundTrip(f);
    if (f === "apps/notes.utopia.json") expect(validateFile(j)).toEqual([]);
  });
  it("the docs example builds and validates", () => {
    expect(compile(tinyExample).spec).toBe("3");
    expect(problems(tinyExample)).toEqual([]);
    expect(validateFile(compile(tinyExample) as never)).toEqual([]);
  });
  it("spec 2 until a spec 3 field is used", () => {
    expect(compile(tiny()).spec).toBe("2");
    expect(validateFile(compile(tiny()) as never)).toEqual([]);
  });
  it("spec 3: logic, uses, demo, slots, components validate against spec/v3", () => {
    const a = tiny({
      logic: { sync: machine({ initial: "idle", states: { idle: { on: { bump: { target: "busy", guard: "ok", actions: "log" } } }, busy: { invoke: { src: "fetch", onDone: "idle", onError: "idle" } } } }) },
      uses: ["tool.ocr"],
      slots: { actions: { accepts: ["Button"], max: 3 } },
      components: { pill: { kind: "declarative", tree: [{ id: "x", component: "Text", text: "hi" }] } },
      demo: demo([step("b", "Tap to add one", { action: "tap", still: { caption: "One added" } })], { title: "Tour" }),
    });
    expect(compile(a).spec).toBe("3");
    expect(problems(a)).toEqual([]);
    expect(validateFile(compile(a) as never)).toEqual([]);
  });
  it("catches a bad spec 3 field, a duplicate id and a demo step with no component", () => {
    const a = tiny({ uses: ["Not An Id"], demo: demo([step("nope", "x")]) });
    expect(validateFile(compile(a) as never).join("\n")).toMatch(/uses/);
    expect(problems(a).join("\n")).toMatch(/no component "nope"/);
    expect(problems(app({ ...tiny(), screens: [screen("home", [ui.Text("t"), ui.Text("t")])] })).join("\n")).toMatch(/used twice/);
  });
  it("imports resolve against libraries", () => {
    const a = tiny({ imports: [{ from: "shared.ui", version: "^1.0.0" }] });
    expect(validateFile(compile(a) as never, [{ id: "shared.ui", version: "1.2.0", modules: { card: { components: ["Card"] } } }])).toEqual([]);
    expect(validateFile(compile(a) as never, []).join()).toMatch(/unknown library/);
  });
});
