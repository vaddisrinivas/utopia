// Yen and won have no cents, a Kuwaiti dinar has a thousand fils: every app in which a person picks the currency books, splits, taxes and shows amounts in the coins that currency has.
import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { open, shipped } from "./support/families";

const digits = (currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
const fits = (n: number, cur: string) => Math.abs(n * 10 ** digits(cur) - Math.round(n * 10 ** digits(cur))) < 1e-6;
const CASES: [cur: string, amount: number, each: number][] = [["JPY", 100, 33], ["KRW", 100, 33], ["KWD", 100, 33.333], ["USD", 100, 33.33]];
const total = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 1e6) / 1e6;

it.each(CASES)("group expenses in %s: %d by three, what is owed adds up and is paid in whole coins", async (cur, amount, each) => {
  const a = open(shipped("group-expenses"), { expenses: [], splits: [], payments: [] });
  await a.set("/settings/currency", [cur]); await a.act("new");
  for (const [k, v] of Object.entries({ what: "Dinner", amount, rate: 1, currency: [cur], payer: ["Alex"], split: ["equal"], people: ["Me", "Alex", "Bri"] })) await a.set(`/draft/${k}`, v);
  await a.act("save"); await a.act("settle_up");
  expect(a.rows("ui/plan").map((p) => [p.from, p.to, p.amount])).toEqual([["Me", "Alex", each], ["Bri", "Alex", each]]);
  expect(total(a.rows("splits").map((s) => s.net as number))).toBe(0);
  expect(a.rt.failures).toEqual([]);
});

it.each(CASES)("split bills in %s: %d by three, the shares are whole coins and add up", async (cur, amount, each) => {
  const a = open(shipped("split-bills"), { expenses: [], splits: [], debts: [], groups: [{ id: "g", value: "Trip", label: "Trip" }], people: ["Me", "Ana", "Ben"].map((value) => ({ id: value, value, label: value, group: "Trip" })) });
  await a.set("/groups", a.rows("groups").map((g) => ({ ...g, currency: cur }))); await a.set("/ui/g", ["Trip"]); await a.act("new");
  await a.set("/draft/what", "Dinner"); await a.set("/draft/amount", amount); await a.act("save");
  const shares = a.rows("splits").map((s) => s.owed as number);
  expect([shares.slice(0, 2), total(shares)]).toEqual([[each, each], amount]);
  expect(shares.every((n) => fits(n, cur))).toBe(true);
  await a.act("build_plan"); expect(a.rows("ui/plan").every((p) => fits(p.amount as number, cur))).toBe(true);
  expect(a.rt.failures).toEqual([]);
});

it.each([["JPY", 1001, 0.5, 501], ["KRW", 1001, 0.5, 501], ["KWD", 1.005, 1, 1.005], ["USD", 10.01, 0.3, 3]] as [string, number, number, number][])("money in %s: an amount of %d at a rate of %d is booked in its coins, and the sums keep them", async (cur, amount, rate, booked) => {
  const a = open(shipped("money"), { expenses: [], rates: [{ id: "r", cur: "CHF", rate }] });
  await a.set("/settings/currency", cur); await a.act("new");
  await a.set("/draft/name", "Tea"); await a.set("/draft/amount", amount); await a.set("/draft/cat", ["Food"]); await a.set("/draft/cur", ["CHF"]);
  await a.act("save");
  expect([a.rows("expenses")[0].amount, a.at("view/s/month")]).toEqual([booked, booked]);
  await a.act("save_split"); await a.set("/ui/editing", a.rows("expenses")[0].id); await a.set("/draft/amount", 9); await a.set("/sdraft", { amount: 4, cat: ["Food"] }); await a.act("save_split");
  expect(a.said.at(-1)).toBe(`Split off ${(4).toFixed(digits(cur))} · ${(5).toFixed(digits(cur))} stays`);
  expect(a.rt.failures).toEqual([]);
});

it.each(CASES)("a trip in %s: %d shared by three is a share in its coins", async (cur, amount, each) => {
  const pkg = shipped("travel"), a = open(pkg, { spend: [{ id: "s", trip: "t1", title: "Boat", amt: amount, shared: true, date: "2027-01-14" }] });
  await a.set("/trips", a.rows("trips").map((t) => ({ ...t, cur }))); await a.set("/ui/trip", "t1");
  expect([a.at("view/s/n"), a.at("view/s/share"), a.at("view/s/spent")]).toEqual([3, each, amount]);
});

it.each([["JPY", 100], ["KRW", 100], ["KWD", 1.005]] as [string, number][])("tours in %s: the total and the average keep the coins", async (cur, price) => {
  const a = open(shipped("tour-bookings"), { tours: [{ id: "a", name: "Boat", price, cur }] });
  await a.set("/settings/currency", cur);
  expect([Number(a.at("view/s/total")), Number(a.at("view/s/avg"))]).toEqual([price, price]);
});

it("an app that rounds to cents offers no currency without them", () => {
  const PERCENT = '{"@call":"round","args":{"value":{"@call":"div","args":{"a":100,"b":{"@call":"length","args":{"value":{"@path":"/draft/rows"}}}}},"digits":2}}', CODE = /"value":"([A-Z]{3})"/g, known = new Set(Intl.supportedValuesOf("currency")), wrong: string[] = [];
  for (const f of readdirSync("apps").filter((x) => x.endsWith(".utopia.json"))) {
    const pkg = JSON.parse(readFileSync(`apps/${f}`, "utf8")); delete pkg.utopia.data?.migrations; // what was saved before had cents
    const s = JSON.stringify(pkg); if (!/moneyFormat|formatCurrency/.test(s)) continue;
    const odd = [...s.matchAll(CODE)].map((m) => m[1]).filter((c) => known.has(c) && digits(c) !== 2);
    if (odd.length && /"digits":2\}/.test(s.replaceAll(PERCENT, ""))) wrong.push(f.replace(".utopia.json", ""));
  }
  expect(wrong).toEqual([]);
});
