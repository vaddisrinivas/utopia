import { describe, expect, it } from "vitest";
import { computedOrder, type UtopiaPackage } from "../packages/runtime/package";
import { checkV1 as check } from "./support/v1";
import { AppRuntime } from "../packages/runtime/runtime";

const ev = { action: { name: "act", surfaceId: "home", sourceComponentId: "x", timestamp: "", context: {} } } as never;
const p = (path: string) => ({ "@path": path });
const fmt = (value: string) => ({ "@call": "formatString", args: { value } });
const make = (computed: Record<string, unknown>) =>
  ({
    name: "C", description: "",
    utopia: { v: 1, id: "c", computed, actions: { act: [{ add: "/items", item: { n: 2 } }] } },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [{ n: 1 }] }, components: [{ id: "root", component: "Text", text: "x" }] } }],
  }) as unknown as UtopiaPackage;

describe("computed values", () => {
  it("one that reads another sees its fresh result, whatever the declaration order", async () => {
    const pkg = make({
      "/label": fmt("${formatNumber(value: ${/stats/total})} in ${/count}"), // nested call reads /stats/total
      "/copy": { "@call": "first", args: { value: p("/stats") } }, // reading /stats reads the computed /stats/total
      "/stats/total": { "@call": "sum", args: { list: p("/items"), field: "n" } },
      "/count": { "@call": "add", args: { a: p("/stats/total"), b: 0 } },
    });
    expect(computedOrder(pkg.utopia.computed!).order).toEqual(["/stats/total", "/count", "/label", "/copy"]);
    expect(check(pkg)).toEqual([]);
    const rt = new AppRuntime(pkg, undefined);
    expect([rt.data.label, rt.data.count, rt.data.copy]).toEqual(["1 in 1", 1, { total: 1 }]);
    await rt.onAction(ev);
    expect([rt.data.label, rt.data.count, rt.data.copy, rt.failures]).toEqual(["3 in 3", 3, { total: 3 }, []]);
  });

  it("a loop is a check() error naming the paths", () => {
    const two = make({ "/a": { "@call": "add", args: { a: p("/b"), b: 1 } }, "/b": fmt("${/a}") });
    expect(check(two)).toEqual(["computed: /a and /b read each other"]);
    const three = make({ "/a": p("/b"), "/b": p("/c/x"), "/c": p("/a"), "/ok": p("/items") });
    expect(check(three)).toEqual(["computed: /a, /b and /c read each other"]);
    expect(check(make({ "/s/n": { "@call": "length", args: { value: p("/s") } } }))).toEqual(["computed: /s/n reads itself"]);
    const rt = new AppRuntime(two, undefined); // one installed before the rule still opens
    expect(rt.data.b).toBeDefined();
  });

  it("a formula that throws yields empty and is recorded once, not on every change", async () => {
    const rt = new AppRuntime(make({ "/bad": { "@call": "nope", args: { list: p("/items") } }, "/n": { "@call": "length", args: { value: p("/items") } } }), undefined);
    for (let i = 0; i < 3; i++) await rt.onAction(ev);
    expect([rt.data.bad, rt.data.n]).toEqual([undefined, 4]);
    expect(rt.failures).toEqual(["computed /bad: Unknown function nope"]);
  });
});
