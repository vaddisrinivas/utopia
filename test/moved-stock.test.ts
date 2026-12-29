// Apps with screens of their own where two people change one number at once, each without a connection: what is in the house, what to buy,
// glasses of water, drinks, sightings, scores, the packing list. A tap is a row (`moved`, packages/blocks/bank.ts), so both count, whichever
// device syncs first; also with one device still on 2.8.7's own app file, and with what 2.8.7 saved.
import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DATA_VERSION, initialData, parsePackage } from "@utopia/runtime/package";
import { apart, startClock } from "./support/apart";
import { open, shipped, type Row } from "./support/families";

type App = ReturnType<typeof open>;
type Do = (a: App) => Promise<unknown>;
const old = (id: string) => parsePackage(JSON.parse(execFileSync("git", ["show", `v2.8.7:apps/${id}.utopia.json`], { encoding: "utf8", maxBuffer: 1e8 })), true);
beforeEach(startClock);
afterEach(() => { vi.useRealTimers(); });
const day = "2026-12-23", item = { id: "a", name: "Rice", room: "Pantry", expires: "", min: 1, aisle: "Other", store: "Market", got: false };
const typed = (n: number, draft: string, field: string, edit = "edit", save = "save"): Do => async (a) => { await a.act(edit, { id: "a" }); await a.set(`${draft}/${field}`, n); await a.act(save); };

/** app: its list, a row, the number, two different changes and what each does, how a number is typed over, the list as shown. */
type Case = { id: string; list: string; field: string; row: object; more?: Do; less?: Do; up?: number; down?: number; type?: (n: number) => Do };
const bump = (f: string): Do => (a) => a.act("bump", { id: "a", v: now(a, f) ?? a.rows(LIST[f])[0][f] }), LIST: Record<string, string> = { count: "sightings", goals: "stat lines", points: "score lines" }, now = (a: App, f: string) => { const c = Object.entries(a.at<Record<string, unknown>>("view") ?? {}).filter(([k]) => k.startsWith("moved_")).flatMap(([, l]) => l as Row[]).find((r) => r.id === "a" && f in r); return c?.[f] as number | undefined; };
const CASES: Case[] = [
  { id: "home-stock", list: "items", field: "qty", row: item, more: (a) => a.act("more", { id: "a", qty: a.rows("view/list")[0].qty }), less: (a) => a.act("use", { id: "a", qty: a.rows("view/list")[0].qty, name: "Rice" }) },
  { id: "household-os", list: "items", field: "qty", row: item, less: (a) => a.act("use_one", { id: "a" }), type: (n) => typed(n, "/draft/item", "qty", "edit_item", "save_item") },
  { id: "cart-pal", list: "items", field: "qty", row: item, more: (a) => a.act("usual", { name: "Rice", aisle: "Other", store: "Market" }), type: (n) => typed(n, "/draft", "qty") },
  { id: "grocery-run", list: "items", field: "qty", row: item, up: 3, more: async (a) => { await a.set("/draft/name", "Rice"); await a.set("/draft/qty", 3); await a.act("quick"); }, type: (n) => typed(n, "/draft", "qty") },
  { id: "calorie-log", list: "waterlog", field: "glasses", row: { id: "a", date: day }, more: (a) => a.act("water_up"), less: (a) => a.act("water_down") },
  { id: "nutri-meal-plan-week", list: "waterlog", field: "glasses", row: { id: "a", date: day }, more: (a) => a.act("water_up"), less: (a) => a.act("water_down") },
  { id: "alcohol-free-days", list: "days", field: "drinks", row: { id: `d-${day}`, date: day, dry: false, skip: false, urge: 0, trigger: "None", mood: "", note: "" }, more: (a) => a.act("checkin", { dry: false }), type: (n) => async (a) => { await a.act("edit", { id: `d-${day}` }); await a.set("/draft/drinks", n); await a.act("save"); } },
  { id: "bird-sightings", list: "sightings", field: "count", row: { id: "a", species: "Wren", date: day }, more: bump("count"), type: (n) => typed(n, "/draft", "count") },
  { id: "squadsheet-stats", list: "stat lines", field: "goals", row: { id: "a", name: "Kim", assists: 1 }, more: bump("goals"), type: (n) => typed(n, "/draft", "goals") },
  { id: "tabletop-score-sheet", list: "score lines", field: "points", row: { id: "a", player: "Kim", name: "Kim", round: 1 }, more: bump("points"), type: (n) => typed(n, "/draft", "points") },
  { id: "travel", list: "pack", field: "qty", row: { id: "a", name: "Socks", trip: "t1", cat: "Clothes", done: false, who: "" }, more: (a) => a.act("pack_more", { id: "a", qty: now(a, "qty") ?? a.rows("pack")[0].qty }), less: (a) => a.act("pack_less", { id: "a", qty: now(a, "qty") ?? a.rows("pack")[0].qty }) },
  { id: "food", list: "pantry", field: "qty", row: { id: "a", name: "Rice", where: "pantry", expires: "" }, less: (a) => a.act("use_item", { id: "a", name: "Rice", qty: now(a, "qty") ?? a.rows("pantry")[0].qty }) },
];
describe.each(CASES)("$id", ({ id, list, field, row, more, less, up = 1, down = 1, type }) => {
  const pkg = shipped(id), base = initialData(old(id)) as Record<string, unknown>, lists = Object.fromEntries(Object.entries(base).filter(([, v]) => Array.isArray(v)).map(([k]) => [k, []]));
  const start = { ...lists, ...(id === "travel" && { trips: [{ id: "t1", name: "Lisbon", cur: "EUR" }] }), ...(base[DATA_VERSION] ? { [DATA_VERSION]: base[DATA_VERSION] } : {}), [list]: [{ ...row, [field]: 7 }] };
  const has = (a: App) => ((a.at<Record<string, Row[]>>("view")?.[`moved_${list.replace(" ", "_")}`] ?? a.rows(list))[0] as Row)[field];
  const one = (more ?? less)!, by = more ? up : -down, two = (less ?? more)!, by2 = less ? -down : up;
  it("both changes count, whichever device syncs first, also the same one twice", async () => {
    for (const first of [0, 1] as const) { expect(await apart(pkg, start, [[0, one], [1, two]], (a, o) => [has(a), o.length], first)).toEqual([[7 + by + by2, 0], [7 + by + by2, 0]]); expect(await apart(pkg, start, [[0, one], [0, one], [1, one]], (a, o) => [has(a), o.length], first)).toEqual([[7 + 3 * by, 0], [7 + 3 * by, 0]]); }
  });
  it("with one device on 2.8.7 every change counts once, and what 2.8.7 saved goes on from its number", async () => {
    const was = old(id); for (const first of [0, 1] as const) expect(await apart(pkg, start, [[0, one], [1, one]], (a) => has(a), first, [pkg, was])).toEqual([7 + 2 * by, 7 + 2 * by]);
    const b = open(was, structuredClone(start)); await one(b); const a = open(pkg, structuredClone(b.rt.data)); expect(has(a)).toBe(7 + by); await one(a); expect([has(a), a.rt.failures]).toEqual([7 + 2 * by, []]);
  });
  it.runIf(type)("a number typed over it stands, taps go on from there, and a form saved unchanged keeps what another device did", async () => {
    const a = open(pkg, structuredClone(start)); await one(a); await type!(20)(a); expect(has(a)).toBe(20); await one(a); expect([has(a), a.rt.failures]).toEqual([20 + by, []]);
    for (const first of [0, 1] as const) expect(await apart(pkg, start, [[0, type!(7)], [1, one]], (x) => has(x), first)).toEqual([7 + by, 7 + by]);
    expect(await apart(pkg, start, [[0, type!(20)], [1, type!(30)]], (_, o) => o.length, 0)).toEqual([1, 1]);
  });
});
it("the last one used on two devices is none left, and a delivery typed later is that number", async () => {
  const use: Do = (a) => a.act("use_one", { id: "a" }), pkg = shipped("household-os"), start = { items: [{ ...item, qty: 1 }] };
  for (const x of await apart(pkg, start, [[0, use], [1, use]], (a) => [a.rows("view/items")[0].qty, structuredClone(a.rt.data)] as const, 0)) { expect(x[0]).toBe(0); const a = open(pkg, x[1]); await typed(6, "/draft/item", "qty", "edit_item", "save_item")(a); expect(a.rows("view/items")[0].qty).toBe(6); }
});
it("the first glass and the first drink of the day on two devices are two", async () => {
  for (const id of ["calorie-log", "nutri-meal-plan-week"]) for (const x of await apart(shipped(id), { waterlog: [] }, [[0, (a) => a.act("water_up")], [1, (a) => a.act("water_up")]], (a) => a.at("view/s/water"), 0)) expect(x, id).toBe(2);
  for (const x of await apart(shipped("alcohol-free-days"), { days: [] }, [[0, (a) => a.act("checkin", { dry: false })], [1, (a) => a.act("checkin", { dry: false })]], (a) => a.rows("view/moved_days")[0].drinks, 0)) expect(x).toBe(2);
});
it("a paper graded on two devices is two fewer to grade; one recipe shopped on two is bought for twice", async () => {
  const grade = (s: string): Do => async (a) => { await a.set("/draft", { assignment: "Essay", student: s, score: 80, date: day, notes: "" }); await a.act("save"); };
  for (const x of await apart(shipped("gradebook"), { grades: [], tasks: [{ id: "a", assignment: "Essay", ungraded: 7, due: day }] }, [[0, grade("Ann")], [1, grade("Ben")]], (a) => a.rows("view/moved_tasks")[0].ungraded, 0)) expect(x).toBe(5);
  const a = open(shipped("gradebook"), { grades: [], tasks: [{ id: "a", assignment: "Essay", ungraded: 7, due: day }] }); await grade("Ann")(a); await a.act("task_done", { id: "a" }); expect(a.rows("view/moved_tasks")[0].ungraded).toBe(0);
  const shop: Do = (a) => a.act("shop_recipe", { id: "r", servings: 2 });
  for (const x of await apart(shipped("food"), { [DATA_VERSION]: 2, recipes: [{ id: "r", name: "Risotto", servings: 2, ingredients: [{ name: "Rice", qty: 200, unit: "g", aisle: "Other" }] }], shopping: [{ id: "a", name: "Rice", qty: 100, unit: "g", aisle: "Other", recipe: "", done: false }] }, [[0, shop], [1, shop]], (a) => a.rows("view/moved_shopping")[0].qty, 0)) expect(x).toBe(500);
});

it("grocery-run as 2.8.10 brought it counts up on this code: the same word is one line, a longer one is another", async () => {
  const app = parsePackage(JSON.parse(execFileSync("git", ["show", "77d04bfa2:apps/grocery-run.utopia.json"], { encoding: "utf8", maxBuffer: 1e8 })), true), a = open(app, { items: [{ ...item, qty: 2 }] });
  const add = async (name: string, qty: number) => { await a.set("/draft/name", name); await a.set("/draft/qty", qty); await a.act("quick"); };
  await add("Rice", 3); await add("Rice cakes", 1);
  expect(Object.fromEntries(a.rows("view/moved_items").map((r) => [r.name, r.qty]))).toEqual({ Rice: 5, "Rice cakes": 1 });
});
