// @utopia/forge contract: the pure transforms (collection pattern, play specs, devkit time travel and diffs).
import { describe, expect, it } from "vitest";
import { arrays, collections, convert, rel } from "@utopia/forge/collection";
import { changes, hotReload, inspect, timeline } from "@utopia/forge/devkit";
import { SESSION, forgePlay, playVariants } from "@utopia/forge/play";

describe("forge exports", () => {
  it("has the expected kinds", () => {
    for (const f of [arrays, collections, convert, rel, changes, hotReload, inspect, timeline, forgePlay, playVariants]) expect(typeof f).toBe("function");
    expect(typeof SESSION).toBe("object");
    expect(Object.keys(SESSION).sort()).toEqual(["party", "quest", "story"]);
  });
});

describe("collection", () => {
  it("rel keeps relative paths only", () => {
    expect(rel({ "@path": "name" })).toBe("name");
    expect(rel({ "@path": "/abs" })).toBeNull();
    expect(rel("x")).toBeNull();
  });
  it("leaves a document without lists untouched", () => {
    const doc = { messages: [{ components: [{ id: "t", component: "Text", text: "x" }] }] };
    expect(collections(structuredClone(doc))).toEqual(doc);
    expect(convert([{ id: "t", component: "Text" }], [], "x")).toBe(0);
  });
});

describe("devkit", () => {
  it("changes lists differing paths, descending into objects", () => {
    expect(changes({ a: { b: 1, c: 2 } }, { a: { b: 1, c: 3 } })).toEqual([{ path: "/a/c", before: 2, after: 3 }]);
    expect(changes({ a: 1 }, { a: 1 })).toEqual([]);
  });
  it("timeline records, steps back and forward, and drops the abandoned future", () => {
    const t = timeline({ n: 0 });
    t.record("inc", { n: 1 }); t.record("inc", { n: 2 });
    expect(t.back().data).toEqual({ n: 1 });
    expect(t.forward().data).toEqual({ n: 2 });
    t.back(); t.record("reset", { n: 9 });
    expect(t.entries.map((e) => e.label)).toEqual(["start", "inc", "reset"]);
    expect(t.diff(0, 2)).toEqual([{ path: "/n", before: 0, after: 9 }]);
  });
});
