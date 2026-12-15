import { describe, expect, it } from "vitest";
import { CATALOG_ID, lint, type UtopiaPackage } from "../packages/runtime/package";
import { checkV1 as check } from "./support/v1";

const app = (over: { utopia?: object; components?: object[]; surface?: string } = {}): UtopiaPackage => ({
  name: "T", description: "t", messages: [{ version: "1.0", createSurface: { surfaceId: over.surface ?? "home", catalogId: CATALOG_ID, dataModel: { x: 0, v0: 0, items: [{ id: "a", title: "A" }] }, components: [{ id: "root", component: "Column", children: ["list"] }, { id: "list", component: "List", children: { componentId: "row", path: "/items" } }, { id: "row", component: "Row", children: ["t", "b"] }, { id: "t", component: "Text", text: { "@path": "title" } }, { id: "b", component: "Button", child: "bt", action: { event: { name: "edit" } } }, { id: "bt", component: "Text", text: "Edit" }, ...(over.components ?? [])] } }] as never,
  utopia: { v: 1, id: "t", actions: { edit: [{ set: "/x", to: 1 }] }, ...over.utopia },
} as UtopiaPackage);
const warn = (p: UtopiaPackage, re: RegExp) => lint(p, undefined, /List list|levels/.test(String(re))).filter((w) => re.test(w));

describe("authoring lint", () => {
  it("warns about a row button whose fixed label is the same on every row", () => {
    const p = app();
    expect(check(p)).toEqual([]);
    expect(warn(p, /List list/)).toEqual([]); // no label of its own: nothing said twice
    (p.messages[0] as any).createSurface.components.find((c: any) => c.id === "b")["@accessibility"] = { label: "Edit" };
    expect(warn(p, /List list/)).toEqual([expect.stringContaining("b has the same label on every row")]);
  });
  it("accepts a button whose label names the row", () => {
    const p = app();
    (p.messages[0] as any).createSurface.components.find((c: any) => c.id === "b")["@accessibility"] = { label: "Edit ${title}" };
    expect(warn(p, /List list/)).toEqual([]);
    const q = app();
    (q.messages[0] as any).createSurface.components.find((c: any) => c.id === "bt").text = { "@path": "title" };
    expect(warn(q, /List list/)).toEqual([]);
  });
  it("warns on titles or positions used as screen ids, not on keys", () => {
    expect(warn(app({ surface: "Mes Courses" }), /^screen/)).toHaveLength(1);
    expect(warn(app({ surface: "screen2" }), /^screen/)[0]).toMatch(/positional/);
    expect(warn(app({ surface: "home" }), /^screen/)).toEqual([]);
  });
  it("warns on deep nesting, long call chains and a computed that reads too much", () => {
    const deep = (n: number): object[] => (n ? [{ if: true, then: deep(n - 1) }] : [{ set: "/x", to: 1 }]);
    const chain = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`c${i}`, i < 5 ? [{ call: `c${i + 1}` }] : [{ set: "/x", to: 1 }]]));
    const computed = { "/sum": { "@call": "add", args: { a: Object.fromEntries([]) , b: Array.from({ length: 21 }, (_, i) => ({ "@path": `/v${i}` })) } } };
    const p = app({ utopia: { actions: { edit: deep(9), ...chain, loop: [{ call: "c0" }] }, computed } });
    const w = lint(p, undefined, true).join("\n");
    expect(w).toMatch(/action edit: \d+ levels/);
    expect(w).toMatch(/action loop: calls \d+ actions deep/);
    expect(w).toMatch(/computed \/sum: reads 21 different values/);
    expect(warn(app(), /levels|deep|reads \d+ different/)).toEqual([]);
  });
  it("lets your own keys through: x-<vendor>- and reverse-DNS names, not bare ones", () => {
    const p = app({ utopia: { "x-acme-flow": 1, "com.example.thing": {}, mystery: 2 } });
    expect(check(p)).toEqual([]);
    expect(warn(p, /unknown key/)).toEqual([expect.stringContaining('"mystery"; use ')]);
    expect(warn(p, /unknown key/)[0]).toContain("x-<you>-mystery");
  });
  it("flags calls that can't mean what they say (U073)", () => {
    const call = (name: string, args: object) => ({ "@call": name, args });
    const p = app({ utopia: { lists: { items: { id: "id", title: "text", qty: "number", code: "id" } }, computed: {
      "/a": call("add", { a: { "@path": "/title0" }, b: 1 }), "/b": call("add", { x: 1, a: 1 }), "/c": call("sum", { list: { "@path": "/items" }, field: "title" }),
      "/d": call("sum", { list: { "@path": "/items" }, field: "nope" }), "/e": call("sum", { list: { "@path": "/items" }, field: "code" }), "/f": call("eq", { a: { "@path": "/title0" }, b: 3 }),
      "/ok": call("sum", { list: { "@path": "/items" }, field: "qty" }), "/ok2": call("add", { a: { "@path": "/v0" }, b: "2" }) } } });
    (p.messages[0] as any).createSurface.dataModel.title0 = "Hello";
    (p.messages[0] as any).createSurface.dataModel.items = [];
    const w = lint(p).join("\n");
    expect(w).toContain("add: a is text (/title0), not a number");
    expect(w).toContain('add: no argument "x"');
    expect(w).toContain("sum: title is text, not a number");
    expect(w).toContain('sum: items has no field "nope"');
    expect(w).toContain("sum: code is an id, which is never summed");
    expect(w).toContain("eq: compares text with number");
    expect(w.split("\n")).toHaveLength(6); // /ok and /ok2 say nothing
  });
});
