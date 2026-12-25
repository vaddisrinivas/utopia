// @no-shell
// The checker says when a condition is text, a list or an object (it counts as "no"); `if` itself is unchanged.
import { describe, expect, it } from "vitest";
import { lint, type UtopiaPackage } from "@utopia/runtime/package";
import { v2to1 } from "@utopia/spec/src/v1to2";

const app = (cond: unknown, ifArg: unknown) => v2to1({ spec: "2", name: "T", description: "t",
  utopia: { id: "t", actions: { go: [{ op: "if", when: ifArg, then: [{ op: "toast", message: "yes" }] }] } },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { name: "Ann", tags: [], done: false, items: [{ id: "1", note: "x", ok: true }] }, components: [
    { id: "root", component: "Column", children: ["b", "l"] },
    { id: "b", component: "Button", child: "bt", action: { event: { name: "go" } }, visible: cond },
    { id: "bt", component: "Text", text: "Go" },
    { id: "l", component: "List", children: { componentId: "row", path: "/items" } },
    { id: "row", component: "Text", text: "r", visible: { "@path": "note" } },
  ] } }],
} as never) as unknown as UtopiaPackage;
const said = (p: UtopiaPackage) => lint(p).filter((w) => w.includes('counts as "no"'));

describe("a condition that is not yes or no", () => {
  it("names the place and shows the comparison", () => {
    const w = said(app({ "@path": "/name" }, { "@path": "/tags" }));
    expect(w).toHaveLength(3);
    expect(w[0]).toMatch(/^action go op 0: if is a list.*isEmpty.*\/tags/);
    expect(w[1]).toMatch(/^Button b: visible is text.*\/name/);
    expect(w[2]).toMatch(/^Text row: visible is text.*"note"/);
  });
  it("says nothing for yes/no values and comparisons", () => {
    expect(said(app({ "@path": "/done" }, { "@call": "not", args: { value: { "@path": "/done" } } })).filter((w) => !w.startsWith("Text row"))).toEqual([]);
  });
  it("reads checks, and calls that answer text", () => {
    const p = app({ "@call": "formatString", args: { value: "x" } }, { "@path": "/done" });
    (p.messages[0] as unknown as { createSurface: { components: Record<string, unknown>[] } }).createSurface.components[1]["@checks"] = [{ condition: { "@path": "/name" }, message: "m" }];
    const w = said(p);
    expect(w.join("\n")).toMatch(/Button b: visible is text/);
    expect(w.join("\n")).toMatch(/Button b: check 0 condition is text/);
  });
  it("leaves alone a place an action answers into", () => {
    const p = app({ "@path": "/done" }, { "@path": "/name" });
    (p.utopia.actions as unknown as { go: unknown[] }).go.unshift({ native: "addEvent", into: "/name" });
    expect(said(p).filter((w) => w.startsWith("action"))).toEqual([]);
  });
});
