// Totals of the money apps as shipped: what goes out is taken from what comes in, what is put aside or settled is not counted, currencies are never added.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { nodesOf } from "@utopia/device/nodes";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes } from "@utopia/runtime/typefns";

await loadTypes();

const app = (id: string): UtopiaPackage => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const view = (id: string, saved?: object) => (new AppRuntime(app(id), saved as never, {} as never).data as { view: { s: Record<string, number>; trend: { value: number }[]; chart: { label: string; value: number }[]; each: unknown } }).view;
const shown = (id: string) => { const p = app(id); return JSON.stringify([p.messages, p.utopia.widget]); };
const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, "0")).join("-"); };

describe("in less out", () => {
  it.each([["net-worth", 12100, "Assets less debts"], ["net-glance", -1300, "Assets less debts"], ["cash-flow", -1650, "In less out"], ["allowance-bank", 31, "Earned and gifts less spent"], ["chorechamps-allowance", 2, "Earned less spent"], ["coin-swap", 17, "Still open"]])("%s: %d on its samples, and the label says what is counted", (id, total, label) => {
    expect(view(id).s.total).toBe(total);
    expect(shown(id)).toContain(label);
    expect(shown(id)).not.toMatch(/Total (Balance|Amount)|\/view\/s\/avg/);
  });
  it.each([["cash-flow", "entries", "amount", "dir", "date", "In", "Out", -220.2], ["allowance-bank", "entries", "amt", "kind", "date", "Gift", "Spent", -720.2], ["chorechamps-allowance", "entrys", "amount", "kind", "day", "Earned", "Spent", -720.2]])("%s: the last 7 days are in less out too, without what is still to come (a forecast's total has it); the chart shows what went out", (id, list, num, kind, date, plus, minus, total) => {
    const row = (i: string, n: number, k: string, d: number) => ({ id: i, [num]: n, [kind]: k, [date]: day(d) });
    const v = view(id, { [list]: [row("a", 10.1, plus, 0), row("b", 30.3, minus, -2), row("c", 500, plus, 3), row("d", 700, minus, -30)] });
    expect([v.s.week, v.s.total]).toEqual([-20.2, total]);
    expect(v.trend.reduce((n, x) => n + x.value, 0)).toBe(30.3);
  });
  it("cash-flow: an entry with no direction counts as money in, in the total as in the week; one dated ahead is in the forecast total only", () => {
    const v = view("cash-flow", { entries: [{ id: "a", amount: 40, date: day(0) }, { id: "b", amount: 15, dir: "Out", date: day(0) }, { id: "c", amount: 500, date: day(1) }] });
    expect([v.s.total, v.s.week, Number(v.s.month)]).toEqual([525, 25, 25]);
  });
  it("this month is in less out as well, and the Table view adds up no column that holds both", () => {
    const now = view("cash-flow", { entries: [{ id: "a", amount: 10, dir: "In", date: day(0) }, { id: "b", amount: 30, dir: "Out", date: day(0) }, { id: "c", amount: 500, dir: "In", date: day(-70) }] });
    expect(Number(now.s.month)).toBe(-20);
    for (const id of ["net-worth", "net-glance", "cash-flow", "allowance-bank", "chorechamps-allowance", "coin-swap", "fx-wallet"]) expect(shown(id), id).not.toContain('"total":"sum"');
  });
  it("chorechamps-allowance: money put aside is neither in nor out", () => {
    const row = (id: string, amount: number, kind: string) => ({ id, amount, kind, day: day(0) });
    const v = view("chorechamps-allowance", { entrys: [row("a", 5, "Earned"), row("b", 3, "Spent"), row("c", 40, "Saved")] });
    expect([v.s.total, v.s.week]).toEqual([2, 2]);
  });
  it.each(["net-worth", "net-glance"])("%s: this week counts accounts, it does not add balances", (id) => {
    const v = view(id, { accounts: [{ id: "a", balance: 900, kind: "Debt", updated: day(0) }, { id: "b", balance: 100, kind: "Cash", updated: day(-1) }, { id: "c", balance: 100, kind: "Cash", updated: day(-40) }] });
    expect([v.s.total, v.s.week, v.trend.reduce((n, x) => n + x.value, 0)]).toEqual([-700, 2, 2]);
  });
  it("coin-swap: settled ones are not counted, in the total or the chart", () => {
    expect(view("coin-swap").chart).toEqual([{ label: "They owe me", value: 35 }, { label: "I owe them", value: 18 }]);
  });
});

it("fx-wallet: one line for each currency, no total and no average", () => {
  expect(view("fx-wallet", { holdings: [{ id: "a", name: "Euro", amount: 500 }, { id: "b", name: "Yen", amount: 40000 }, { id: "c", name: "Euro", amount: 20.5 }] }).each).toEqual([{ label: "Euro", value: 520.5 }, { label: "Yen", value: 40000 }]);
  expect(shown("fx-wallet")).toContain('"/view/each"');
  expect(shown("fx-wallet")).not.toMatch(/\/view\/s\/(total|avg)/);
});

it("shop-orders: a refunded order no longer counts in the money", () => {
  const v = view("shop-orders", { orders: [{ id: "a", order: "Mug", total: 28, status: "Paid", date: day(0) }, { id: "b", order: "Bag", total: 100, status: "Refunded", date: day(0) }, { id: "c", order: "Card", total: 2, status: "Shipped", shipped: true, date: day(-1) }] });
  expect([v.s.total, v.trend.reduce((n, x) => n + x.value, 0)]).toEqual([30, 30]);
  expect(shown("shop-orders")).toContain("refunds left out");
  expect(shown("shop-orders")).not.toContain('"total":"sum"');
});

it("the cash flow widget draws money in and money out apart, as the phone and the watch draw it", () => {
  const now = view("cash-flow", { entries: [{ id: "a", what: "Pay", amount: 10, dir: "In", date: day(0) }, { id: "b", what: "Rent", amount: 30, dir: "Out", date: day(0) }] }) as never as { in: never; out: never };
  const { widget } = JSON.parse(readFileSync("catalog/widgets/cash-flow-chart.widget.json", "utf8"));
  expect(nodesOf(widget, { "cash-flow": { view: { in: now.in, out: now.out } } }).filter((n) => n.t === "chart")).toEqual([{ t: "chart", label: "In", points: [10] }, { t: "chart", label: "Out", points: [30] }]);
});
