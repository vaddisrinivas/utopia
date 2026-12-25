// @no-shell
import { describe, expect, it, vi } from "vitest";
import { lint, parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

const app = (utopia: Record<string, unknown>, text: unknown = "hi") => parsePackage({
  name: "T", description: "d", utopia: { v: 1, id: "t", ...utopia },
  messages: [
    { version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [], d: "", n: "" }, components: [{ id: "root", component: "Text", text }] } },
  ],
}, false, true);

describe("unknown function (RUN-N5)", () => {
  const bad = app({ computed: { "/n": { "@call": "formatString", args: { value: "${summ(of: 1)}" } } }, functions: { mine: { params: [], body: 1 } } }, { "@call": "totl", args: {} });
  it("the author check names it", () => {
    const w = lint(bad).join("\n");
    expect(w).toContain('unknown function "totl"');
    expect(w).toContain('unknown function "summ"');
  });
  it("known, own and built-in functions are not reported", () => {
    expect(lint(app({ functions: { mine: { params: [], body: 1 } } }, { "@call": "formatString", args: { value: "${mine()} \\${no()} ${formatDate(value: ${/d}, format: 'y')}" } })).join()).not.toContain("unknown function");
  });
  it("the person is told, not shown a silent blank", async () => {
    const toast = vi.fn();
    new AppRuntime(bad, undefined, { toast });
    await Promise.resolve();
    expect(toast).toHaveBeenCalledWith(expect.stringContaining("totl"));
  });
});

describe("a missing id (RUN-N8)", () => {
  const list = app({ state: {}, actions: { drop: [{ remove: "/items", id: { "@path": "/$event/id" } }], edit: [{ patch: "/items", id: { "@path": "/$event/id" }, with: { a: 2 } }], up: [{ move: "/items", id: { "@path": "/$event/id" }, by: -1 }] } });
  it.each(["drop", "edit", "up"])("%s does not answer ok", async (name) => {
    const save = vi.fn(), rt = new AppRuntime(list, { items: [{ id: "x", a: 1 }] }, { save });
    const r = await rt.call(name, { id: "nope" });
    expect(r.status).toBe("rejected");
    expect(r.errors.join()).toContain("nope");
    expect(rt.read("/items")).toEqual([{ id: "x", a: 1 }]);
    expect((await rt.call(name, { id: "x" })).status).toBe("ok");
  });
});

describe("data from another app version (A-M6)", () => {
  const v2 = app({ dataVersion: 2, migrations: { "2": [{ do: "rename", from: "/d", to: "/n" }] } });
  it("older data is migrated when the app opens it; newer data is left alone", () => {
    expect(new AppRuntime(v2, { d: "old" }).read("/n")).toBe("old");
    expect(new AppRuntime(v2, { $version: 3, d: "new" }).read("/d")).toBe("new");
  });
});

describe("removing a row that is not there has reached its goal", () => {
  const put = { add: "/items", item: { id: { "@path": "/$event/id" }, a: 9 } };
  const list = app({ state: {}, actions: {
    again: [{ remove: "/items", id: { "@path": "/$event/id" } }, put],
    edit: [{ patch: "/items", id: "nope", with: { a: 2 } }, put],
  } });
  const open = () => new AppRuntime(list, { items: [{ id: "x", a: 1 }] }, {});
  it("remove-then-append answers ok on the first run", async () => {
    expect((await open().call("again", { id: "new" })).status).toBe("ok");
  });
  it("a patch of a missing row beside another change stays partial", async () => {
    expect((await open().call("edit", { id: "new" })).status).toBe("partial");
  });
});
