// @no-shell
import { describe, expect, it } from "vitest";
import { dataShape, flagsFor, jsonDiff, sampleValue, stateHash, treeDiff, treeShape } from "../scripts/lib/crawl";

const tree = `- heading "Fuel log" [level=1]\n- button "Add 3 fill-ups"\n- list:\n  - listitem: Honda 12.5`;

describe("crawler helpers", () => {
  it("treeShape collapses digits and drops values", () => {
    expect(treeShape(tree)).toContain('button "Add # fill-ups"');
    expect(treeShape(tree)).not.toContain("12.5");
  });
  it("stateHash ignores counters and typed values, not structure", () => {
    const a = stateHash("/app/x", tree, { items: [{ n: "a" }] });
    expect(stateHash("/app/x", tree.replace("3", "7"), { items: [{ n: "zzz" }, { n: "b" }, { n: "c" }] })).toBe(stateHash("/app/x", tree.replace("3", "7"), { items: [{ n: "q" }, { n: "r" }] }));
    expect(stateHash("/app/x", tree, { items: [{ n: "a" }] })).toBe(a);
    expect(stateHash("/app/y", tree, { items: [{ n: "a" }] })).not.toBe(a);
    expect(stateHash("/app/x", `${tree}\n- button "More"`, { items: [{ n: "a" }] })).not.toBe(a);
    expect(stateHash("/app/x", tree, { items: [] })).not.toBe(a);
  });
  it("dataShape keeps keys and types", () => {
    expect(dataShape({ b: [1, 2], a: "x" })).toEqual({ a: "string", b: ["many", "number"] });
  });
  it("treeDiff is a multiset diff", () => {
    expect(treeDiff("- a\n- b\n- b", "- b\n- c\n- b")).toEqual({ added: ["- c"], removed: ["- a"] });
  });
  it("jsonDiff lists changed leaves", () => {
    expect(jsonDiff({ a: 1, l: [1, 2] }, { a: 2, l: [1, 2, 3] })).toEqual([{ path: "/a", before: 1, after: 2 }, { path: "/l/2", before: undefined, after: 3 }]);
    expect(jsonDiff({ a: 1 }, { a: 1 })).toEqual([]);
  });
  it("sampleValue types by field", () => {
    expect(sampleValue("email", "x")).toBe("sam@example.com");
    expect(sampleValue("text", "Amount")).toBe("42");
    expect(sampleValue("text", "Name")).toBe("Sam Sample");
    expect(sampleValue("text", "Notes")).toBe("Sample text");
  });
  it("flagsFor names each problem and treats a click that changes nothing as dead", () => {
    const base = { kind: "click", errors: [], egress: [], crashed: false, ui: { added: [], removed: [] }, data: [], urlChanged: false, unlabeled: false, axe: [], overflow: [], clipped: [], shift: 0 };
    expect(flagsFor(base).map((x) => x.flag)).toEqual(["dead"]);
    expect(flagsFor({ ...base, kind: "fill" })).toEqual([]);
    expect(flagsFor({ ...base, ui: { added: ["- x"], removed: [] }, errors: ["boom"], shift: 0.3 }).map((x) => x.flag)).toEqual(["error", "shift"]);
  });
  it("flagsFor reports element-tree findings as one a11y flag", () => {
    const base = { kind: "fill", errors: [], egress: [], crashed: false, ui: { added: [], removed: [] }, data: [], urlChanged: false, unlabeled: false, axe: [], overflow: [], clipped: [], shift: 0 };
    expect(flagsFor({ ...base, a11y: ["small-target: x"] }).map((x) => x.flag)).toEqual(["a11y"]);
  });
});
