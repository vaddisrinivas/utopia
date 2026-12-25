// @no-shell
import { describe, expect, it } from "vitest";
import { AppRuntime } from "@utopia/runtime/runtime";
import { parsePackage } from "@utopia/runtime/package";
import app from "../apps/travel.utopia.json";

const rows = [{ id: "a", name: "Socks", trip: "t1", cat: "Clothes", done: true }, { id: "b", name: "Tent", trip: "t2", cat: "Gear", done: true }];
const open = async (trip: string) => {
  const rt = new AppRuntime(parsePackage(app), { pack: rows });
  await rt.run([{ set: "/ui/trip", to: trip }], {});
  return rt;
};
const pack = (rt: AppRuntime) => (rt.data.pack as typeof rows).map((r) => [r.id, r.done]);

describe("Travel: packing list's whole-list buttons", () => {
  it.each(["pack_clear", "pack_uncheck"])("%s does nothing without a chosen trip", async (name) => {
    const rt = await open("");
    await rt.onAction({ version: "v1.0", action: { name, surfaceId: "pack", sourceComponentId: "b59", timestamp: new Date().toISOString(), context: {} } } as never);
    expect(pack(rt)).toEqual([["a", true], ["b", true]]);
  });
  it("Remove all shown removes the chosen trip's items only", async () => {
    const rt = await open("t1");
    await rt.run(rt.pkg.utopia.actions!.pack_clear, {});
    expect(pack(rt)).toEqual([["b", true]]);
  });
});
