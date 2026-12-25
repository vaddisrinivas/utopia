// Money two devices move at the same time, each without a connection: transfers, budgets, goals, purchases split in two, points at home.
// The row that moved it is what counts (`moved`, packages/blocks/bank.ts), so both stand, whichever device syncs first, and a row changed or
// deleted later takes its part along. Then the same with one device still on 2.8.7's own app file, and what 2.8.7 saved.
import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DATA_VERSION, parsePackage } from "@utopia/runtime/package";
import { apart, startClock } from "./support/apart";
import { open, shipped, type Row } from "./support/families";
import { alive } from "./setup/caseStop";
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 }); // in-memory, but slow on a busy Mac: every restart loads the app again

type App = ReturnType<typeof open>;
type Work = Parameters<typeof apart>[2];
const old = (id: string) => parsePackage(JSON.parse(execFileSync("git", ["show", `v2.8.7:apps/${id}.utopia.json`], { encoding: "utf8", maxBuffer: 1e8 })), true);
/** What both show in the end, whichever syncs first, and how many fields the core asks about. */
const both = async (id: string, start: object, work: Work, read: (a: App) => unknown, want: unknown, asks = 0, ran = [shipped(id), shipped(id)]) => {
  for (const first of [0, 1] as const) alive(), expect(await apart(shipped(id), start, work, (a, c) => [read(a), c.length], first, ran), `device ${first + 1} first`).toEqual([[want, asks], [want, asks]]);
};
beforeEach(startClock);
afterEach(() => { vi.useRealTimers(); });

const APPS = {
  money: { cats: "budgets", limit: "limit", cat: "cat", buys: "expenses", what: "name", in: "cat", edit: "edit", draft: "draft" },
  "envelope-budget": { cats: "envelopes", limit: "budget", cat: "name", buys: "transactions", what: "what", in: "envelope", edit: "edit_tx", draft: "tx" },
} as const;
describe.each(Object.entries(APPS))("%s", (id, k) => {
  const start = {
    ...(id === "money" && { [DATA_VERSION]: 2 }), deposits: [], bills: [], rates: [], // as 2.8.7 saved it
    accounts: [{ id: "c", name: "Checking", kind: "Asset", balance: 1000.1, cur: "USD", base: 1000.1 }, { id: "s", name: "Savings", kind: "Asset", balance: 100, cur: "USD", base: 100 }, { id: "d", name: "Card", kind: "Debt", balance: 400, cur: "USD", base: 400 }],
    [k.cats]: [{ id: "f", [k.cat]: "Food", [k.limit]: 300 }, { id: "t", [k.cat]: "Travel", [k.limit]: 200 }, { id: "h", [k.cat]: "Home", [k.limit]: 50 }],
    [k.buys]: [{ id: "x", [k.what]: "Market", amount: 100, [k.in]: "Food", date: "2026-12-20", account: "" }], transfers: [], income: 1000,
  };
  const shown = (a: App) => ["c", "s", "d"].map((i) => a.rows("view/accounts").find((x) => x.id === i)?.balance), limits = (a: App) => (a.rows(`view/${k.cats}`).length ? a.rows(`view/${k.cats}`) : a.rows(k.cats)).map((x) => x[k.limit]);
  const move = (from: string, to: string, n: number) => async (a: App) => { await a.act("transfer"); await a.set("/tdraft/from", [from]); await a.set("/tdraft/to", [to]); await a.set("/tdraft/amount", n); await a.act("save_transfer"); };
  const shift = (from: string, to: string, n: number) => async (a: App) => { await a.set("/mdraft/from", [from]); await a.set("/mdraft/to", [to]); await a.set("/mdraft/amount", n); await a.act("move_budget"); };
  const type = (n: number, name = "Checking") => async (a: App) => { await a.act("edit_acct", { id: "c", kind: "Asset" }); await a.set("/adraft/balance", n); await a.set("/adraft/name", name); await a.act("save_acct"); };
  const split = (n: number, to = "Travel") => async (a: App) => { await a.act(k.edit, { id: "x", cat: "Food" }); await a.act("split"); await a.set("/sdraft/amount", n); await a.set("/sdraft/cat", [to]); await a.act("save_split"); };
  const buys = (a: App) => (a.rows("view/all").length ? a.rows("view/all") : a.rows(k.buys)).map((x) => x.amount as number).sort((p, q) => q - p);

  it("two transfers both count, also to a debt", () => both(id, start, [[0, move("Checking", "Savings", 30.05)], [1, move("Checking", "Card", 20)]], (a) => [...shown(a), a.at("view/s/assets"), a.at("view/s/debts"), a.rows("transfers").length], [950.05, 130.05, 380, 1080.1, 380, 2]));
  it("the same transfer entered on both is two transfers", () => both(id, start, [[0, move("Card", "Savings", 10)], [1, move("Card", "Savings", 10)]], shown, [1000.1, 120, 420]));
  it("a transfer deleted on one and changed on the other: a question on the row, and the balance follows the row", async () => {
    const own = { ...start, transfers: [{ id: "r", name: "Checking → Savings", amount: 30, date: "2026-12-20", account: "Checking", up: ["s"], down: ["c"] }] };
    expect(shown(open(shipped(id), own))).toEqual([970.1, 130, 400]);
    const got = await Promise.all(([0, 1] as const).map((first) => apart(shipped(id), own, [[0, (a) => a.set("/transfers", [])], [1, (a) => a.set("/transfers/0/amount", 50)]], (a, c) => ({ n: a.rows("transfers").reduce((s, r) => s + (r.amount as number), 0), has: shown(a), asks: c.length }), first)));
    for (const x of got.flat()) { expect(x.has).toEqual([1000.1 - x.n, 100 + x.n, 400]); expect(x.asks).toBeGreaterThan(0); }
    const a = open(shipped(id), own); await a.set("/transfers", []); expect(shown(a)).toEqual([1000.1, 100, 400]);
  });
  it("different balances typed on two devices are a question; the same one is not", async () => {
    await both(id, start, [[0, type(900)], [1, type(900)]], shown, [900, 100, 400]);
    for (const x of await apart(shipped(id), start, [[0, type(900)], [1, type(950)]], (a, c) => c.length, 0)) expect(x).toBe(1);
  });
  it("a name changed on one keeps the transfer made on the other, and so does a balance typed", async () => {
    await both(id, start, [[0, type(1000.1, "Daily")], [1, move("Checking", "Savings", 30)]], (a) => [shown(a), a.rows("accounts")[0].name], [[970.1, 130, 400], "Daily"]);
    await both(id, start, [[0, type(900)], [1, move("Checking", "Savings", 30)]], shown, [870, 130, 400]);
  });
  it("after transfers: a typed balance and a reconciled one show as typed, and a debt that was an asset keeps its number", async () => {
    const a = open(shipped(id), structuredClone(start)); await move("Checking", "Savings", 30)(a); await type(500)(a); expect(shown(a)).toEqual([500, 130, 400]);
    await a.act("reconcile", { id: "s" }); await a.set("/ui/rbal", 222.22); await a.act("save_reconcile"); expect(shown(a)).toEqual([500, 222.22, 400]);
    await a.act("edit_acct", { id: "s", kind: "Asset" }); await a.set("/adraft/kind", ["Debt"]); await a.act("save_acct"); expect([shown(a), a.at("view/s/debts"), a.rt.failures]).toEqual([[500, 222.22, 400], 622.22, []]);
  });
  it("budget moved on two devices adds up", () => both(id, start, [[0, shift("Food", "Travel", 40)], [1, shift("Food", "Home", 25.5)]], (a) => [limits(a), a.at(id === "money" ? "view/s/budget" : "view/s/budgeted")], [[234.5, 240, 75.5], 550]));
  it("one purchase split on two devices: both parts come off it, equal ones too, and a part deleted goes back", async () => {
    await both(id, start, [[0, split(30)], [1, split(20, "Home")]], buys, [50, 30, 20]); await both(id, start, [[0, split(30)], [1, split(30, "Home")]], buys, [40, 30, 30]);
    const a = open(shipped(id), structuredClone(start)); await split(30)(a); expect(buys(a)).toEqual([70, 30]);
    await a.act(k.edit, { id: "x", cat: "Food" }); await a.set(`/${k.draft}/amount`, 60); await a.act(id === "money" ? "save" : "save_tx"); expect(buys(a)).toEqual([60, 30]);
    await a.set(`/${k.buys}`, a.rows(k.buys).filter((x) => x.id === "x")); expect([buys(a), a.rt.failures]).toEqual([[90], []]);
  });

  describe("with 2.8.7", () => {
    it("one device here, one on 2.8.7: every change counts once", async () => {
      for (const ran of [[shipped(id), old(id)], [old(id), shipped(id)]]) {
        await both(id, start, [[0, move("Checking", "Savings", 30)], [1, move("Checking", "Card", 20)]], shown, [950.1, 130, 380], 0, ran);
        await both(id, start, [[0, shift("Food", "Travel", 40)], [1, shift("Food", "Home", 25)]], limits, [235, 240, 75], 0, ran);
        await both(id, start, [[0, split(30)], [1, split(20, "Home")]], buys, [50, 30, 20], 0, ran);
      }
    });
    it("what 2.8.7 saved opens the same to the cent, and goes on from there", async () => {
      const b = open(old(id), structuredClone(start)); await move("Checking", "Savings", 30.05)(b); await shift("Food", "Travel", 40)(b); await split(30)(b);
      const was = [shown(b), b.rows(k.cats).map((x) => x[k.limit]), b.rows(k.buys).map((x) => x.amount), b.at("view/s/worth"), b.at("view/s/spent") ?? b.at("view/s/month")];
      const a = open(shipped(id), structuredClone(b.rt.data)); expect([shown(a), limits(a), a.rows("view/all").map((x) => x.amount), a.at("view/s/worth"), a.at("view/s/spent") ?? a.at("view/s/month")]).toEqual(was);
      await move("Checking", "Savings", 0.05)(a); expect([shown(a), a.rt.failures]).toEqual([[970, 130.1, 400], []]);
    });
  });
});

describe("money: goals, currencies, what comes in", () => {
  const start = { [DATA_VERSION]: 2, goals: [{ id: "g", name: "Trip", target: 1000, saved: 100, by: "" }] }, saved = (a: App) => a.rows("view/goals_plan")[0].saved;
  const put = (n: number) => async (a: App) => { await a.set("/ui/topup", n); await a.act("add_money", { id: "g" }); };
  const type = (n: number, name = "Trip") => async (a: App) => { await a.act("edit_goal", { id: "g" }); await a.set("/gdraft/saved", n); await a.set("/gdraft/name", name); await a.act("save_goal"); };
  it("money added to a goal on two devices adds up, the same amount too", async () => { await both("money", start, [[0, put(50)], [1, put(25.5)]], saved, 175.5); await both("money", start, [[0, put(50)], [1, put(50)]], saved, 200); });
  it("a goal renamed on one keeps what the other added", () => both("money", start, [[0, type(100, "Holiday")], [1, put(50)]], (a) => [saved(a), a.rows("goals")[0].name], [150, "Holiday"]));
  it("says what is saved now, and when the target is reached", async () => { const a = open(shipped("money"), structuredClone(start)); await put(50)(a); expect(a.said.at(-1)).toContain("150"); await put(850)(a); expect(a.said.at(-1)).toContain("reached its target"); });
  it("with 2.8.7 on the other device", async () => { for (const ran of [[shipped("money"), old("money")], [old("money"), shipped("money")]]) await both("money", start, [[0, put(50)], [1, put(25)]], saved, 175, 0, ran); });
  it("a balance in another currency counts in the main one after a transfer and a new rate", async () => {
    const a = open(shipped("money"), { [DATA_VERSION]: 3, settings: { currency: "USD" }, rates: [{ id: "r", cur: "EUR", rate: 1.1 }], transfers: [], accounts: [{ id: "e", name: "Trip", kind: "Asset", balance: 200, cur: "EUR", base: 220 }, { id: "c", name: "Checking", kind: "Asset", balance: 100, cur: "USD", base: 100 }] });
    await a.set("/tdraft/from", ["Trip"]); await a.set("/tdraft/to", ["Checking"]); await a.set("/tdraft/amount", 50); await a.act("save_transfer"); expect(a.at("view/s/assets")).toBe(315);
    await a.set("/rates/0/rate", 1.2); expect([a.at("view/s/assets"), a.rt.failures]).toEqual([330, []]);
  });
  it("a purchase in another currency keeps both its amounts when split", async () => {
    const a = open(shipped("money"), { [DATA_VERSION]: 3, settings: { currency: "USD" }, rates: [{ id: "r", cur: "EUR", rate: 1.1 }], expenses: [{ id: "x", name: "Hotel", amount: 110, orig: 100, cur: "EUR", cat: "Food", date: "2026-12-20" }] });
    await a.act("edit", { id: "x", cat: "Food" }); await a.set("/sdraft/amount", 40); await a.set("/sdraft/cat", ["Travel"]); await a.act("save_split");
    expect(a.rows("view/all").map((x) => [x.amount, x.orig]).sort()).toEqual([[44, 40], [66, 60]]);
  });
  it("jars and envelopes come in with the number their own app shows", async () => {
    const a = open(shipped("money"), { goals: [], budgets: [] }); (a.rt as unknown as { host: { linked: () => object } }).host.linked = () => ({ "savings-jars": { jars: [{ id: "j", name: "Trip", goal: 500, saved: 100 }], tally: [{ id: "1", item: "j", amount: 25, at: "2026-12-20" }] }, "envelope-budget": { envelopes: [{ id: "f", name: "Food", budget: 300, type: "Need" }], moves: [{ id: "m", amount: 40, up: [], down: ["f"] }] } });
    a.rt.relink(); await a.act("bring_jars"); await a.act("bring_envelopes");
    expect([a.rows("goals").map((g) => g.saved), a.rows("budgets").map((b) => b.limit), a.rt.failures]).toEqual([[125], [260], []]);
  });
});

describe("household-os: points", () => {
  const start = { members: [{ id: "m", name: "Mia", order: 1, points: 50, kid: true }], chores: [{ id: "a", title: "Bins", who: "m", every: "week", points: 10, turn: "stay" }, { id: "b", title: "Dishes", who: "m", every: "day", points: 5, turn: "stay" }], rewards: [{ id: "r", title: "Film", cost: 20 }], chorelog: [], claims: [] };
  const points = (a: App) => a.rows("view/board")[0].points, done = (id: string) => (a: App) => a.act("complete_chore", { id }), claim = async (a: App) => { await a.set("/ui/spender", ["m"]); await a.act("claim", { id: "r" }); };
  it("two chores done apart both earn, and a reward claimed meanwhile comes off", async () => { await both("household-os", start, [[0, done("a")], [1, done("b")]], points, 65); await both("household-os", start, [[0, done("a")], [1, claim]], points, 40); await both("household-os", start, [[0, claim], [1, claim]], points, 10); });
  it("with 2.8.7 on the other device", async () => { for (const ran of [[shipped("household-os"), old("household-os")], [old("household-os"), shipped("household-os")]]) await both("household-os", start, [[0, done("a")], [1, claim]], points, 40, 0, ran); });
  it("what 2.8.7 saved opens with the same points", async () => { const b = open(old("household-os"), structuredClone(start)); await done("a")(b); await claim(b); expect(points(b)).toBe(40); const a = open(shipped("household-os"), structuredClone(b.rt.data)); expect(points(a)).toBe(40); await claim(a); await claim(a); expect([points(a), (a.rows("claims") as Row[]).length, a.rt.failures]).toEqual([0, 3, []]); });
});
