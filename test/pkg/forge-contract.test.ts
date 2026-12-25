// @utopia/forge contract: the pure transforms (collection pattern, play specs).
import { describe, expect, it } from "vitest";
import { arrays, collections, convert, rel } from "../../scripts/lib/collection";
import { SESSION, forgePlay, playVariants } from "../../scripts/lib/play";

describe("forge exports", () => {
  it("has the expected kinds", () => {
    for (const f of [arrays, collections, convert, rel, forgePlay, playVariants]) expect(typeof f).toBe("function");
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
