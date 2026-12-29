// @no-shell
import { describe, expect, it } from "vitest";
import { tree } from "@utopia/runtime/treerows";
import { utopiaFunctions as U } from "@utopia/runtime/functions";

const rows = [
  { id: "a", name: "Trip" }, { id: "b", name: "Pack", parent: "a" }, { id: "c", name: "Socks", parent: "b" },
  { id: "d", name: "Book", parent: "a" }, { id: "e", name: "Home" }, { id: "f", name: "Lost", parent: "gone" },
];
const shape = (l: Record<string, unknown>[]) => l.map((r) => `${"-".repeat(Number(r.depth))}${r.id}`);

describe("tree rows", () => {
  it("lists children after their parent, with depth and parent", () => {
    const t = tree(rows);
    expect(shape(t)).toEqual(["a", "-b", "--c", "-d", "e", "f"]);
    expect(t[1]).toMatchObject({ id: "b", depth: 1, parent: "a", hasChildren: true, collapsed: false });
    expect(t[5]).toMatchObject({ id: "f", parent: null }); // a missing parent makes a root
  });
  it("hides what is under a collapsed row, by the ids listed or a flag on the row", () => {
    expect(shape(tree(rows, "parent", ["a"]))).toEqual(["a", "e", "f"]);
    expect(tree(rows, "parent", ["a"])[0]).toMatchObject({ collapsed: true });
    expect(shape(tree(rows.map((r) => (r.id === "b" ? { ...r, collapsed: true } : r))))).toEqual(["a", "-b", "-d", "e", "f"]);
  });
  it("uses another parent field, keeps the siblings in list order and survives a cycle", () => {
    expect(shape(tree([{ id: "1", up: "2" }, { id: "2", up: "1" }, { id: "3", up: "1" }], "up"))).toEqual(["1", "-2", "-3"]);
    expect(tree([{ id: "1", up: "2" }, { id: "2", up: "1" }], "up")).toHaveLength(2);
    expect(shape(tree([{ id: "x", p: "r" }, { id: "y", p: "r" }, { id: "r" }], "p"))).toEqual(["r", "-x", "-y"]);
    expect(tree(undefined)).toEqual([]);
  });
  it("is a formula", () => expect(U.tree.run({ list: rows, collapsed: ["a"] }, {} as never)).toHaveLength(3));
});
it("shows every row that has no id, and reads a long list at once", () => {
  expect(tree([{ n: 1 }, { n: 2 }]).map((r) => [r.n, r.depth])).toEqual([[1, 0], [2, 0]]);
  const long = Array.from({ length: 30_000 }, (_, i) => ({ id: String(i) })), t = performance.now();
  expect(tree(long)).toHaveLength(30_000);
  expect(performance.now() - t).toBeLessThan(1000); // was 2.7 s: every row copied the list so far
});
