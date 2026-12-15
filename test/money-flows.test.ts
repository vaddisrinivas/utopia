// Money, the flagship: its key flows through its own actions. Data saved by the earlier Money still opens, the six apps it replaces
// can be brought in, other currencies are priced, net worth is kept month by month, reminders go out, templates add categories.
// Every name and amount is made up.
import { compile } from "../scripts/lib/catalog";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { initialData, lint, type UtopiaPackage } from "../packages/runtime/package";
import { parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "../packages/runtime/runtime";

type Row = Record<string, unknown>;
const file = (id: string) => compile(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const money = () => file("money");
const today = new Date();
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const t0 = ymd(today), thisMonth = t0.slice(0, 7);

function open(saved?: Record<string, unknown>, linked?: Record<string, unknown>) {
  const toasts: string[] = [], notes: Row[] = [];
  const rt = new AppRuntime(money(), saved as never, {
    toast: (m) => toasts.push(m),
    linked: linked ? () => linked as never : undefined,
    native: async (k, a) => { if (k === "notify") notes.push(a as Row); return undefined; },
  });
  const act = (name: string, context: Row = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
  const set = (path: string, to: unknown) => rt.run([{ set: path, to } as never], {});
  const v = (p: string) => p.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Row)?.[k], rt.data);
  return { rt, toasts, notes, act, set, v };
}

describe("money (flagship)", () => {
  it("passes the app linter and shows three widget tiles", () => {
    expect(lint(money())).toEqual([]);
    const a = open();
    const tiles = money().utopia.widget as { label: string; value: string; of?: string }[];
    expect(tiles).toHaveLength(3);
    for (const t of tiles) expect(typeof a.v(t.value), `${t.label} reads a number`).toBe("number");
  });

  it("opens data saved by the earlier Money: nothing lost, settings and new fields filled in", () => {
    // what the previous version saved: its own shapes, a currency at the top, no base amounts, no snapshots
    const old = {
      currency: "GBP", income: 2100,
      expenses: [{ id: "e1", name: "Groceries", amount: 64.2, cat: "Food", date: "2026-11-06", note: "", photo: "" }, { id: "e2", name: "Metro card", amount: 30, cat: "Transport", date: "2026-11-05", note: "", photo: "" }],
      budgets: [{ id: "b1", cat: "Food", icon: "🍜", limit: 450 }, { id: "b2", cat: "Transport", icon: "🚇", limit: 120 }],
      bills: [{ id: "bl1", name: "Rent share", amount: 220, day: 1, cat: "Bills", paid: "2026-11", auto: false }],
      goals: [{ id: "g1", name: "Emergency fund", target: 3000, saved: 1250, by: "" }],
      accounts: [{ id: "a1", name: "Checking", kind: "Asset", balance: 2340.5 }, { id: "a2", name: "Card", kind: "Debt", balance: 400 }],
      deposits: [{ id: "d1", name: "Paycheck", amount: 2100, date: "2026-11-01", account: "Checking", ref: "" }],
    };
    const a = open(old);
    expect(a.rt.failures).toEqual([]);
    expect(a.v("expenses")).toHaveLength(2);
    expect((a.v("expenses") as Row[])[0]).toMatchObject({ name: "Groceries", amount: 64.2 });
    expect(a.v("income")).toBe(2100);
    expect(a.v("settings")).toMatchObject({ currency: "GBP", method: "categories", remind: true, remind_days: 3 });
    expect((a.v("accounts") as Row[]).map((x) => [x.name, x.balance, x.base, x.cur])).toEqual([["Checking", 2340.5, 2340.5, "GBP"], ["Card", 400, 400, "GBP"]]);
    expect((a.v("budgets") as Row[]).map((b) => b.tag)).toEqual(["🍜 Food", "🚇 Transport"]);
    expect((a.v("bills") as Row[])[0].remind).toBe(true);
    expect(a.v("worthlog")).toEqual([]); // their history is never replaced with sample months
    expect(a.v("people")).toEqual([]);
    expect(a.v("view/s/worth")).toBe(1940.5); // net worth from the migrated balances
    expect(a.v("goals")).toHaveLength(1);
  });

  it("brings in what the six replaced apps hold, once, and leaves them untouched", async () => {
    const seed = (id: string, list: string) => (initialData(parsePackage(file(id))) as Record<string, Row[]>)[list];
    const linked = {
      "budget-buckets": { buckets: seed("budget-buckets", "buckets") }, "envelope-budget": { envelopes: seed("envelope-budget", "envelopes") }, "bill-calendar": { bills: seed("bill-calendar", "bills") },
      "net-worth": { accounts: seed("net-worth", "accounts") }, "savings-jars": { jars: seed("savings-jars", "jars") }, "spend-log": { purchases: seed("spend-log", "purchases") },
    };
    const before = JSON.stringify(linked);
    const a = open(undefined, linked);
    expect(a.v("view/bring/buckets")).toBe(linked["budget-buckets"].buckets.length);
    const count = (k: string) => (a.v(k) as Row[]).length;
    const have = (k: string) => new Set((a.v(k) as Row[]).map((r) => r.name));
    const fresh = (rows: Row[], list: string, key = "name") => rows.filter((r) => !have(list).has(r[key])).length; // a row with a name Money already has is not added twice
    const oldBills = { length: fresh(linked["bill-calendar"].bills, "bills") };
    const newAccounts = fresh(linked["net-worth"].accounts, "accounts"), newGoals = fresh(linked["savings-jars"].jars, "goals");
    const was = { budgets: count("budgets"), bills: count("bills"), accounts: count("accounts"), goals: count("goals"), expenses: count("expenses") };
    for (const k of ["buckets", "envelopes", "bills", "accounts", "jars", "purchases"]) await a.act(`bring_${k}`);
    expect(a.rt.failures).toEqual([]);
    expect(count("budgets")).toBeGreaterThan(was.budgets);
    expect(oldBills.length).toBeGreaterThan(0);
    expect(count("bills")).toBe(was.bills + oldBills.length);
    expect(count("accounts")).toBe(was.accounts + newAccounts);
    expect(count("goals")).toBe(was.goals + newGoals);
    expect(count("expenses")).toBe(was.expenses + linked["spend-log"].purchases.length);
    expect((a.v("bills") as Row[]).find((b) => b.name === "Council tax")).toMatchObject({ amount: 120, day: 5, cat: "Bills", remind: true });
    expect((a.v("accounts") as Row[]).find((x) => x.name === "Student loan")).toMatchObject({ kind: "Debt", balance: 9500, base: 9500 });
    expect((a.v("budgets") as Row[]).find((b) => b.cat === "Dining out")).toMatchObject({ limit: 150, kind: "Want" });
    const after = { budgets: count("budgets"), bills: count("bills"), accounts: count("accounts"), goals: count("goals"), expenses: count("expenses") };
    for (const k of ["buckets", "envelopes", "bills", "accounts", "jars", "purchases"]) await a.act(`bring_${k}`);
    expect({ budgets: count("budgets"), bills: count("bills"), accounts: count("accounts"), goals: count("goals"), expenses: count("expenses") }, "a second time adds nothing").toEqual(after);
    expect(a.toasts.at(-1)).toMatch(/Nothing new to bring in/);
    expect(JSON.stringify(linked), "the old apps' data is only read").toBe(before);
  });

  it("prices a purchase made in another currency, and reopens it as it was paid", async () => {
    const a = open();
    const n = (a.v("expenses") as Row[]).length;
    await a.act("new");
    await a.set("/draft/amount", 50); await a.set("/draft/cur", ["EUR"]); await a.set("/draft/cat", ["Fun"]); await a.set("/draft/name", "Museum"); await a.set("/draft/who", ["Sam"]);
    await a.act("save");
    expect(a.rt.failures).toEqual([]);
    const row = (a.v("expenses") as Row[]).find((e) => e.name === "Museum")!;
    expect((a.v("expenses") as Row[]).length).toBe(n + 1);
    expect(row).toMatchObject({ amount: 54, cur: "EUR", orig: 50, who: "Sam", cat: "Fun" }); // 1 EUR = 1.08 USD in the sample rates
    await a.act("edit", { id: row.id, cat: row.cat });
    expect(a.v("draft/amount")).toBe(50);
    expect(a.v("draft/cur")).toEqual(["EUR"]);
    await a.set("/draft/amount", 100);
    await a.act("save");
    expect((a.v("expenses") as Row[]).find((e) => e.id === row.id)).toMatchObject({ amount: 108, orig: 100, cur: "EUR" });
    // in the main currency nothing is converted and no original is kept
    await a.act("new");
    await a.set("/draft/amount", 12.5); await a.set("/draft/cat", ["Food"]); await a.set("/draft/name", "Lunch");
    await a.act("save");
    expect((a.v("expenses") as Row[]).find((e) => e.name === "Lunch")).toMatchObject({ amount: 12.5, cur: "", orig: 0 });
  });

  it("accounts in another currency count in the main one, and follow the rates", async () => {
    const a = open();
    const worth = a.v("view/s/worth") as number;
    const travel = (a.v("accounts") as Row[]).find((x) => x.cur === "EUR")!;
    expect(travel.base).toBe(Math.round(Number(travel.balance) * 1.08 * 100) / 100);
    const idx = (a.v("rates") as Row[]).findIndex((r) => r.cur === "EUR");
    await a.set(`/rates/${idx}/rate`, 1.2);
    await a.act("recalc");
    expect((a.v("accounts") as Row[]).find((x) => x.id === travel.id)!.base).toBe(Number(travel.balance) * 1.2);
    expect(a.v("view/s/worth") as number).toBeGreaterThan(worth);
    await a.set("/ui/rc", ["CHF"]); await a.set("/ui/rv", 1.1);
    await a.act("add_rate");
    expect((a.v("rates") as Row[]).find((r) => r.cur === "CHF")).toMatchObject({ rate: 1.1 });
  });

  it("keeps net worth month by month: one snapshot a month, updated in place", async () => {
    const a = open();
    const n = (a.v("worthlog") as Row[]).length;
    await a.act("snapshot");
    const first = (a.v("worthlog") as Row[]);
    expect(first.length === n || first.length === n + 1).toBe(true);
    const mine = first.find((w) => w.month === thisMonth)!;
    expect(mine).toMatchObject({ assets: a.v("view/s/assets"), debts: a.v("view/s/debts"), net: a.v("view/s/worth") });
    await a.act("transfer"); await a.set("/accounts/0/balance", 5000); await a.act("recalc");
    await a.act("snapshot");
    const again = (a.v("worthlog") as Row[]);
    expect(again.length, "the same month is updated, not added twice").toBe(first.length);
    expect(again.find((w) => w.month === thisMonth)!.net).toBe(a.v("view/s/worth"));
    expect((a.v("view/worthplot") as Row[]).at(-1)).toMatchObject({ month: thisMonth });
  });

  it("reminds before a bill is due: only bills that ask, only while unpaid, only when reminders are on", async () => {
    const day = today.getDate();
    const bills: Row[] = [
      { id: "x1", name: "Water", amount: 31, day, cat: "Bills", paid: "", auto: false, remind: true },
      { id: "x2", name: "Paid one", amount: 10, day, cat: "Bills", paid: thisMonth, auto: false, remind: true },
      { id: "x3", name: "Silent", amount: 12, day, cat: "Bills", paid: "", auto: false, remind: false },
      { id: "x4", name: "Far away", amount: 15, day: day <= 14 ? day + 14 : day - 14, cat: "Bills", paid: "", auto: false, remind: true },
    ];
    const a = open();
    await a.set("/bills", bills);
    await a.act("remind_due");
    expect(a.rt.failures).toEqual([]);
    const names = a.notes.map((n) => String(n.title));
    expect(names).toContain("Water is due");
    expect(names).not.toContain("Paid one is due");
    expect(names).not.toContain("Silent is due");
    expect(a.notes.find((n) => n.title === "Water is due")).toMatchObject({ id: `bill-x1-${thisMonth}` });
    a.notes.length = 0;
    await a.set("/settings/remind", false);
    await a.act("remind_due");
    expect(a.notes).toEqual([]);
  });

  it("a template adds the categories you lack, sized from income, and never changes yours", async () => {
    const a = open();
    const mine = (a.v("budgets") as Row[]).map((b) => ({ ...b }));
    await a.set("/income", 3000);
    await a.act("use_template", { tpl: "zero" });
    expect(a.rt.failures).toEqual([]);
    const now = a.v("budgets") as Row[];
    for (const b of mine) expect(now.find((x) => x.id === b.id), `${b.cat} is as it was`).toEqual(b);
    expect(now.find((b) => b.cat === "Rent")).toMatchObject({ limit: 1050, kind: "Need" }); // 35% of 3000
    expect(now.find((b) => b.cat === "Groceries")).toBeDefined();
    expect(a.v("settings/method")).toBe("envelopes");
    const n = now.length;
    await a.act("use_template", { tpl: "zero" });
    expect((a.v("budgets") as Row[]).length, "a second time adds nothing").toBe(n);
    await a.act("use_template", { tpl: "daily" });
    expect(a.v("settings/method")).toBe("categories");
  });

  it("household: who paid, defaulting to you; per-person totals; people can be added and removed", async () => {
    const a = open();
    await a.set("/settings/me", "Sam");
    await a.act("quick", { cat: "Food", name: "Coffee" });
    expect(a.v("draft/who")).toEqual(["Sam"]);
    await a.set("/draft/amount", 3);
    await a.act("save");
    expect((a.v("expenses") as Row[])[0]).toMatchObject({ name: "Coffee", who: "Sam" });
    const labels = (a.v("view/bywho") as Row[]).map((r) => r.label);
    expect(labels).toContain("Sam");
    await a.set("/ui/pname", "Riley"); await a.act("add_person");
    expect((a.v("people") as Row[]).map((p) => p.name)).toContain("Riley");
    expect((a.v("view/who_opts") as Row[]).map((o) => o.value)).toContain("Riley");
    const riley = (a.v("people") as Row[]).find((p) => p.name === "Riley")!;
    await a.act("del_person", { id: riley.id });
    expect((a.v("people") as Row[]).map((p) => p.name)).not.toContain("Riley");
  });

  it("categories can be added and removed, and spending in a removed one stays", async () => {
    const a = open();
    const spent = (a.v("expenses") as Row[]).length;
    await a.set("/cdraft/name", "Pets"); await a.set("/cdraft/icon", "🐶"); await a.set("/cdraft/limit", 60); await a.set("/cdraft/kind", ["Want"]);
    await a.act("add_cat");
    expect((a.v("budgets") as Row[]).find((b) => b.cat === "Pets")).toMatchObject({ icon: "🐶", tag: "🐶 Pets", limit: 60, kind: "Want" });
    expect((a.v("view/cat_opts") as Row[]).map((o) => o.value)).toContain("Pets");
    await a.set("/cdraft/name", "Pets"); await a.act("add_cat");
    expect(a.toasts.at(-1)).toBe("That category already exists");
    await a.act("del_cat", { id: (a.v("budgets") as Row[]).find((b) => b.cat === "Pets")!.id });
    expect((a.v("budgets") as Row[]).some((b) => b.cat === "Pets")).toBe(false);
    expect((a.v("expenses") as Row[]).length).toBe(spent);
  });

  it("start fresh asks first, then clears the sample data and keeps people, rates and rules", async () => {
    const a = open();
    await a.act("fresh_ask");
    expect(a.v("ui/sure")).toBe(true);
    expect((a.v("expenses") as Row[]).length).toBeGreaterThan(0);
    await a.act("fresh_no");
    expect(a.v("ui/sure")).toBe(false);
    await a.act("fresh_ask"); await a.act("fresh_go");
    for (const k of ["expenses", "budgets", "bills", "goals", "accounts", "deposits", "worthlog"]) expect(a.v(k), k).toEqual([]);
    expect(a.v("income")).toBe(0);
    expect((a.v("people") as Row[]).length).toBeGreaterThan(0);
    expect((a.v("rates") as Row[]).length).toBeGreaterThan(0);
    expect(a.v("view/setup/open")).toBe(true); // the checklist comes back for a blank slate
  });
});
