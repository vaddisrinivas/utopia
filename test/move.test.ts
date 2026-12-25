// @no-shell
import { describe, expect, it } from "vitest";
import { check, type UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

const pkg = {
  name: "Order", description: "",
  utopia: { v: 1, id: "order", actions: { up: [{ move: "/items", id: { "@path": "/$event/id" }, by: -1 }], down: [{ move: "/items", id: { "@path": "/$event/id" }, by: 2 }] } },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1",
    dataModel: { items: [{ id: "a" }, { id: "b" }, { id: "c" }] }, components: [{ id: "root", component: "Text", text: "x" }] } }],
} as unknown as UtopiaPackage;

describe("move op", () => {
  it("reorders a list item up or down, stopping at the ends", async () => {
    expect(check(pkg).filter((e) => /move/.test(e))).toEqual([]);
    const rt = new AppRuntime(pkg, undefined, {});
    const fire = (name: string, id: string) => rt.onAction({ action: { name, surfaceId: "home", sourceComponentId: "x", timestamp: "", context: { id } } } as never);
    const order = () => (rt.data.items as { id: string }[]).map((i) => i.id).join("");
    await fire("up", "c");
    expect(order()).toBe("acb");
    await fire("up", "a"); // already first
    expect(order()).toBe("acb");
    await fire("down", "a"); // past the end: lands last
    expect(order()).toBe("cba");
    await fire("up", "zzz"); // unknown id: nothing moves
    expect(order()).toBe("cba");
    expect(rt.failures).toEqual([]);
  });

  it("an app update's new defaults fill in under saved data, which wins", () => {
    const withCfg = { ...pkg, messages: [{ ...(pkg.messages[0] as object), createSurface: { ...(pkg.messages[0] as { createSurface: object }).createSurface, dataModel: { items: [], cfg: { rounds: "1", until: "06:30" } } } }] } as unknown as UtopiaPackage;
    const rt = new AppRuntime(withCfg, { items: [{ id: "a" }], cfg: { until: "07:00" } }, {});
    expect(rt.data.cfg).toEqual({ rounds: "1", until: "07:00" });
    expect(rt.data.items).toEqual([{ id: "a" }]);
  });
});
