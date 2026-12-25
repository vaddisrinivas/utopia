// @no-shell
import { beforeAll, describe, expect, it } from "vitest";
import { utopiaFunctions as U } from "@utopia/runtime/functions";
import { loadTypes } from "@utopia/runtime/typefns";
import { readFile } from "@utopia/runtime/formats/formats";

beforeAll(async () => { await loadTypes(); });
const run = (name: string, args: Record<string, unknown>) => U[name].run(args, {} as never);

describe("one reading of a written amount", () => {
  const list = [{ k: "a", v: "1,200" }, { k: "a", v: "12,50" }, { k: "a", v: "$1,200" }, { k: "a", v: "1.234" }, { k: "a", v: "" }, { k: "a", v: 7.5 }];
  it("sum and moneySum give one total", () => {
    expect(run("sum", { list, field: "v" })).toBeCloseTo(Number(run("moneySum", { list, field: "v" })), 9);
    expect(run("max", { list, field: "v" })).toBe(1200);
    expect(run("add", { a: "1,200", b: "12,50" })).toBe(1212.5);
    expect(run("gt", { a: "1,200", b: 1000 })).toBe(true);
    expect(run("add", { a: true, b: "abc" })).toBe(1);
  });
  it("an imported rating written 4,5 is kept", () => {
    expect(readFile("goodreads", 'Book Id,Title,My Rating\n1,Dune,"4,5"\n')[0]).toMatchObject({ rating: 4.5 });
    expect(readFile("letterboxd", 'Name,Rating\nDune,"3,5"\n')[0]).toMatchObject({ rating: 3.5 });
  });
});
