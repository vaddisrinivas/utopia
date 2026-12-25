// Round trip (ADR 0089): every committed spec composes an app equivalent to the app it came from; negative cases are refused.
import { expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { compile } from "../scripts/lib/catalog";
import { buildSpec, makeApp } from "../scripts/spec-build.mjs";
import { decompile, diff, extras, withExtras } from "../scripts/lib/decompile";
import { compose } from "../scripts/lib/familygen.mjs";

const specs = existsSync("specs/apps") ? readdirSync("specs/apps").filter((f) => f.endsWith(".spec.json")) : [];
it("has specs", () => { expect(specs.length).toBeGreaterThan(0); });
it.each(specs)("compose(spec) + extras is equivalent to its app: %s", (f) => { // one case per app: all in one does not fit a case's time on CI
  const bad: string[] = [];
  const s = JSON.parse(readFileSync(`specs/apps/${f}`, "utf8"));
  const app = compile(JSON.parse(readFileSync(`apps/${s.variant.id}.utopia.json`, "utf8")));
  const d = diff(app, makeApp(s));
  if (d.length) bad.push(`${s.variant.id}: ${d.slice(0, 3)}`);
  if (JSON.stringify(JSON.parse(buildSpec(s))) !== JSON.stringify(JSON.parse(readFileSync(`apps/${s.variant.id}.utopia.json`, "utf8")))) bad.push(`${s.variant.id}: drift`);
  expect(bad).toEqual([]);
});
it("a spec never makes a bigger app than the hand-written one it came from (+2%)", () => {
  const big: string[] = [];
  for (const f of specs) {
    const s = JSON.parse(readFileSync(`specs/apps/${f}`, "utf8")), built = buildSpec(s).length;
    const orig = s.size as number | undefined;
    if (orig && built > orig * 1.02 + 120) big.push(`${s.variant.id}: ${built} > ${orig}`);
  }
  expect(big).toEqual([]);
});
it("refuses an app without a list or with a choice that has no options", () => {
  expect(decompile({ utopia: { id: "x", lists: {} }, messages: [] }, "tasks")).toBe("no-list");
  expect(decompile({ utopia: { id: "x", lists: { a: { k: "choice" } } }, messages: [] }, "tasks")).toBe("choice-without-options");
});
it("diff names a changed permission, a lost field and a lost action", () => {
  const a = { utopia: { id: "x", permissions: ["camera"], lists: { a: { k: "text" } }, actions: { go: [] } }, messages: [] };
  const b = { utopia: { id: "x", permissions: [], lists: { a: {} }, actions: {} }, messages: [] };
  expect(diff(a, b)).toEqual(["field:a.k", "permissions", "action:go"]);
});
it("no spec carries a whole app: every app is made by a family (a parts family or a shell family)", () => {
  const carried = specs.filter((f) => { const s = JSON.parse(readFileSync(`specs/apps/${f}`, "utf8")); return s.extras?.whole || s.variant.family === "carried" || !existsSync(`catalog/families/${s.variant.family}.template.json`); });
  expect(carried).toEqual([]);
});
it("a shell family makes the bare app and the extras lay its pieces over it", () => {
  const p = { name: "x", description: "y", utopia: { v: 1, id: "x", icon: "i", color: "#000", permissions: [], lists: {}, computed: { "/a": 1 } }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", components: [] } }] };
  const x = extras(p, compose({ family: "singleton", id: "x", name: "x", desc: "y", icon: "i", color: "#000" } as never));
  expect(withExtras(compose({ family: "singleton", id: "x", name: "x", desc: "y", icon: "i", color: "#000" } as never), { ...x, order: Object.keys(p.utopia) })).toMatchObject({ utopia: { computed: { "/a": 1 } }, messages: [{ createSurface: { surfaceId: "home" } }] });
});
it("diff names a changed seed id (saved links point at row ids)", () => {
  const m = (ids: string[]) => ({ utopia: { id: "x", lists: { a: { k: "text" } } }, messages: [{ createSurface: { surfaceId: "home", dataModel: { a: ids.map((id) => ({ id })) } } }] });
  expect(diff(m(["k1"]), m(["s1"]))).toEqual(["seed-ids:a"]);
});
it("a shortcut the app lacks or words differently is an extra; applying it gives the app's own (FAM5)", () => {
  const base = { utopia: { id: "x", permissions: [], computed: {}, actions: { new: [] }, lists: {}, contributes: { shortcuts: [{ label: "New x", action: "add_by_voice" }] } }, messages: [] };
  const own = { ...base, utopia: { ...base.utopia, contributes: { shortcuts: [{ label: "Add", action: "new" }] } } }, none = { ...base, utopia: { ...base.utopia, contributes: undefined } };
  expect(extras(own as never, base as never).shortcuts).toEqual([{ label: "Add", action: "new" }]);
  expect(withExtras(base as never, { shortcuts: [{ label: "Add", action: "new" }] }).utopia.contributes.shortcuts[0].action).toBe("new");
  expect(extras(none as never, base as never).shortcuts).toEqual([]);
  expect("contributes" in withExtras(base as never, { shortcuts: [] }).utopia).toBe(false);
  expect(extras(base as never, base as never).shortcuts).toBeUndefined();
});
