// @no-shell
// Explain a number: the rows behind a total, what was left out, what a missing value counted as, where it comes from, a what-if that saves nothing, rows that look off.
import { expect, it } from "vitest";
import { explainValue, oddRows, sourceLines, sources, whatIf } from "@utopia/runtime/explain";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

const items = [
  { id: "a", title: "Rent", amount: 900, kind: "fixed" },
  { id: "b", title: "Food", amount: 120, kind: "variable" },
  { id: "c", title: "Gym", amount: "", kind: "variable" },
  { id: "d", title: "Bike", amount: 50, kind: "fixed" },
];
const pkg = {
  name: "Budget", description: "",
  utopia: { v: 1, id: "budget", lists: { items: { title: "text", amount: "number", kind: "choice" } },
    computed: { "/total": { "@call": "sum", args: { list: { "@path": "/items" }, field: "amount" } },
      "/fixed": { "@call": "sum", args: { list: { "@call": "filter", args: { list: { "@path": "/items" }, where: { kind: "fixed" } } }, field: "amount" } },
      "/n": { "@call": "count", args: { list: { "@path": "/items" }, where: { kind: "variable" } } },
      "/half": { "@call": "div", args: { a: { "@path": "/fixed" }, b: 2 } } },
    actions: { add: [{ add: "/items", item: { title: "x" } }], clear: [{ set: "/other", to: 1 }] } },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items }, components: [{ id: "root", component: "Text", text: "x" }] } }],
} as unknown as UtopiaPackage;
const data = () => new AppRuntime(pkg, { items }, { save: () => undefined }, true).data as never;

it("a plain total: every row counted, the one with no amount flagged as missing (sum skips it)", () => {
  const e = explainValue(pkg, data(), "/total")!;
  expect(e).toMatchObject({ fn: "Total", field: "amount", total: 1070 }); // plain words by default (ADR 0064)
  expect(e.counted.map((r) => r.label)).toEqual(["Rent", "Food", "Gym", "Bike"]);
  expect(e.left).toEqual([]);
  expect(e.defaulted.map((r) => r.label)).toEqual(["Gym"]);
});
it("a filtered total lists what counted and what the filter left out", () => {
  const e = explainValue(pkg, data(), "/fixed")!;
  expect(e.counted.map((r) => r.label)).toEqual(["Rent", "Bike"]);
  expect(e.left.map((r) => r.label)).toEqual(["Food", "Gym"]);
});
it("a count with its own where does the same", () => {
  const e = explainValue(pkg, data(), "/n")!;
  expect([e.counted.map((r) => r.label), e.left.map((r) => r.label)]).toEqual([["Food", "Gym"], ["Rent", "Bike"]]);
});
it("a value that is not an aggregate explains nothing", () => expect(explainValue(pkg, data(), "/half")).toBeNull());

it("where a number comes from: the values and lists it reads and the actions that write them, in words", () => {
  const s = sources(pkg, "/half");
  expect(sourceLines(s)).toEqual(["Half", "  Fixed", "    Items"]); // plain: no paths, kinds or action names
  const mem: Record<string, string> = { "utopia:debug": "1" };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => mem[k] ?? null } });
  expect(sourceLines(s)).toEqual(["/half (computed)", "  /fixed (computed)", "    /items (list; written by add)"]); // Debug on: the developer detail
  expect(explainValue(pkg, data(), "/total")!.fn).toBe("sum");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: undefined });
  expect(sources(pkg, "/other")).toMatchObject({ kind: "value", actions: ["clear"] });
});

it("what-if runs on a copy: shows what changes, saves nothing", () => {
  const before = JSON.stringify(items);
  expect(whatIf(pkg, { items } as never, "/items/0/amount", 1000)).toEqual(expect.arrayContaining([{ path: "/total", before: 1070, after: 1170 }, { path: "/fixed", before: 950, after: 1050 }]));
  expect(JSON.stringify(items)).toBe(before);
});

it("odd rows: a number field with text, a date in another format, a choice spelled two ways, stray spaces — with the row as the example", () => {
  const rows = [{ id: "1", n: 5, d: "2026-01-02", k: "Food" }, { id: "2", n: 6, d: "2026-01-03", k: "Food" }, { id: "3", n: "six?", d: "03/01/2026", k: "food" }, { id: "4", n: 7, d: "2026-02-01", k: "Food " }, { id: "5", n: 8, d: "2026-02-02", k: "Food" }];
  const odd = oddRows(rows.map((r, i) => ({ ...r, title: `Row ${i + 1}` })));
  expect(odd.map((o) => `${o.field}:${o.row}`).sort()).toEqual(["d:Row 3", "k:Row 3", "k:Row 4", "n:Row 3"]);
  expect(odd.find((o) => o.field === "k" && o.row === "Row 3")!.why).toContain('"food" is spelled "Food" elsewhere');
  expect(oddRows([{ id: "1", a: 1 }, { id: "2", a: 2 }])).toEqual([]); // too few to tell
});

it("a row with no words is never labelled with its internal id (S10)", () => {
  const e = explainValue(pkg, { items: [{ id: "8de072c08e234b1f", childId: "77aa", amount: 42 }, { id: "9f", amount: 1, note: "Sweets" }] } as never, "/total")!;
  expect(e.counted.map((r) => r.label)).toEqual(["?", "Sweets"]);
});
