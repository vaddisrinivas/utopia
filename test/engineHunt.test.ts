// Emptying a list whose rows point at each other, an update that skips versions written both ways, and a far sound on the web.
import { describe, expect, it } from "vitest";
import { AppRuntime } from "@utopia/runtime/runtime";
import type { SceneDoc } from "@utopia/scene";
import type { UtopiaPackage } from "@utopia/runtime/package";

const app = (data: object, utopia: object) => ({ name: "A", description: "", utopia: { v: 1, id: "a", ...utopia }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "x", dataModel: data, components: [] } }] }) as unknown as UtopiaPackage;

describe("remove all", () => {
  const rows = [{ id: "p", name: "parent" }, { id: "c", name: "child", parent: "p" }];
  const rel = (to: string) => ({ relations: { parent: { to, kind: "one-to-many", onDelete: "block" } } });
  it("empties a list whose rows point at each other, parent listed first", async () => {
    const rt = new AppRuntime(app({ t: rows }, { model: { t: rel("t") } }), undefined);
    expect((await rt.run([{ remove: "/t", all: true }] as never, {})).status).toBe("ok");
    expect(rt.data.t).toEqual([]);
  });
  it("is still refused while another list uses a row", async () => {
    const rt = new AppRuntime(app({ t: rows, uses: [{ id: "u", parent: "c" }] }, { model: { t: rel("t"), uses: rel("t") } }), undefined);
    expect((await rt.run([{ remove: "/t", all: true }] as never, {})).status).not.toBe("ok");
    expect(rt.data.t).toHaveLength(2);
  });
});

describe("an update across several versions", () => {
  it("runs steps written as ops and as declared changes, keeping the data as it was", () => {
    const old = { title: "Mine", count: 1 };
    const rt = new AppRuntime(app({ name: "", count: 0, seen: false }, { dataVersion: 3, migrations: { 1: [{ inc: "/count" }], 2: [{ do: "rename", from: "/title", to: "/name" }], 3: [{ inc: "/count" }] } }), old);
    expect(rt.data).toMatchObject({ name: "Mine", count: 3, $version: 3, $backup: { $version: 0, data: old } });
  });
});
