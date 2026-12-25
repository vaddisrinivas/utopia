// The parts of the Shop and Money families, on numbers: a till, stock counted from the sales, two tills at once, sums that never mix.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { check } from "@utopia/runtime/package";
import { make, open, shipped, variantOf } from "./support/families";

const till = () => make(JSON.parse(readFileSync("catalog/variants/shop/shop-till.json", "utf8")));
const start = (stock = 5) => ({ products: [{ id: "mug", name: "Mug", price: 8.5, stock, low: 4 }, { id: "card", name: "Card", price: 2.25, stock: 9, low: 0 }], sales: [], closes: [] });
const left = (a: ReturnType<typeof open>, id: string) => a.rows("view/list").find((r) => r.id === id)?.stock;
const money = (id: string, w: string[], extra: object = {}) => { const v = variantOf(id); return make({ ...v, with: [...new Set([...(v.with ?? []), "money", ...w])], ...extra }); };

it("sells a basket, writes one row for each thing and lowers what is left", async () => {
  const a = open(till(), start());
  for (const id of ["mug", "mug", "card"]) await a.act("sell", { id });
  expect(a.at("view/s/basket")).toBe("19.25");
  await a.act("take", { pay: "Cash" });
  expect(a.rows("sales").map((s) => [s.what, s.total, s.pay])).toEqual([["Mug", 8.5, "Cash"], ["Mug", 8.5, "Cash"], ["Card", 2.25, "Cash"]]);
  expect(a.said.at(-1)).toBe("Sold for $19.25");
  expect([left(a, "mug"), left(a, "card"), a.at("view/s/takings")]).toEqual([3, 8, "19.25"]);
  expect(a.rows("view/reorder").map((r) => r.name)).toEqual(["Mug"]);
  expect(a.rt.failures).toEqual([]);
});

it("takes a thing back once: the money and the stock go back, and a later price does not touch an old sale", async () => {
  const a = open(till(), start());
  await a.act("sell", { id: "mug" }); await a.act("take", { pay: "Card" });
  await a.rt.run([{ patch: "/products", id: "mug", with: { price: 9.5 } } as never], {});
  const id = a.rows("sales")[0].id;
  await a.act("take_back", { id }); await a.act("take_back", { id });
  expect(a.said.slice(-2)).toEqual(["Give back $8.50", "Already taken back"]);
  expect([left(a, "mug"), Number(a.at("view/s/takings")), a.rows("sales").length]).toEqual([5, 0, 2]);
});

it("a count sets what is there, also after more was sold than was written down", async () => {
  const a = open(till(), start(1));
  for (let i = 0; i < 3; i++) await a.act("sell", { id: "mug" });
  await a.act("take", { pay: "Cash" }); await a.act("edit", { id: "mug" }); await a.set("/ui/counted", 6); await a.act("count_set");
  expect(left(a, "mug")).toBe(6);
  expect(a.at("view/s/takings")).toBe("25.5"); // a count is no sale
});

it("two tills without a connection sell the last things: both sales count and the stock is right on both", async () => {
  const pkg = till(), base = { data: { "shop-till": start() } }, stores = [crdt.load(), crdt.load()];
  crdt.edit(stores[0], {}, base); crdt.take(stores[1], crdt.own(stores[0]) as never);
  for (const [i, n] of [2, 1].entries()) {
    const a = open(pkg, structuredClone(base.data["shop-till"]));
    for (let k = 0; k < n; k++) await a.act("sell", { id: "mug" });
    await a.act("take", { pay: i ? "Card" : "Cash" });
    crdt.edit(stores[i], base, { data: { "shop-till": { products: a.rows("products"), sales: a.rows("sales"), closes: [] } } } as never);
  }
  const [one, two] = stores.map((s) => crdt.own(s));
  crdt.take(stores[0], two as never); crdt.take(stores[1], one as never);
  for (const s of stores) {
    const a = open(pkg, (crdt.snapshot(s) as { data: Record<string, object> }).data["shop-till"]);
    expect([left(a, "mug"), a.rows("sales").length, a.at("view/s/takings")]).toEqual([2, 3, "25.5"]);
  }
});

it("closes the day: float and cash sales against the count, card sales left out", async () => {
  const a = open(till(), start());
  await a.act("sell", { id: "mug" }); await a.act("take", { pay: "Cash" }); await a.act("sell", { id: "card" }); await a.act("take", { pay: "Card" });
  await a.set("/ui/float", 100); await a.set("/ui/drawer", 108); await a.act("day_close");
  expect(a.rows("closes")[0]).toMatchObject({ cash: 8.5, takings: 10.75, diff: -0.5, says: "$0.50 missing" });
});

it("two currencies are never added: one line each, and an entry without one is in the home currency", () => {
  const v = variantOf("spend-log"), pkg = money("spend-log", ["currency", "taxyear"], { fields: [...v.fields, { key: "cur", label: "Currency", type: "choice", options: ["USD", "EUR", "GBP"] }] });
  const row = (id: string, amount: number, cur?: string) => ({ id, what: id, amount, category: "Food", date: "2026-05-01", ...(cur ? { cur } : {}) });
  const a = open(pkg, { purchases: [row("a", 0.1), row("b", 0.2, "USD"), row("c", 10, "EUR"), row("d", 5, "EUR"), row("e", 7, "GBP")] });
  expect(a.at("view/s/money")).toBe("0.3");
  expect(a.at("view/other")).toEqual([{ label: "EUR", value: 15 }, { label: "GBP", value: 7 }]);
  expect(check(pkg, false, true)).toEqual([]);
});

it("shares a cost with no cent lost and says who owes whom", async () => {
  const a = open(money("shared-bills", ["shares"]), { bills: [{ id: "x", bill: "Dinner", total: 100, payer: "Ana", settled: false }], people: ["Ana", "Ben", "Cleo"].map((name) => ({ id: name, name })) });
  await a.act("settle");
  expect(a.rows("ui/plan").map((p) => [p.from, p.to, p.amount])).toEqual([["Ben", "Ana", 33.33], ["Cleo", "Ana", 33.33]]);
  await a.act("person_del", { id: "Ana" }); await a.act("settle");
  expect(a.said.at(-1)).toMatch(/not under People/);
  expect(a.rows("ui/plan")).toEqual([]);
});

it("the tax year holds that year's entries only, and its file every field", async () => {
  const row = (id: string, date: string, amount: number) => ({ id, what: id, amount, category: "Food", date });
  const a = open(money("spend-log", ["taxyear"]), { purchases: [row("first", "2026-01-01", 5), row("last", "2026-12-31", 7), row("before", "2025-12-31", 99), row("after", "2027-01-01", 99)] });
  await a.set("/ui/year", "2026"); await a.act("year_file");
  expect(a.at("view/s/year")).toBe("$12.00");
  const text = (a.native.at(-1)![1] as { text: string }).text;
  for (const w of ["first", "last", "2026-12-31", "Food", "7"]) expect(text).toContain(w);
  expect(text).not.toContain("before");
});

it("the Table view does not add up prices", () => {
  const cols = JSON.stringify(till().messages).match(/\{"field":"price"[^}]*\}/g) ?? [];
  expect(cols.length).toBeGreaterThan(0);
  expect(cols.join()).not.toContain('"total"');
});

it("a limit for the month: nothing is said without one, then what is left of it, then what is over", () => {
  const p = shipped("spend-log"), l = Object.keys(p.utopia.lists!)[0]!, f = Object.entries(p.utopia.lists![l]!), num = f.find((x) => x[1] === "number")![0], date = f.find((x) => x[1] === "date")![0];
  const today = new Date().toLocaleDateString("en-CA"), says = (limit: number, n: number) => open(p, { [l]: [{ id: "a", [num]: n, [date]: today }, { id: "old", [num]: 500, [date]: "2020-01-15" }], settings: { limit } }).at("view/limitSays");
  expect([says(0, 250), says(1000, 250), says(1000, 1050)]).toEqual(["", "$750.00 left of the limit", "$50.00 over the limit"]);
});
