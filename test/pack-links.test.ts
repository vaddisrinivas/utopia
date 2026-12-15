// The six packs (packs/home, money, health, work, travel, kids): Get each one, allow its apps, and see each link carry the other app's values.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initialData, parsePackage, type UtopiaPackage } from "../packages/runtime/package";
import { parsePack, type Pack } from "../packages/device/pack";
import { AppRuntime } from "../packages/runtime/runtime";

vi.mock("react-native", () => ({ Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
// Discover's module (src/shell/sys/discover.ts) brings the screen's own imports along: they aren't what these tests use
vi.doMock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.doMock("../src/renderer/ui", () => ({ toast: vi.fn() }));
vi.doMock("../src/shell/incoming", () => ({ take: vi.fn() }));
vi.doMock("../src/shell/sys/kit", () => ({ seeded: (a: unknown) => a, apps: () => [], tile: () => ({}) }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("../packages/device/device");
const { linked, widget } = await import("../packages/device/home");
const { getPack } = await import("../src/shell/sys/discover");
const { testFlow } = await import("../packages/runner/flows");

type Row = Record<string, unknown>;
const load = (id: string): UtopiaPackage => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const pack = (id: string): Pack => parsePack(JSON.parse(readFileSync(`packs/${id}.pack.json`, "utf8")), id).pack;
const today = () => new Date().toLocaleDateString("en-CA");
const app = (id: string) => library.get(id)!;
const data = (id: string) => library.data(id) ?? initialData(app(id));
/** A row like the app's first sample row, with these fields. */
const row = (id: string, key: string, over: Row): Row => ({ ...((initialData(app(id))[key] as Row[])[0] ?? {}), ...over });
const put = (id: string, key: string, rows: Row[]) => library.save(id, { ...data(id), [key]: rows } as never);
/** The app as it opens: its saved data, with what it's allowed to read from the others. */
const open = (id: string) => new AppRuntime(app(id), library.data(id), { linked: () => linked(app(id)), toast: () => undefined });
type Deep = { [k: string]: Deep };
const view = (id: string) => open(id).data.view as unknown as Deep;
const tile = (id: string, label: string) => widget(app(id))?.stats.find((s) => s.label === label)?.value;
/** Runs one of the app's buttons' actions and returns the data it ends with. */
const press = async (id: string, action: string) => { const rt = open(id); await rt.run(app(id).utopia.actions![action], {}); return rt.data as Record<string, Row[]>; };
const names = (rows: unknown, f = "name") => (rows as Row[]).map((r) => r[f]);
const own = (id: string, key: string, where: Row) => (initialData(app(id))[key] as Row[]).filter((r) => Object.entries(where).every(([k, v]) => r[k] === v)).length;

/** Gets the pack the way Discover's Get pack does, checks what that did, then allows its apps (the consent each asks for on first open). */
async function got(id: string) {
  const k = pack(id), g = await getPack(k, [...k.apps, "workflows"].map(load));
  expect(g).toMatchObject({ got: [...k.apps, "workflows"], skipped: [], rules: k.rules.length, folder: k.folder });
  const links = k.apps.flatMap((a) => (app(a).utopia.uses ?? []).filter((u) => k.apps.includes(u.split("/")[0]) && app(u.split("/")[0]).utopia.shares?.includes(u.split("/")[1])));
  expect(links.length, `${id}: at least two links inside the pack`).toBeGreaterThanOrEqual(2);
  for (const a of links.map((u) => k.apps.find((x) => (app(x).utopia.uses ?? []).includes(u))!)) expect(linked(app(a)), `${a} reads nothing before you allow it`).toEqual({});
  k.apps.forEach((a) => library.grant(a));
  for (const a of k.apps) expect(widget(app(a))?.stats.length, `${a} has a home widget`).toBeGreaterThan(0);
  return k;
}
/** The pack's rule arrives switched off, and its dry run reads the newest item of the app it watches. */
const rule = (k: Pack, said: string) => {
  const r = ((library.data("workflows")?.flows ?? []) as (Row & { id: string })[]).find((f) => f.id === `pack:${k.id}:${k.rules[0].id}`)!;
  expect(r.enabled).toBe(false);
  expect(testFlow(r).text).toBe(`Would notify: ${said}`);
};

beforeEach(() => store.clear());

describe("the six packs", () => {
  it("Home: Food and Healthy Recipes see what's still to get on Grocery Run, recipes see the pantry, Plant Care copies Plant Watering", async () => {
    const k = await got("home");
    put("grocery-run", "items", [row("grocery-run", "items", { id: "g1", name: "Saffron", got: false, at: "9999" }), row("grocery-run", "items", { id: "g2", name: "Milk", got: true })]);
    expect(view("food").grNames).toEqual(["Saffron"]);
    expect(tile("food", "To buy")).toBe(String(own("food", "shopping", { done: false }) + 1));
    expect(view("healthy-recipes").grNames).toEqual(["Saffron"]);
    expect(tile("healthy-recipes", "To buy")).toBe(String(own("healthy-recipes", "shopping", { done: false }) + 1));
    put("food", "pantry", [row("food", "pantry", { id: "p1", name: "Quinoa" })]);
    expect(view("healthy-recipes").pantry).toEqual(["Quinoa"]);
    put("plant-watering", "plants", [row("plant-watering", "plants", { id: "w1", name: "Maidenhair fern" })]);
    expect(names((await press("plant-care", "import")).plants)).toContain("Maidenhair fern");
    rule(k, "Added to the grocery list: Saffron");
  });

  it("Money: the budget counts debts from Split Bills and balances from Group Expenses; invoices see unbilled hours", async () => {
    const k = await got("money");
    put("split-bills", "debts", [row("split-bills", "debts", { id: "d1", what: "Concert", debtor: "Me", creditor: "Sam", amount: 12, settled: false, at: "9999" }), row("split-bills", "debts", { id: "d2", debtor: "Kai", creditor: "Me", amount: 7, settled: false })]);
    put("group-expenses", "splits", [row("group-expenses", "splits", { id: "s1", person: "Me", net: 30 })]);
    expect(view("money").s).toMatchObject({ owe: 12, owed: 7, group: 30 });
    put("billable-hours", "entries", [row("billable-hours", "entries", { id: "e1", task: "Logo concepts", invoiced: false })]);
    expect(names(view("invoice-simple-bills").bh, "task")).toEqual(["Logo concepts"]);
    rule(k, "Me owes Sam 12 for Concert");
  });

  it("Health: plan and log share meals, targets and calories; sleep and wind-down read each other; the pill box copies doses", async () => {
    const k = await got("health");
    put("nutri-meal-plan-week", "meals", [row("nutri-meal-plan-week", "meals", { id: "m1", name: "Lentil soup", date: today() })]);
    expect(names(view("calorie-log").plan)).toEqual(["Lentil soup"]);
    put("calorie-log", "foods", [row("calorie-log", "foods", { id: "f1", food: "Apple", date: today(), kcal: 95 })]);
    library.save("calorie-log", { ...data("calorie-log"), goals: { ...(data("calorie-log").goals as Row), kcal: 1750 } } as never);
    expect(view("nutri-meal-plan-week").cl.eaten).toBe(95);
    expect(view("nutri-meal-plan-week").tg.kcal).toBe(1750);
    put("sleep-wind-down", "evenings", [row("sleep-wind-down", "evenings", { id: "v1", hours: 7.5 }), row("sleep-wind-down", "evenings", { id: "v2", hours: 0 })]);
    expect(names(view("sleep-log").ev.rated, "id")).toEqual(["v1"]);
    put("sleep-log", "nights", [row("sleep-log", "nights", { id: "n1", nap: false }), row("sleep-log", "nights", { id: "n2", nap: true })]);
    expect(names(view("sleep-wind-down").sl.main, "id")).toEqual(["n1"]);
    put("med-daily-doses", "doses", [row("med-daily-doses", "doses", { id: "x1", name: "Vitamin D" })]);
    expect(names((await press("pill-organizer", "import_doses")).meds)).toContain("Vitamin D");
    put("med-daily-doses", "log", [row("med-daily-doses", "log", { id: "l1", name: "Vitamin D", status: "Taken", person: "Me", at: "9999" })]);
    rule(k, "Vitamin D Taken for Me");
  });

  it("Work: Day Blocks shows the day's events and the tasks due that day; the two timers add up each other's minutes", async () => {
    const k = await got("work");
    put("project-task-board", "tasks", [row("project-task-board", "tasks", { id: "t1", title: "Ship the report", stage: "Todo", due: today(), at: "9999" }), row("project-task-board", "tasks", { id: "t2", title: "Later", due: "2099-01-01" })]);
    expect(names(view("planner-day-blocks").pt, "title")).toEqual(["Ship the report"]);
    put("planner-event-calendar", "events", [row("planner-event-calendar", "events", { id: "c1", title: "Stand-up", date: today(), repeat: "", rule: "" })]);
    expect(names(view("planner-day-blocks").ext, "title")).toEqual(["Stand-up"]);
    const mine = view("focus-pomo-rounds").today;
    put("deep-focus", "sessions", [row("deep-focus", "sessions", { id: "f1", date: today(), mins: 25 })]);
    expect(view("focus-pomo-rounds").otherToday).toBe(25);
    expect(tile("focus-pomo-rounds", "Focused min (all apps)")).toBe(String(Number(mine) + 25));
    put("focus-pomo-rounds", "sessions", [row("focus-pomo-rounds", "sessions", { id: "p1", date: today(), mins: 50 })]);
    expect(view("deep-focus").otherToday).toBe(50);
    rule(k, `New task: Ship the report, due ${today()}`);
  });

  it("Travel: the itinerary counts what's packed, the packing list knows the trip, and fuel and services copy across", async () => {
    const k = await got("travel");
    put("carry-on-check", "items", [row("carry-on-check", "items", { id: "i1", name: "Passport", ok: true }), row("carry-on-check", "items", { id: "i2", name: "Charger", ok: false })]);
    expect(view("planner-trip-itinerary").s).toMatchObject({ toPack: 2, packed: 1 });
    expect(names(view("planner-trip-itinerary").unpacked)).toEqual(["Charger"]);
    library.save("planner-trip-itinerary", { ...data("planner-trip-itinerary"), trip: { ...(data("planner-trip-itinerary").trip as Row), place: "Kyoto" } } as never);
    put("planner-trip-itinerary", "stops", [row("planner-trip-itinerary", "stops", { id: "s1", title: "Train to Kyoto", date: today(), at: "9999" })]);
    expect(view("carry-on-check").place).toBe("Kyoto");
    expect(names(view("carry-on-check").trip, "title")).toEqual(["Train to Kyoto"]);
    put("fuel-log", "fillups", [row("fuel-log", "fillups", { id: "u1", station: "Harbour Fuel" })]);
    expect(names((await press("car-care", "import_fuel")).fillups, "station")).toContain("Harbour Fuel");
    put("car-care", "services", [row("car-care", "services", { id: "v1", name: "Brake check" })]);
    expect(names((await press("fuel-log", "import_services")).services)).toContain("Brake check");
    rule(k, `Added to the trip: Train to Kyoto on ${today()}`);
  });

  it("Kids: chore points reach each kid's bank; the family board shows the day's homework and the chores left", async () => {
    const k = await got("kids");
    put("family-chores", "log", [row("family-chores", "log", { id: "l1", who: "Mia", title: "Feed the cat", pts: 5, date: today(), at: "9999" }), row("family-chores", "log", { id: "l2", who: "Leo", pts: 10, date: today() })]);
    expect(view("kid-bank").pts).toBe(5); // Mia's bank is the one open
    expect(tile("kid-bank", "Chore points this week")).toBe("5");
    put("homestretch-tasks", "assignments", [row("homestretch-tasks", "assignments", { id: "a1", task: "Fractions sheet", due: today(), done: false }), row("homestretch-tasks", "assignments", { id: "a2", due: today(), done: true })]);
    expect(names(view("family-board").hw, "task")).toEqual(["Fractions sheet"]);
    expect(tile("family-board", "Homework due")).toBe("1");
    put("family-chores", "chores", [row("family-chores", "chores", { id: "c1", done: false }), row("family-chores", "chores", { id: "c2", done: true })]);
    expect(tile("family-board", "Chores left")).toBe("1");
    rule(k, "Mia finished Feed the cat: +5 points");
  });
});
