// @no-shell
// Money and Envelope budget, driven through their own actions: statement import (CSV, QIF splits), duplicates on a second import,
// rules learned from an edit, splits, transfers, bills that log themselves, reports and goals by date. All data is made up.
import { compile } from "../scripts/lib/catalog";
import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { AppRuntime } from "@utopia/runtime/runtime";
import { lint, type UtopiaPackage } from "@utopia/runtime/package";

type Row = Record<string, unknown>;
const load = (id: string) => compile(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const today = new Date(), ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const mdy = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
const t0 = ymd(today), t0m = mdy(today);
const CSV = `Date,Description,Amount\n${t0m},SQ *BLUE CUP #0042,-4.50\n${t0m},PAYROLL EXAMPLE CO,1200.00\n${t0m},ONLINE TRANSFER TO SAVINGS,-100.00\n${t0m},EXAMPLE GROCER 0099,-23.10\n`;
const QIF = `!Type:Bank\nD${t0m}\nT-100.00\nPEXAMPLE STORE\nSHousehold\n$-60.00\nSShopping\n$-40.00\nEShoes\n^\n`;

function open(id: string, file: { name: string; text: string }) {
  const toasts: string[] = [];
  const rt = new AppRuntime(load(id), undefined, { toast: (m) => toasts.push(m), native: async (k) => (k === "pickFile" ? file : undefined) });
  const act = (name: string, context: Row = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
  const set = (path: string, to: unknown) => rt.run([{ set: path, to } as never], {});
  const v = (p: string) => p.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Row)?.[k], rt.data);
  return { rt, toasts, act, set, v };
}

describe.each([
  { id: "money", tx: "expenses", nm: "name", cat: "cat", food: "Food", edit: "edit", save: "save", draft: "/draft", add: "add" },
  { id: "envelope-budget", tx: "transactions", nm: "what", cat: "envelope", food: "Groceries", edit: "edit_tx", save: "save_tx", draft: "/tx", add: "spend" },
])("$id", ({ id, tx, nm, cat, food, edit, save, draft, add }) => {
  it("passes the app linter", () => expect(lint(load(id))).toEqual([]));

  it("imports a CSV: spending, money in and transfers each land in their list; a second import finds only duplicates", async () => {
    const a = open(id, { name: "statement.csv", text: CSV });
    const before = (a.v(tx) as Row[]).length;
    await a.act("import");
    expect(a.rt.current).toBe("import");
    await a.act("imp_pick");
    expect(a.v("view/imp/s/new")).toBe(4);
    await a.set("/imp/save_as", "My bank");
    await a.act("imp_go");
    expect(a.rt.failures).toEqual([]);
    expect(a.toasts.at(-1)).toBe("Imported 4 · skipped 0 already here");
    const txs = a.v(tx) as Row[];
    expect(txs.length).toBe(before + 2);
    expect(txs.find((t) => t[nm] === "SQ *BLUE CUP #0042")).toMatchObject({ amount: 4.5, date: t0 });
    expect((a.v("deposits") as Row[]).some((d) => d.name === "PAYROLL EXAMPLE CO" && d.amount === 1200)).toBe(true);
    expect((a.v("transfers") as Row[]).map((t) => t.amount)).toEqual([-100]);
    expect((a.v("presets") as Row[]).map((p) => p.name)).toEqual(["My bank"]);
    await a.act("import");
    await a.act("imp_pick");
    expect([a.v("view/imp/s/new"), a.v("view/imp/s/dup")]).toEqual([0, 4]);
    await a.act("imp_go");
    expect(a.toasts.at(-1)).toBe("Nothing new: every line is already here");
  });

  it("learns a rule when a category is changed, and the next import uses it", async () => {
    const a = open(id, { name: "statement.csv", text: CSV });
    await a.act("import"); await a.act("imp_pick"); await a.act("imp_go");
    const coffee = (a.v(tx) as Row[]).find((t) => t[nm] === "SQ *BLUE CUP #0042")!;
    await a.act(edit, { id: coffee.id, cat: coffee[cat] });
    expect(a.rt.current).toBe(add);
    await a.set(`${draft}/${cat}`, [food]);
    await a.act(save);
    expect(a.rt.failures).toEqual([]);
    expect(a.v("rules")).toEqual([expect.objectContaining({ match: "blue cup", cat: food })]);
    expect((a.v(tx) as Row[]).find((t) => t.id === coffee.id)![cat]).toBe(food);
    const b = open(id, { name: "next.csv", text: `Date,Description,Amount\n${t0m},SQ *BLUE CUP #7,-3.00\n` });
    await b.set("/rules", a.v("rules"));
    await b.act("import"); await b.act("imp_pick");
    expect((b.v("view/imp/rows") as Row[])[0]).toMatchObject({ cat: food, rule: true });
  });

  it("imports QIF splits as one line per category, and splits an entry by hand", async () => {
    const a = open(id, { name: "statement.qif", text: QIF });
    await a.act("import"); await a.act("imp_pick"); await a.act("imp_go");
    const parts = (a.v(tx) as Row[]).filter((t) => t.split);
    expect(parts.map((t) => [t.amount, t[cat]])).toEqual([[60, "Household"], [40, "Shopping"]]);
    const one = (a.v(tx) as Row[]).find((t) => !t.split && Number(t.amount) > 20)!;
    await a.act(edit, { id: one.id, cat: one[cat] });
    await a.act("split");
    expect(a.rt.current).toBe("split");
    await a.set("/sdraft/amount", 10);
    await a.set("/sdraft/cat", [food]);
    await a.act("save_split");
    expect(a.rt.failures).toEqual([]);
    const after = a.v("view/all") as Row[];
    expect(after.find((t) => t.id === one.id)!.amount).toBe(Math.round((Number(one.amount) - 10) * 100) / 100);
    expect(after.find((t) => t.split === one.id)).toMatchObject({ amount: 10, [cat]: food });
  });

  it("moves money between accounts: an asset goes down, a debt paid off goes down too", async () => {
    const a = open(id, { name: "", text: "" });
    const accts = a.v("view/accounts") as Row[], from = accts.find((x) => x.kind === "Asset")!, to = accts.find((x) => x.kind === "Debt")!;
    await a.act("transfer");
    await a.set("/tdraft/from", [from.name]); await a.set("/tdraft/to", [to.name]); await a.set("/tdraft/amount", 100);
    await a.act("save_transfer");
    expect(a.rt.failures).toEqual([]);
    const now = a.v("view/accounts") as Row[];
    expect(now.find((x) => x.id === from.id)!.balance).toBe(Math.round((Number(from.balance) - 100) * 100) / 100);
    expect(now.find((x) => x.id === to.id)!.balance).toBe(Math.round((Number(to.balance) - 100) * 100) / 100);
    await a.set("/tdraft/to", [from.name]); await a.set("/tdraft/from", [from.name]); await a.set("/tdraft/amount", 5);
    await a.act("save_transfer");
    expect(a.toasts.at(-1)).toBe("Pick two different accounts");
  });

  it("bills set to log themselves are logged once on their day (the daily schedule runs post_due)", async () => {
    const a = open(id, { name: "", text: "" });
    expect(load(id).utopia.schedule).toEqual([{ run: "post_due", every: "day", at: "06:00" }]);
    const bills: Row[] = (a.v("bills") as Row[]).map((b, i) => ({ ...b, auto: i === 0, day: 1, paid: "" }));
    await a.set("/bills", bills);
    const n = (a.v(tx) as Row[]).length;
    await a.act("post_due");
    await a.act("post_due");
    expect((a.v(tx) as Row[]).length).toBe(n + 1);
    expect((a.v(tx) as Row[])[0]).toMatchObject({ [nm]: bills[0].name, amount: bills[0].amount, date: t0 });
  });

  it("reports: by category, by month, income less spending and net worth", async () => {
    const a = open(id, { name: "", text: "" });
    for (const k of id === "money" ? ["bycat", "spent", "income", "net"] : ["bycat", "spent", "income", "net", "worth"]) expect((a.v(`view/rep/${k}`) as Row[]).length, k).toBeGreaterThan(0);
    if (id === "money") expect((a.v("view/worthplot") as Row[]).at(-1)!.net).toBe(a.v("view/s/worth")); // the net-worth line is the monthly snapshots, ending at today's figure
    else expect((a.v("view/rep/worth") as Row[]).at(-1)!.value).toBe(a.v("view/s/worth"));
    await a.set("/ui/rng", ["six"]);
    expect(Number(a.v("view/rep/s/out"))).toBeGreaterThanOrEqual(Number((a.v("view/rep/spent") as Row[]).at(-1)!.value));
    expect(a.rt.failures).toEqual([]);
  });

  it("reconciles an account to the statement: lines marked cleared, the difference logged", async () => {
    const a = open(id, { name: "statement.csv", text: CSV });
    await a.act("import"); await a.act("imp_pick");
    const acct = (a.v("view/accounts") as Row[])[0];
    await a.set("/imp/account", [acct.name]);
    await a.act("imp_go");
    const mine = () => (a.v(tx) as Row[]).filter((t) => t.account === acct.name);
    expect(mine().every((t) => t.cleared === true)).toBe(true);
    await a.act("reconcile", { id: acct.id });
    expect(a.rt.current).toBe("reconcile");
    await a.set("/ui/rbal", Number(acct.balance) + 12.5);
    await a.act("save_reconcile");
    expect(a.rt.failures).toEqual([]);
    expect((a.v("view/accounts") as Row[])[0].balance).toBe(Number(acct.balance) + 12.5);
    expect((a.v("transfers") as Row[])[0]).toMatchObject({ name: "Reconciliation adjustment", amount: 12.5, account: acct.name });
    expect(a.toasts.at(-1)).toBe("Reconciled · adjusted by 12.50");
  });

  it("an entry keeps its account and cleared mark through an edit", async () => {
    const a = open(id, { name: "", text: "" });
    const t = (a.v(tx) as Row[])[0], acct = (a.v("view/accounts") as Row[])[1];
    await a.act(edit, { id: t.id, cat: t[cat] });
    expect(a.v(`${draft.slice(1)}/account`)).toHaveLength(1); // the picker holds a list
    await a.set(`${draft}/account`, [acct.name]); await a.set(`${draft}/cleared`, true);
    await a.act(save);
    expect((a.v(tx) as Row[]).find((x) => x.id === t.id)).toMatchObject({ account: acct.name, cleared: true });
  });

  it("rolls unspent budget into this month and shows age of money", () => {
    const a = open(id, { name: "", text: "" });
    const rows = a.v(id === "money" ? "view/budgets_roll" : "view/list") as Row[];
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.available).toBe(Math.round((Number(r.carry) + Number(r[id === "money" ? "limit" : "budget"]) - Number(r.spent)) * 100) / 100);
    expect(typeof a.v("view/s/aom")).toBe("number");
  });

  it("goals with a date say what to put aside each month", () => {
    const a = open(id, { name: "", text: "" });
    const goals = a.v(id === "money" ? "view/goals_plan" : "view/goals") as Row[];
    const dated = goals.find((g) => g.by)!;
    expect(dated.monthly).toBeGreaterThan(0);
    expect(goals.filter((g) => !g.by).every((g) => g.monthly === 0)).toBe(true);
  });
});

describe.each([{ id: "money", lst: "budgets", key: "cat", lim: "limit" }, { id: "envelope-budget", lst: "envelopes", key: "name", lim: "budget" }])("$id budget moves", ({ id, lst, key, lim }) => {
  it("moves budget between categories, never more than one has", async () => {
    const a = open(id, { name: "", text: "" });
    const [e1, e2] = a.v(`view/${lst}`) as Row[];
    await a.act("transfer");
    await a.set("/mdraft/from", [e1[key]]); await a.set("/mdraft/to", [e2[key]]); await a.set("/mdraft/amount", 50);
    await a.act("move_budget");
    expect(a.rt.failures).toEqual([]);
    const [n1, n2] = a.v(`view/${lst}`) as Row[];
    expect([n1[lim], n2[lim]]).toEqual([Number(e1[lim]) - 50, Number(e2[lim]) + 50]);
    await a.set("/mdraft/from", [e1[key]]); await a.set("/mdraft/to", [e2[key]]); await a.set("/mdraft/amount", 1e6);
    await a.act("move_budget");
    expect(a.toasts.at(-1)).toMatch(/only has/);
  });
});
