// @no-shell
// CSV per list: export then import gives the same items (new ids); unknown columns are skipped and listed.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { csvLists, exportCsv, parseImport, withItems } from "@utopia/import/csvApp";
import { parsePackage } from "@utopia/runtime/package";

const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const tricky = [{ id: "a", name: 'Run, "fast"\nthen stretch', done: true, streak: 1200 }, { id: "b", name: " Read ", done: false, streak: 0 }];
const strip = (l: Record<string, unknown>[]) => l.map(({ id: _, $raw: __, ...r }) => r);

describe("csv", () => {
  it("finds the lists", () => expect(csvLists(habits, undefined)).toEqual(["habits"]));

  it("round-trips commas, quotes and newlines", () => {
    const text = exportCsv(habits, { habits: tricky }, "habits");
    expect(text.split("\n")[0]).toBe("name,done,streak");
    const back = parseImport(habits, { habits: tricky }, "habits", text);
    expect(strip(back.items)).toEqual(strip(tricky));
    expect(back.items.map((i) => i.id)).not.toContain("a");
    expect(new Set(back.items.map((i) => i.id)).size).toBe(2);
    expect(back.unknown).toEqual([]);
  });

  it("matches headers in any case, coerces by type, skips and lists unknown columns", () => {
    const r = parseImport(habits, undefined, "habits", "NAME,Done,streak,colour\nSwim,yes,\"1,200\",red\nWalk,no,x,blue\n");
    expect(r.mapped).toEqual(["name", "done", "streak"]);
    expect(r.unknown).toEqual(["colour"]);
    expect(r.items.map((i) => i.$raw)).toEqual([{ columns: { colour: "red" }, original: { done: "yes", streak: "1,200" } }, { columns: { colour: "blue" }, original: { done: "no" } }]); // kept, not dropped
    expect(strip(r.items)).toEqual([{ name: "Swim", done: true, streak: 1200 }, { name: "Walk", done: false, streak: "x" }]);
  });

  it("refuses a file with no matching column", () => expect(() => parseImport(habits, undefined, "habits", "foo,bar\n1,2")).toThrow(/No column matches/));

  it("appends or replaces", () => {
    const d = { habits: tricky }, items = [{ id: "n", name: "New" }];
    expect((withItems(d, "habits", items, "append").habits as unknown[]).length).toBe(3);
    expect(withItems(d, "habits", items, "replace").habits).toEqual(items);
  });
});
