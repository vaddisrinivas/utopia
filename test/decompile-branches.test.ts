// diff(): what must stay the same between an app and the one its spec makes, every branch.
import { describe, expect, it } from "vitest";
import { diff } from "../scripts/lib/decompile";

describe("diff", () => {
  const app = (utopia: Record<string, unknown> = {}, dataModel?: unknown, ...ids: string[]) => ({ utopia: { id: "a", ...utopia }, messages: [{ createSurface: { surfaceId: "home", ...(dataModel ? { dataModel } : {}) } }, ...ids.map((surfaceId) => ({ createSurface: { surfaceId } }))] });
  const orig = app({ lists: { l: { n: "text", k: "number" } }, permissions: ["b", "a"], actions: { go: [] }, shares: ["l"], hosts: ["x.org"], computed: { "/view/t": 1 } },
    { l: [{ id: "1" }, { id: "2" }], extra: [1], notes: [{ id: "n" }], draft: {}, ui: {}, view: {} }, "add");

  it("is empty for the same app, and the new one may add", () => {
    expect(diff(orig, orig)).toEqual([]);
    const more = app({ ...orig.utopia, lists: { l: { n: "text", k: "number", z: "bool" } }, permissions: ["a", "b"], actions: { go: [], stop: [] }, shares: ["l", "m"], hosts: ["x.org", "y.org"], computed: { "/view/t": 2, "/view/u": 1 } },
      { l: [{ id: "1", n: "x" }, { id: "2" }], extra: [1], notes: [{ id: "n" }], new: [] }, "add", "more");
    expect(diff(orig, more)).toEqual([]);
    expect(diff({ utopia: { id: "a" } }, { utopia: { id: "a" } })).toEqual([]);
  });

  it("names every thing the new one lost or changed", () => {
    expect(diff(orig, app({ id: "b", lists: { l: { n: "number" } }, computed: { "/view/c": 1, "/view/c/value": 2 } }, { l: [{ id: "2" }, { id: "1" }] }))).toMatchInlineSnapshot(`
      [
        "id",
        "field:l.n",
        "field:l.k",
        "permissions",
        "action:go",
        "share:l",
        "computed-collision:/view/c",
        "host:x.org",
        "computed:/view/t",
        "surface:add",
        "seed-ids:l",
        "data:extra",
        "data:notes",
      ]
    `);
  });

  it("a list that is gone counts its rows only when the app declared it", () => {
    expect(diff(orig, { utopia: { id: "a" } })).toMatchInlineSnapshot(`
      [
        "field:l.n",
        "field:l.k",
        "permissions",
        "action:go",
        "share:l",
        "host:x.org",
        "computed:/view/t",
        "surface:home",
        "surface:add",
        "seed-ids:l",
        "data:l",
        "data:extra",
        "data:notes",
      ]
    `);
    expect(diff(app({}, { notes: [{ id: "n" }] }), app({}, {}))).toEqual(["data:notes"]);
    expect(diff(app({}, { notes: [{ id: "n" }] }), app({}, { notes: [] }))).toEqual(["seed-ids:notes"]);
  });
});
