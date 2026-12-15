// Split (apps/split-bills.utopia.json): its key flows, driven through its own actions. All names and amounts are made up.
// Expenses split equally, by shares, percent and exact amounts, in two currencies; balances; settle up; recurring; comments; groups;
// and the data of the apps it absorbed (Split Bills as it was, Group Expenses, trip and bill ledgers) still opens.
import { compile } from "../scripts/lib/catalog";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import { AppRuntime } from "../packages/runtime/runtime";
import { lint, type UtopiaPackage } from "../packages/runtime/package";
import { checkV1 as check } from "./support/v1";

type Row = Record<string, unknown>;
const pkg = compile(JSON.parse(readFileSync("apps/split-bills.utopia.json", "utf8")));
const legacy = (name: string) => JSON.parse(readFileSync(`test/fixtures/split-legacy/${name}.json`, "utf8")) as Row;

function open(saved?: Row) {
  const toasts: string[] = [], shared: unknown[] = [];
  const rt = new AppRuntime(pkg, saved as never, { toast: (m) => toasts.push(m), native: async (k, a) => { if (k === "share" || k === "shareFile") shared.push(a); return undefined; } });
  const act = (name: string, context: Row = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
  const set = (path: string, to: unknown) => rt.run([{ set: path, to } as never], {});
  const v = <T = unknown>(p: string) => p.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Row)?.[k], rt.data) as T;
  const net = (who: string, group: string) => {
    const d = (v<Row[]>("debts") ?? []).filter((r) => r.group === group && r.settled === false);
    const sum = (f: string) => d.filter((r) => r[f] === who).reduce((s, r) => s + (r.amount as number), 0);
    return Math.round((sum("creditor") - sum("debtor")) * 100) / 100;
  };
  return { rt, toasts, shared, act, set, v, net };
}
type Session = ReturnType<typeof open>;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** The new-expense editor, filled in and saved (as a person would). */
async function addExpense(a: Session, f: { what: string; amount: number; payer: string; method?: string; rows?: Record<string, number>; currency?: string; rate?: number; repeat?: string; date?: string }) {
  await a.act("new");
  await a.set("/draft/what", f.what);
  await a.set("/draft/amount", f.amount);
  await a.set("/draft/payer", [f.payer]);
  if (f.date) await a.set("/draft/date", f.date);
  if (f.currency) await a.set("/draft/currency", [f.currency]);
  if (f.rate) await a.set("/draft/rate", f.rate);
  if (f.repeat) await a.set("/draft/repeat", [f.repeat]);
  if (f.method) await a.act("method", { m: f.method });
  if (f.rows) {
    const rows = a.v<Row[]>("draft/rows");
    for (const r of rows) {
      const w = f.rows[r.name as string];
      await a.rt.run([{ patch: "/draft/rows", id: r.id, with: { on: w !== undefined, w: w ?? 0 } } as never], {});
    }
  }
  await a.act("save");
}
const expenseOf = (a: Session, what: string) => a.v<Row[]>("expenses").find((e) => e.what === what)!;
const debtsOf = (a: Session, e: Row) => a.v<Row[]>("debts").filter((d) => d.expKey === e.id);

afterEach(() => void vi.useRealTimers());

describe("Split: the file", () => {
  it("passes the checker and the linter", () => {
    expect(check(pkg)).toEqual([]);
    expect(lint(pkg)).toEqual([]);
  });
  it("opens with sample groups, people, expenses and a payment; balances in each group add up to zero", () => {
    const a = open();
    expect(a.v<Row[]>("groups").map((g) => g.value)).toEqual(["Lisbon trip", "Flat 12", "Friday dinners"]);
    for (const g of a.v<Row[]>("groups")) {
      const members = a.v<Row[]>("people").filter((p) => p.group === g.value).map((p) => p.value as string);
      expect(members.length).toBeGreaterThan(1);
      expect(round2(members.reduce((s, m) => s + a.net(m, g.value as string), 0))).toBe(0);
    }
    expect(a.rt.failures).toEqual([]);
  });
});

describe("Split: splitting an expense", () => {
  it("equally, to the cent: 100 among 3 never loses a cent", async () => {
    const a = open();
    await a.set("/ui/g", "Friday dinners");
    await addExpense(a, { what: "Pizza for three", amount: 100, payer: "Me", rows: { Me: 1, Alex: 1, Sam: 1 } });
    const e = expenseOf(a, "Pizza for three");
    expect(e.base).toBe(100);
    const shares = a.v<Row[]>("splits").filter((s) => s.exp === e.id).map((s) => s.owed as number);
    expect(shares).toHaveLength(3);
    expect(round2(shares.reduce((s, n) => s + n, 0))).toBe(100);
    expect(debtsOf(a, e).map((d) => d.amount).sort()).toEqual([33.33, 33.34]);
    expect(debtsOf(a, e).every((d) => d.creditor === "Me")).toBe(true);
    expect(a.net("Me", "Friday dinners")).toBeGreaterThan(0);
    expect(a.rt.failures).toEqual([]);
  });

  it("by shares, by percent and by exact amounts", async () => {
    const a = open();
    await a.set("/ui/g", "Friday dinners");
    await addExpense(a, { what: "Shares", amount: 90, payer: "Me", method: "shares", rows: { Me: 1, Alex: 2, Sam: 3 } });
    expect(debtsOf(a, expenseOf(a, "Shares")).map((d) => [d.debtor, d.amount])).toEqual([["Alex", 30], ["Sam", 45]]);
    await addExpense(a, { what: "Percent", amount: 200, payer: "Alex", method: "percent", rows: { Me: 25, Alex: 25, Sam: 50 } });
    expect(debtsOf(a, expenseOf(a, "Percent")).map((d) => [d.debtor, d.amount])).toEqual([["Me", 50], ["Sam", 100]]);
    await addExpense(a, { what: "Exact", amount: 60, payer: "Sam", method: "exact", rows: { Me: 10, Alex: 20, Sam: 30 } });
    expect(debtsOf(a, expenseOf(a, "Exact")).map((d) => [d.debtor, d.amount])).toEqual([["Me", 10], ["Alex", 20]]);
  });

  it("refuses percentages that don't add to 100 and exact amounts that don't add to the total, and says why", async () => {
    const a = open();
    await a.set("/ui/g", "Friday dinners");
    const before = a.v<Row[]>("expenses").length;
    await addExpense(a, { what: "Off", amount: 100, payer: "Me", method: "percent", rows: { Me: 30, Alex: 30 } });
    expect(a.toasts.at(-1)).toMatch(/percentages add up to 60/);
    await addExpense(a, { what: "Off", amount: 100, payer: "Me", method: "exact", rows: { Me: 30, Alex: 30 } });
    expect(a.toasts.at(-1)).toMatch(/must add up to the total/);
    expect(a.v<Row[]>("expenses")).toHaveLength(before);
  });

  it("in another currency: counted at the rate, and the rate is remembered for next time", async () => {
    const a = open();
    await addExpense(a, { what: "Ferry", amount: 50, payer: "Ana", currency: "GBP", rate: 1.2 });
    const e = expenseOf(a, "Ferry");
    expect(e).toMatchObject({ amount: 50, currency: "GBP", rate: 1.2, base: 60 });
    expect(a.v<Row[]>("rates").find((r) => r.value === "GBP")).toMatchObject({ rate: 1.2 });
    await a.act("new");
    await a.set("/draft/currency", ["GBP"]);
    expect(a.v("view/rate")).toBe(1.2);
  });

  it("editing re-splits it: old shares go, new ones replace them, comments stay", async () => {
    const a = open();
    const e = expenseOf(a, "Tram passes");
    await a.act("open_x", { id: e.id });
    await a.set("/ui/comment", "Bought at the station");
    await a.act("comment_add");
    await a.act("edit", { id: e.id });
    expect(a.v("draft/what")).toBe("Tram passes");
    await a.set("/draft/amount", 40);
    await a.act("method", { m: "exact" });
    await a.rt.run([{ each: { "@path": "/draft/rows" }, do: [{ patch: "/draft/rows", id: { "@path": "/$event/item/id" }, with: { w: 10 } }] } as never], {});
    await a.act("save");
    expect(expenseOf(a, "Tram passes")).toMatchObject({ base: 40, splitMethod: "exact" });
    expect(a.v<Row[]>("splits").filter((s) => s.exp === e.id)).toHaveLength(4);
    expect(debtsOf(a, e).map((d) => d.amount)).toEqual([10, 10, 10]);
    expect(a.v<Row[]>("comments").filter((c) => c.exp === e.id)).toHaveLength(1);
  });

  it("paid by two people: each pays half, balances still add up, and the shares remember who paid", async () => {
    const a = open();
    await a.set("/ui/g", "Friday dinners");
    await a.act("new");
    await a.set("/draft/what", "Split at the till");
    await a.set("/draft/amount", 90);
    await a.set("/draft/payer", ["Me", "Alex"]);
    await a.act("save");
    const e = expenseOf(a, "Split at the till");
    expect(e).toMatchObject({ payer: "Me", payers: ["Me", "Alex"] });
    const rows = a.v<Row[]>("splits").filter((x) => x.exp === e.id);
    expect(rows.map((r) => [r.name, r.owed, r.paid])).toEqual([["Me", 22.5, 45], ["Alex", 22.5, 45], ["Sam", 22.5, 0], ["Jo", 22.5, 0]]);
    expect(round2(a.v<Row[]>("people").filter((p) => p.group === "Friday dinners").reduce((t, m) => t + a.net(m.value as string, "Friday dinners"), 0))).toBe(0);
    const before = a.net("Sam", "Friday dinners");
    expect(before).toBe(round2(a.net("Sam", "Friday dinners")));
    expect(debtsOf(a, e).filter((d) => d.debtor === "Sam").map((d) => d.amount)).toEqual([11.25, 11.25]);
  });

  it("deleting removes its shares, debts and comments", async () => {
    const a = open();
    const e = expenseOf(a, "Dinner at Ramiro");
    await a.act("open_x", { id: e.id });
    await a.act("delete_x");
    expect(a.v<Row[]>("expenses").some((x) => x.id === e.id)).toBe(false);
    for (const l of ["splits", "debts", "comments"]) expect(a.v<Row[]>(l).some((r) => (r.exp ?? r.expKey) === e.id)).toBe(false);
    expect(a.rt.current).toBe("home");
  });
});

describe("Split: balances, comments and settle up", () => {
  it("the plan has at most (people - 1) payments and paying all of it settles every balance", async () => {
    const a = open();
    for (const group of ["Lisbon trip", "Flat 12", "Friday dinners"]) {
      await a.set("/ui/g", group);
      await a.act("settle_up");
      const plan = a.v<Row[]>("ui/plan");
      const n = a.v<Row[]>("people").filter((p) => p.group === group).length;
      expect(plan.length).toBeLessThanOrEqual(n - 1);
      for (const p of [...plan]) await a.act("record", { from: p.from, to: p.to, amount: p.amount, id: p.id });
      for (const m of a.v<Row[]>("people").filter((p) => p.group === group)) expect(Math.abs(a.net(m.value as string, group))).toBeLessThan(0.02);
      await a.act("settle_up");
      expect(a.v<Row[]>("ui/plan")).toEqual([]);
    }
    expect(a.rt.failures).toEqual([]);
  });

  it("without simplifying, the plan pays each pair directly", async () => {
    const a = open();
    await a.set("/settings/simplify", false);
    await a.set("/ui/g", "Lisbon trip");
    await a.act("settle_up");
    const plan = a.v<Row[]>("ui/plan");
    expect(plan.length).toBeGreaterThan(0);
    expect(plan.every((p) => (p.amount as number) > 0)).toBe(true);
  });

  it("a payment you record moves both balances, and deleting it takes it back", async () => {
    const a = open();
    await a.set("/ui/g", "Friday dinners");
    const [from, to] = ["Me", "Alex"], before = [a.net(from, "Friday dinners"), a.net(to, "Friday dinners")];
    await a.act("pay_new");
    await a.set("/pay/from", [from]);
    await a.set("/pay/to", [to]);
    await a.set("/pay/amount", 12.5);
    await a.act("save_payment");
    expect([a.net(from, "Friday dinners"), a.net(to, "Friday dinners")]).toEqual([round2(before[0] + 12.5), round2(before[1] - 12.5)]);
    const pay = a.v<Row[]>("debts").find((d) => d.expKey === "pay" && d.amount === -12.5)!;
    await a.act("del_payment", { id: pay.id });
    expect([a.net(from, "Friday dinners"), a.net(to, "Friday dinners")]).toEqual(before);
  });

  it("a payment needs two different people and an amount", async () => {
    const a = open();
    await a.act("pay_new");
    await a.set("/pay/from", ["Me"]);
    await a.set("/pay/to", ["Me"]);
    await a.set("/pay/amount", 5);
    await a.act("save_payment");
    expect(a.toasts.at(-1)).toMatch(/two different people/);
  });

  it("comments are kept on the expense and show in the activity feed", async () => {
    const a = open();
    const e = expenseOf(a, "Hostel, 4 nights");
    await a.act("open_x", { id: e.id });
    await a.act("comment_add");
    expect(a.toasts.at(-1)).toMatch(/Write a comment/);
    await a.set("/ui/comment", "Thanks Ana");
    await a.act("comment_add");
    expect(a.v<Row[]>("comments").filter((c) => c.exp === e.id).map((c) => c.text)).toEqual(["Thanks Ana"]);
    expect((a.v<Row[]>("view/feed") ?? [])[0]).toMatchObject({ text: expect.stringContaining("Thanks Ana") });
  });

  it("who you are: with no sharing it is settings.me; Nudge shares a reminder only for someone who owes", async () => {
    const a = open();
    await a.set("/ui/g", "Flat 12");
    expect(a.v("view/me")).toBe("Me");
    await a.act("nudge", { name: "Me" });
    expect(a.toasts.at(-1)).toMatch(/That's you/);
    const owing = ["Sam", "Jo"].find((n) => a.net(n, "Flat 12") < -0.005)!;
    await a.act("nudge", { name: owing });
    expect(a.shared).toHaveLength(1);
  });
});

describe("Split: recurring, groups, quick split", () => {
  it("a due recurring expense is added once, with its shares and debts, and moves its next date", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-12T12:00:00") });
    const a = open();
    await a.set("/ui/g", "Flat 12");
    const internet = expenseOf(a, "Internet");
    expect(a.v<Row[]>("view/due").map((e) => e.what)).toEqual(["Internet"]);
    const n = a.v<Row[]>("expenses").length;
    await a.act("post_due");
    expect(a.v<Row[]>("expenses")).toHaveLength(n + 1);
    const copy = a.v<Row[]>("expenses").find((e) => e.what === "Internet" && e.id !== internet.id)!;
    expect(copy).toMatchObject({ repeat: "", base: 60, date: "2026-12-12" });
    expect(debtsOf(a, copy).length).toBe(debtsOf(a, internet).length);
    expect(a.v<Row[]>("expenses").find((e) => e.id === internet.id)!.next).toBe("2027-01-12");
    expect(a.v<Row[]>("view/due")).toEqual([]);
  });

  it("a group can be made, edited with people, archived and brought back, and deleted with everything in it", async () => {
    const a = open();
    await a.act("group_new");
    await a.act("group_save");
    expect(a.toasts.at(-1)).toMatch(/name/);
    await a.set("/gdraft/name", "Ski week");
    await a.set("/gdraft/kind", ["Trip"]);
    await a.set("/gdraft/currency", ["CHF"]);
    await a.set("/ui/member", "Kim");
    await a.act("member_add");
    await a.act("member_add");
    await a.act("group_save");
    expect(a.v<Row[]>("groups").find((g) => g.value === "Ski week")).toMatchObject({ kind: "Trip", currency: "CHF", archived: false });
    expect(a.v<Row[]>("people").filter((p) => p.group === "Ski week").map((p) => p.value)).toEqual(["Me", "Kim"]);
    expect(a.v("view/cur")).toBe("CHF");
    await addExpense(a, { what: "Lift passes", amount: 300, payer: "Kim" });
    expect(a.net("Me", "Ski week")).toBe(-150);
    const g = a.v<Row[]>("groups").find((x) => x.value === "Ski week")!;
    await a.act("group_edit", { id: g.id });
    await a.act("group_archive");
    expect(a.v<Row[]>("view/groupChips").map((x) => x.value)).not.toContain("Ski week");
    await a.act("group_unarchive", { id: g.id });
    await a.act("group_edit", { id: g.id });
    await a.act("group_delete");
    expect(a.v<Row[]>("groups").some((x) => x.value === "Ski week")).toBe(false);
    for (const l of ["expenses", "splits", "debts", "people", "activity"]) expect(a.v<Row[]>(l).some((r) => r.group === "Ski week")).toBe(false);
    expect(a.rt.failures).toEqual([]);
  });

  it("tip and split: bill, tip percent, people, round up", async () => {
    const a = open();
    await a.set("/quick/bill", 84);
    await a.act("q_tip", { t: 20 });
    expect(a.v("view/qTip")).toBe(16.8);
    expect(a.v("view/qTotal")).toBe(100.8);
    expect(a.v("view/qEach")).toBe(50.4);
    await a.act("q_more");
    expect(a.v("view/qEach")).toBe(33.6);
    await a.set("/quick/roundUp", true);
    expect(a.v("view/qTotal")).toBe(101);
    await a.act("q_add");
    expect(a.rt.current).toBe("add");
    expect(a.v("draft/amount")).toBe(101);
  });
});

describe("Split: the data of the apps it absorbed still opens", () => {
  const groupsOf = (a: Session) => a.v<Row[]>("groups").map((g) => g.value);
  it("Split Bills as it was: people per group, expenses, debts by expense id, payments as debts, shares for every expense", () => {
    const old = legacy("split-bills");
    const a = open(old);
    expect(a.rt.failures).toEqual([]);
    expect(a.v("$version")).toBe(1);
    expect(groupsOf(a)).toEqual((old.groups as Row[]).map((g) => g.value));
    expect(a.v<Row[]>("expenses")).toHaveLength((old.expenses as Row[]).length);
    expect(a.v<Row[]>("people")).toHaveLength((old.people as Row[]).length * (old.groups as Row[]).length);
    const ids = new Set(a.v<Row[]>("expenses").map((e) => e.id));
    for (const d of a.v<Row[]>("debts").filter((x) => x.expKey !== "pay")) expect(ids.has(d.expKey)).toBe(true);
    expect(a.v<Row[]>("debts").filter((d) => d.expKey === "pay")).toHaveLength((old.payments as Row[]).length);
    for (const e of a.v<Row[]>("expenses")) expect(round2(a.v<Row[]>("splits").filter((s) => s.exp === e.id).reduce((s, r) => s + (r.owed as number), 0))).toBe(e.base);
    // the debts Money reads are still there, under the same name
    expect(a.v<Row[]>("debts").filter((d) => d.settled === false && d.debtor === "Me").length).toBeGreaterThan(0);
    // and the balances in every group still add up
    for (const g of groupsOf(a)) {
      const members = a.v<Row[]>("people").filter((p) => p.group === g).map((p) => p.value as string);
      expect(round2(members.reduce((s, m) => s + a.net(m, g as string), 0))).toBe(0);
    }
    expect(a.v<Row[]>("expenses")).toHaveLength((old.expenses as Row[]).length);
  });

  it("Group Expenses: members become people of every group, its signed shares become debts, its payments become payments", () => {
    const old = legacy("group-expenses");
    const a = open(old);
    expect(a.rt.failures).toEqual([]);
    expect(a.v<Row[]>("expenses")).toHaveLength((old.expenses as Row[]).length);
    expect(a.v<Row[]>("people").length).toBe((old.members as Row[]).length * (old.groups as Row[]).length);
    // what each person owes the payer, per expense, is what its split rows said
    for (const e of old.expenses as Row[]) {
      const owedBy = (old.splits as Row[]).filter((s) => s.exp === e.id && (s.net as number) < 0 && s.person !== e.payer);
      const got = a.v<Row[]>("debts").filter((d) => d.expKey === e.id);
      expect(got.map((d) => [d.debtor, d.amount]).sort()).toEqual(owedBy.map((s) => [s.person, round2(-(s.net as number))]).sort());
    }
    expect(a.v<Row[]>("debts").filter((d) => d.expKey === "pay").map((d) => [d.debtor, d.creditor, d.amount])).toEqual((old.payments as Row[]).map((p) => [p.from, p.to, -(p.amount as number)]));
    // the only balance that moved is by the cent rounding the old splits carried
    for (const g of groupsOf(a)) {
      const members = a.v<Row[]>("people").filter((p) => p.group === g).map((p) => p.value as string);
      expect(Math.abs(members.reduce((s, m) => s + a.net(m, g as string), 0))).toBeLessThan(0.05);
    }
  });

  it("Trip Split, Shared Bills and Trip Share: each cost or bill becomes an expense shared equally by everyone named, to the cent", () => {
    const trip = open(legacy("trip-split"));
    expect(trip.rt.failures).toEqual([]);
    expect(trip.v<Row[]>("expenses").map((e) => [e.what, e.base]).sort()).toEqual([["Apartment", 420], ["Dinner at Ramiro", 96.5], ["Tram passes", 36]]);
    expect(trip.v<Row[]>("people").map((p) => p.value)).toEqual(["Ana", "Ben", "Chloe"]);
    const group = trip.v<Row[]>("groups")[0].value as string;
    expect(trip.net("Ana", group)).toBe(round2(420 - 552.5 / 3));
    expect(round2(["Ana", "Ben", "Chloe"].reduce((s, m) => s + trip.net(m, group), 0))).toBe(0);
    for (const e of trip.v<Row[]>("expenses")) expect(round2(trip.v<Row[]>("splits").filter((x) => x.exp === e.id).reduce((s, r) => s + (r.owed as number), 0))).toBe(e.base);

    const bills = open(legacy("shared-bills"));
    expect(bills.rt.failures).toEqual([]);
    expect(bills.v<Row[]>("expenses")).toHaveLength((legacy("shared-bills").bills as Row[]).length);
    expect(bills.v<Row[]>("people").map((p) => p.value).sort()).toEqual(["Alex", "Jo", "Sam"]);
    const paid = (legacy("shared-bills").bills as Row[]).find((b) => b.settled)!;
    expect(bills.v<Row[]>("debts").filter((d) => d.what === paid.bill).every((d) => d.settled === true)).toBe(true); // a settled bill stays settled

    const ride = open(legacy("trip-share"));
    expect(ride.rt.failures).toEqual([]);
    expect(ride.v<Row[]>("expenses").map((e) => e.base).sort()).toEqual([12, 48, 60]);
    expect(ride.v<Row[]>("people").map((p) => p.value).sort()).toEqual(["Friend 1", "Friend 2", "Me"]);
  });

  it("opens again without running the update twice", () => {
    const a = open(legacy("split-bills"));
    const again = open(a.rt.data as Row);
    expect(again.v<Row[]>("debts")).toHaveLength(a.v<Row[]>("debts").length);
    expect(again.v<Row[]>("people")).toHaveLength(a.v<Row[]>("people").length);
  });
});
