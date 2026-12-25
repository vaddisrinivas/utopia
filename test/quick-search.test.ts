// @no-shell
import { describe, expect, it } from "vitest";
import { AppRuntime } from "@utopia/runtime/runtime";
import { parsePackage } from "@utopia/runtime/package";
import app from "../apps/system/quick.utopia.json";

describe("Settings › Quick actions search", () => {
  it("finds a command by what is typed", async () => {
    const sys = () => ({ quick: { list: [], hint: "", pickable: [{ id: "new-task", title: "New task", sub: "", params: [] }, { id: "sync", title: "Sync now", sub: "", params: [] }] } });
    const rt = new AppRuntime(parsePackage(app, true), undefined, { sys });
    await rt.run([{ set: "/q", to: "task" }], {});
    expect((rt.data.hits as { id: string }[] | undefined)?.map((h) => h.id)).toEqual(["new-task"]);
    await rt.run([{ set: "/chosenId", to: "sync" }], {});
    expect([rt.data.picked, rt.data.finding]).toEqual([[{}], []]);
    expect(rt.failures).toEqual([]);
  });
});
