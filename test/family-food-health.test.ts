// The parts of the Food and Health families, on rows and numbers: a week, one shopping list, who must not eat what, dates that run out, ticks with a history, pills left, a trend, a page for the doctor.
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { check } from "@utopia/runtime/package";
import * as crdt from "@utopia/runtime/session/crdt";
import type { Variant } from "../scripts/lib/familygen.mjs";
import { make, open } from "./support/families";

const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, "0")).join("-"); };
const app = (family: string, items: string, fields: Variant["fields"], w: string[], desc = "A list.") => make({ family, id: "test-app", name: "Test App", icon: "label", color: "#2a9d8f", desc, item: items.replace(/s$/, ""), items, fields, seed: [], with: w });
const f = (key: string, type: Variant["fields"][number]["type"], more: object = {}) => ({ key, label: key, type, ...more }) as Variant["fields"][number];
const meals = () => app("food", "meals", [f("name", "text"), f("day", "date"), f("notes", "longtext")], ["ingredients", "servings", "weekplan", "eaters"]);
const ing = (id: string, name: string, qty = 0, unit = "") => ({ id, name, qty, unit });
const buy = (a: ReturnType<typeof open>) => (a.at("view/tobuy") as { label: string; value: number }[]).map((x) => [x.label, x.value]);
afterEach(() => vi.useRealTimers());

it("one shopping list from the week: the same thing is one line, scaled to who eats, and adding twice changes nothing", async () => {
  const a = open(meals(), { meals: [
    { id: "a", name: "Pancakes", day: day(0), serves: 2, cook: 6, ingredients: [ing("1", "Flour", 100, "g"), ing("2", "Eggs", 1), ing("3", "Salt")] },
    { id: "b", name: "Quiche", day: day(6), ingredients: [ing("1", "Flour", 250, "g"), ing("2", "Eggs", 3), ing("3", "Flour", 2, "cups")] },
    { id: "c", name: "Next week", day: day(7), ingredients: [ing("1", "Rice", 1, "kg")] }, { id: "d", name: "Old row", day: day(1) }] });
  await a.act("week_shop"); await a.act("week_shop");
  const want = [["Eggs", 6], ["Flour (cups)", 2], ["Flour (g)", 550], ["Salt", 0]];
  expect(buy(a)).toEqual(want);
  await a.act("shop_tick", { key: "Eggs", to: true }); await a.act("week_shop");
  expect(buy(a)).toEqual(want.slice(1)); // what is already bought isn't bought again
  await a.act("shop_tick", { key: "Eggs", to: false }); expect(buy(a)).toEqual(want);
  await a.act("shop_send"); expect(a.native.at(-1)).toEqual(["share", "Shopping list\n• Eggs: 6\n• Flour (cups): 2\n• Flour (g): 550\n• Salt"]);
  expect(a.rt.failures).toEqual([]); expect(check(meals(), false, true)).toEqual([]);
});

it("two phones put the week on the list without a connection: it is there once on both", async () => {
  const pkg = meals(), base = { data: { m: { meals: [{ id: "a", name: "Soup", day: day(0), ingredients: [ing("1", "Leek", 2)] }], shopping: [] } } }, stores = [crdt.load(), crdt.load()];
  crdt.edit(stores[0], {}, base); crdt.take(stores[1], crdt.own(stores[0]) as never);
  for (const s of stores) { const a = open(pkg, structuredClone(base.data.m)); await a.act("week_shop"); crdt.edit(s, base, { data: { m: { meals: a.rows("meals"), shopping: a.rows("shopping") } } } as never); }
  const [one, two] = stores.map((s) => crdt.own(s)); crdt.take(stores[0], two as never); crdt.take(stores[1], one as never);
  for (const s of stores) expect(buy(open(pkg, (crdt.snapshot(s) as { data: Record<string, object> }).data.m))).toEqual([["Leek", 2]]);
});

it("ingredients typed in the form are saved with the dish, also with an old one that has none", async () => {
  const a = open(meals(), { meals: [{ id: "old", name: "Stew", day: day(0), notes: "Slow" }] });
  await a.act("edit", { id: "old" }); await a.set("/ui/ing", { name: "beans", qty: 2, unit: "cans" }); await a.act("ing_add"); await a.act("save");
  expect(a.rows("meals")[0]).toMatchObject({ name: "Stew", notes: "Slow", made: "Beans", ingredients: [{ name: "Beans", qty: 2, unit: "cans" }] });
  await a.act("week_add", { n: 3 }); await a.set("/draft/name", "Pasta"); await a.act("save");
  expect(a.rows("meals")[0]).toMatchObject({ name: "Pasta", day: day(3), ingredients: [] });
  expect(a.rt.failures).toEqual([]);
});

it("a date that runs out: past ones first, then the next three days, none without a date, and used ones go", async () => {
  const a = open(app("food", "foods", [f("name", "text"), f("exp", "date", { label: "Expires" })], ["useup"]), { foods: [["a", 9], ["b", 3], ["c", -2], ["d", 4]].map(([id, n]) => ({ id, name: id, exp: day(n as number) })).concat({ id: "e", name: "e", exp: "" }) });
  expect(a.rows("view/useup").map((r) => r.id)).toEqual(["c", "b"]);
  await a.act("used", { id: "c" }); expect(a.rows("view/useup").map((r) => r.id)).toEqual(["b"]);
});

it("staples below their level say how many to buy; buying fills them up", async () => {
  const a = open(app("food", "staples", [f("name", "text"), f("have", "number"), f("min", "number")], ["restock"]), { staples: [{ id: "a", name: "Rice", have: 1, min: 3 }, { id: "b", name: "Oil", have: 2, min: 2 }] });
  await a.act("stock_use", { id: "b", v: 2 });
  expect(a.rows("view/restock").map((r) => [r.name, r.left])).toEqual([["Rice", 2], ["Oil", 1]]);
  await a.act("stock_got", { id: "a", v: 3 }); expect(a.rows("view/restock").map((r) => r.name)).toEqual(["Oil"]);
});

const meds = () => app("health", "doses", [f("med", "text"), f("time", "choice", { options: ["Morning", "Evening"] }), f("taken", "bool")], ["ticklog", "pills", "clock"], "Tick off each dose daily.");
it("a dose ticked is written down with its day, counts down the box, and un-ticking takes both back", async () => {
  vi.useFakeTimers({ now: new Date("2026-05-01T09:00"), toFake: ["Date"] });
  const a = open(meds(), { doses: [{ id: "a", med: "Iron", time: "Morning", taken: false, box: 10, pertime: 2 }] });
  const left = () => (a.rows("view/box")[0] as { left?: number }).left;
  await a.act("toggle", { id: "a", v: false }); expect([left(), a.rows("ticks").length, a.at("view/s/lowbox")]).toEqual([8, 1, 0]);
  await a.act("toggle", { id: "a", v: true }); expect([left(), a.rows("ticks").length]).toEqual([10, 0]);
  await a.act("toggle", { id: "a", v: false });
  vi.setSystemTime(new Date("2026-05-02T09:00"));
  const b = open(meds(), JSON.parse(JSON.stringify(a.rt.data)));
  await b.act("toggle", { id: "a", v: false }); // yesterday's tick does not count today
  expect([b.rows("ticks").map((t) => t.day), b.at("view/s/run"), (b.rows("view/box")[0] as { left?: number }).left, b.at("view/s/lowbox")]).toEqual([["2026-05-01", "2026-05-02"], 2, 6, 1]);
  await b.act("edit", { id: "a" }); await b.set("/ui/pack", 30); await b.act("pack_add"); await b.act("save");
  expect((b.rows("view/box")[0] as { left?: number }).left).toBe(36);
  expect(b.rt.failures).toEqual([]);
});

it("the daily reminder names the medicine only if the person asks for it, moves with its entry and ends with it", async () => {
  const a = open(meds(), { doses: [] });
  await a.act("new"); await a.set("/draft/med", "Sertraline"); await a.set("/draft/clock", "08:00"); await a.act("save");
  const id = a.rows("doses")[0].id, set = a.native.filter(([k]) => k === "notify").at(-1)![1] as { id: string; at: string; repeat: string };
  expect(set).toMatchObject({ id: `test-app-clock-${id}`, repeat: "day", at: `${day(0)}T08:00` });
  expect(JSON.stringify(set)).not.toContain("Sertraline");
  expect(set).toMatchObject({ title: "Time for a reminder", body: "Open the app to see what for." });
  await a.set("/settings/names", true); await a.act("names_done"); expect(a.native.at(-1)![1]).toMatchObject({ id: set.id, at: set.at, title: "Test App: Sertraline" });
  await a.set("/settings/names", false); await a.act("names_done"); expect(a.native.at(-1)![1]).toEqual(set); // a name already on its way to the lock screen is taken back
  await a.act("delete_row", { id }); expect(a.native.filter(([k]) => k === "notify").at(-1)![1]).toEqual({ cancel: set.id });
});

const readings = () => app("health", "readings", [f("note", "text"), f("date", "date"), f("sys", "number", { sum: false }), f("dia", "number", { sum: false }), f("pulse", "number", { sum: false }), f("notes", "longtext")], ["trend", "report"]);
it("the trend compares this week with the one before, and the page for the doctor holds every number of the time asked for", async () => {
  const row = (id: string, n: number, sys: number, dia: number, pulse: number, notes = "") => ({ id, note: id, date: day(n), sys, dia, pulse, notes });
  const a = open(readings(), { readings: [row("now", 0, 120, 80, 61, "calm"), row("six", -6, 130, 90, 62), row("seven", -7, 140, 95, 63), row("thirteen", -13, 150, 97, 64), row("old", -60, 200, 99, 99)] });
  expect([a.rows("view/w7").map((r) => r.id), a.rows("view/w14").map((r) => r.id)]).toEqual([["now", "six"], ["seven", "thirteen"]]);
  await a.act("report_pdf");
  const { text } = a.native.at(-1)![1] as { text: string };
  for (const w of ["now", "120", "80", "61", "calm", "thirteen", "64"]) expect(text).toContain(w);
  expect(text).not.toContain("old"); expect(text).not.toContain("data:");
  await a.set("/ui/span", ["90"]); await a.act("report_csv");
  expect((a.native.at(-1)![1] as { text: string }).text.split(/\r?\n/).filter(Boolean)).toHaveLength(6);
  expect(a.rt.failures).toEqual([]); expect(check(readings(), false, true)).toEqual([]);
});

it("today's total starts at nothing each day", () => {
  const a = open(app("health", "drinks", [f("name", "text"), f("date", "date"), f("ml", "number", { unit: "ml" })], ["daytotal"]), { drinks: [{ id: "a", date: day(0), ml: 200 }, { id: "b", date: day(0), ml: 300 }, { id: "c", date: day(-1), ml: 900 }] });
  expect(a.at("view/s/today")).toBe(500);
});

it("the next period comes from the starts written down, and from the setting until there are two", () => {
  const pkg = app("health", "cycles", [f("name", "text"), f("date", "date")], ["cycle"]), at = (...n: number[]) => open(pkg, { cycles: n.map((d, i) => ({ id: `c${i}`, name: "x", date: day(d) })) });
  expect([at(-4, -34, -64).at("view/nextStart"), at(-4).at("view/nextStart"), at().at("view/nextStart"), at(-4, -4).at("view/nextStart")]).toEqual([day(26), day(24), "", day(24)]);
});

// The journals (their reminder shows the first line written) move to Notes with FAMHOME; Fluid Check is about a car.
const LATER = ["gratitude-notes", "journal-one-line", "journal-reflect-weekly", "journal-travel-diary", "mood-gratitude-three", "mood-night-reflection", "sleep-dream-notes", "fluid-check"];
it("no Health app's reminder shows anything a person wrote, unless they switch it on", () => {
  const bad: string[] = [];
  const walk = (x: unknown, id: string): void => {
    if (Array.isArray(x)) return x.forEach((y) => walk(y, id));
    if (!x || typeof x !== "object") return;
    const o = x as Record<string, unknown>, a = o.op === "native" && o.name === "notify" ? (o.args as Record<string, unknown> | undefined) : undefined;
    if (a && !("cancel" in a)) for (const k of ["title", "body"]) {
      const v = a[k] as { "@call"?: string; args?: { condition?: unknown; else?: unknown } } | undefined, asked = v?.["@call"] === "if" && JSON.stringify(v.args?.condition) === '{"@path":"/settings/names"}';
      if (/\/draft|\/\$event|\/view\/(next|streak)/.test(JSON.stringify(asked ? v!.args!.else : v) ?? "")) bad.push(`${id} ${k}`);
    }
    Object.values(o).forEach((y) => walk(y, id));
  };
  const apps = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => JSON.parse(readFileSync(`apps/${f}`, "utf8"))).filter((p) => p.utopia.category === "Health" && !LATER.includes(p.utopia.id));
  expect(apps.length).toBeGreaterThan(100);
  apps.forEach((p) => walk(p, p.utopia.id));
  expect(bad).toEqual([]);
});
