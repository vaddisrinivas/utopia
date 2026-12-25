// @no-shell
// ADR 0066: the comparisons behind the data tools (where, order, paging, totals).
import { describe, expect, it } from "vitest";
import { WHERE_OPS, type Query, type Where } from "../spec/v3/storage";
import { matches, run, total } from "@utopia/sync/storage/base";

const ids = (rows: Record<string, unknown>[], q: Query) => run(rows as never, q).rows.map((d) => d.id);

describe("rows in memory", () => {
  it("lt, gt, lte, gte, in, prefix: numbers against numbers, text against text, a missing value never matches", () => {
    expect([...WHERE_OPS]).toEqual(["$lt", "$lte", "$gt", "$gte", "$in", "$prefix"]);
    const rows = [{ id: "a", n: 3, s: "apple" }, { id: "b", n: 1, s: "apricot" }, { id: "c", n: 2, s: "banana" }, { id: "d", s: 5 }, { id: "e", n: "3" }];
    const got = (where: Where) => ids(rows, { where });
    expect(got({ n: { $gt: 1 } })).toEqual(["a", "c"]);
    expect(got({ n: { $gte: 2, $lt: 3 } })).toEqual(["c"]);
    expect(got({ n: { $lte: 2 } })).toEqual(["b", "c"]);
    expect(got({ s: { $prefix: "ap" } })).toEqual(["a", "b"]);
    expect(got({ s: { $gt: "b" } })).toEqual(["c"]);
    expect(got({ n: { $in: [1, 3] } })).toEqual(["a", "b"]);
    expect(got({ n: { $in: [] } })).toEqual([]);
    expect(got({ s: { $prefix: "ap" }, n: { $gt: 1 } })).toEqual(["a"]);
    expect(() => got({ n: { $bogus: 1 } })).toThrow();
    expect(matches({ id: "x", v: { deep: [1] } }, { v: { deep: [1] } })).toBe(true);
  });
  it("orders (missing last, whichever way) and pages with a cursor", () => {
    const rows = [{ id: "a", n: 3, tag: "x" }, { id: "b", n: 1, tag: "y" }, { id: "c", n: 2, tag: "x" }, { id: "d", tag: "x" }];
    expect(ids(rows, { where: { tag: "x" } })).toEqual(["a", "c", "d"]);
    expect(ids(rows, { orderBy: [{ field: "n", dir: "desc" }] })).toEqual(["a", "c", "b", "d"]);
    const first = run(rows, { orderBy: [{ field: "n", dir: "asc" }], limit: 3 });
    expect(first.rows.map((d) => d.id)).toEqual(["b", "c", "a"]);
    const rest = run(rows, { orderBy: [{ field: "n", dir: "asc" }], limit: 3, cursor: first.cursor });
    expect(rest.rows.map((d) => d.id)).toEqual(["d"]);
    expect(rest.cursor).toBeUndefined();
  });
  it("totals: count, sum, avg, min, max", () => {
    const rows = [{ id: "a", n: 3 }, { id: "b", n: 1 }, { id: "c", n: 2 }, { id: "d" }];
    expect((["count", "sum", "avg", "min", "max"] as const).map((op) => total(rows, { op, field: op === "count" ? undefined : "n" }))).toEqual([4, 6, 2, 1, 3]);
    expect(total([], { op: "max", field: "n" })).toBe(0);
  });
});
