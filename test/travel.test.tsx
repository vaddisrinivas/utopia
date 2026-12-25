// @vitest-environment jsdom
// Travel: the flows that matter (plan, pack, budget, balances), data carried over from the ten apps it absorbs, and every button on every screen.
import { readFileSync } from "node:fs";
import { act, fireEvent, render } from "@testing-library/react";
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { lint, surfaces, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";
import { fakeDevice } from "./fakeDevice";

const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const travel = load("travel");
type Data = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const seedOf = (pkg: UtopiaPackage): Data => { const m = pkg.messages.find((x) => "createSurface" in x && x.createSurface.dataModel) as { createSurface: { dataModel: Data } }; return structuredClone(m.createSurface.dataModel); };
const open = (saved?: Data, web: Record<string, unknown> = {}) => {
  const device = fakeDevice(travel.utopia.permissions, travel.utopia.hosts, web);
  const toasts: string[] = [];
  const rt = new AppRuntime(travel, saved, { toast: (m) => toasts.push(m), ask: async () => '["Pasteis de nata","Time Out Market"]', native: device.native });
  return Object.assign(rt, { toasts, calls: device.calls });
};
const run = async (rt: AppRuntime, name: string, event: Record<string, unknown> = {}) => void (await rt.onAction({ version: "1.0", action: { name, surfaceId: rt.current, sourceComponentId: "t", timestamp: "", context: event } }));
const at = (rt: AppRuntime, path: string) => path.split("/").filter(Boolean).reduce((v: any, k) => v?.[k], rt.data); // eslint-disable-line @typescript-eslint/no-explicit-any

beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-12T10:00:00Z") }));
afterAll(() => void vi.useRealTimers());

describe("the file", () => {
  it("passes the format check and lint with nothing to say", () => {
    expect(check(travel)).toEqual([]);
    expect(lint(travel, () => undefined)).toEqual([]);
    expect(travel.utopia.category).toBe("Travel");
  });
});

describe("first open", () => {
  it("has real sample trips, a plan, bookings, packing and a budget", () => {
    const rt = open();
    expect(rt.failures).toEqual([]);
    expect(at(rt, "/trips")).toHaveLength(3);
    expect(at(rt, "/view/s/up")).toBe(2);
    expect(at(rt, "/view/s/past")).toBe(1);
    expect(at(rt, "/view/next/name")).toBe("Lisbon long weekend");
    expect(at(rt, "/view/s/days")).toBe(5);
    expect(at(rt, "/view/flights")).toHaveLength(2);
    expect(at(rt, "/view/stays")).toHaveLength(1);
    expect(at(rt, "/view/rsv")).toHaveLength(2);
    expect(at(rt, "/view/day")).toHaveLength(4); // 14 Jan, in order
    expect(at(rt, "/view/day").map((r: Data) => r.time)).toEqual(["08:30", "12:15", "14:00", "20:00"]);
    expect(at(rt, "/view/depart")).toBe("2027-01-14T08:30");
    expect(at(rt, "/view/s/toGo")).toBe(33);
    expect(at(rt, "/view/s/docWarn")).toBe(1); // Ben's passport runs out within six months of the return
  });
  it("is deterministic and offline: no network call opens it", () => expect(open().calls.filter(([k]) => k === "fetch")).toEqual([]));
});

describe("plan", () => {
  it("adds a stop on the picked day, sorted by time, and the day chips follow the trip length", async () => {
    const rt = open();
    expect(at(rt, "/view/dayChips")).toHaveLength(5);
    await run(rt, "pick_day", { d: "2027-01-15" });
    expect(at(rt, "/view/day")).toHaveLength(4);
    await run(rt, "new_item", { kind: "Food" });
    expect(rt.current).toBe("item_edit");
    expect(at(rt, "/draft/item/date")).toBe("2027-01-15");
    await run(rt, "save_item"); // no title: refused
    expect(rt.toasts.at(-1)).toBe("Give it a title");
    rt.write("/draft/item/title", "Breakfast pastries");
    rt.write("/draft/item/time", "08:00");
    await run(rt, "save_item");
    expect(rt.failures).toEqual([]);
    expect(at(rt, "/view/day")[0]).toMatchObject({ title: "Breakfast pastries", kind: "Food", at: "2027-01-15T08:00" });
    expect(at(rt, "/view/day")).toHaveLength(5);
  });
  it("edits and removes a booking with its confirmation number", async () => {
    const rt = open();
    await run(rt, "edit_item", { id: "i1" });
    expect(at(rt, "/draft/item/kind")).toEqual(["Flight"]);
    rt.write("/draft/item/ref", "NEW123");
    await run(rt, "save_item");
    expect(at(rt, "/view/flights")[0].ref).toBe("NEW123");
    await run(rt, "edit_item", { id: "i1" });
    await run(rt, "del_item");
    expect(at(rt, "/view/flights")).toHaveLength(1);
  });
  it("a saved place goes into the plan on the picked day", async () => {
    const rt = open();
    await run(rt, "pick_day", { d: "2027-01-17" });
    await run(rt, "to_day", { name: "Belém Tower", kind: "Sight", lat: 38.69, lng: -9.21 });
    expect(at(rt, "/view/day").some((r: Data) => r.title === "Belém Tower" && r.lat === 38.69)).toBe(true);
  });
  it("deleting a trip takes its plan, places, packing, spending, people and notes with it", async () => {
    const rt = open();
    await run(rt, "edit_trip", { id: "t3" });
    await run(rt, "del_trip");
    expect(at(rt, "/trips").map((t: Data) => t.id)).toEqual(["t1", "t2"]);
    for (const l of ["plan", "places", "pack", "spend", "people", "notes"]) expect(at(rt, `/${l}`).some((r: Data) => r.trip === "t3"), l).toBe(false);
    expect(at(rt, "/plan").filter((r: Data) => r.trip === "t1")).toHaveLength(14);
  });
});

describe("packing", () => {
  const packed = (rt: AppRuntime) => Object.fromEntries(at(rt, "/pack").filter((r: Data) => r.trip === at(rt, "/ui/trip")).map((r: Data) => [r.name, r.qty]));
  it("builds from templates by trip length, laundry and the weather", async () => {
    const rt = open();
    await run(rt, "pack_uncheck");
    await run(rt, "pack_clear");
    expect(at(rt, "/view/s/packN")).toBe(0);
    rt.write("/ui/tpls", ["Beach"]);
    await run(rt, "pack_build");
    const p = packed(rt);
    expect(p["Underwear"]).toBe(3); // five days, laundry on the way: no more than three
    expect(p["Swimsuit"]).toBe(2); // one every three days
    expect(p["Passport or ID"]).toBe(1);
    expect(p["Rain jacket"]).toBe(1); // 22 mm of rain is expected
    expect(p).not.toHaveProperty("Sunscreen"); // 15 degrees at most: no heat gear
    expect(p).not.toHaveProperty("Warm jacket"); // not cold enough either
    expect(p["Check in online"]).toBe(1); // the to-dos come along
    const before = Object.keys(p).length;
    await run(rt, "pack_build"); // building again adds nothing twice
    expect(Object.keys(packed(rt))).toHaveLength(before);
  });
  it("packs more clothes without laundry and adds cold gear when it is cold", async () => {
    const rt = open();
    await run(rt, "pack_clear");
    rt.write("/trips/0/laundry", false);
    rt.write("/trips/0/whi", 6);
    rt.write("/trips/0/wlo", -2);
    rt.write("/ui/tpls", []);
    await run(rt, "pack_build");
    const p = packed(rt);
    expect(p["Underwear"]).toBe(5);
    expect(p["Warm jacket"]).toBe(1);
    expect(p).not.toHaveProperty("Swimsuit");
  });
  it("without weather it keeps rain and sun gear but not winter gear", async () => {
    const rt = open();
    await run(rt, "open_trip", { id: "t2", start: "2027-04-02" });
    rt.write("/ui/tpls", []);
    await run(rt, "pack_build");
    const p = packed(rt);
    expect(p).toHaveProperty("Rain jacket");
    expect(p).toHaveProperty("Sunscreen");
    expect(p).not.toHaveProperty("Warm jacket");
    expect(p["Underwear"]).toBe(3); // ten days, laundry on
  });
  it("ticks, counts and removes items", async () => {
    const rt = open();
    const left = at(rt, "/view/s/packLeft");
    await run(rt, "pack_add"); // empty: asks for a name
    expect(rt.toasts.at(-1)).toBe("Type what to pack");
    rt.write("/ui/qp", "Travel pillow");
    await run(rt, "pack_add");
    expect(at(rt, "/view/s/packLeft")).toBe(left + 1);
    const item = at(rt, "/pack").find((r: Data) => r.name === "Travel pillow");
    const shown = () => at(rt, "/view/moved_pack").find((r: Data) => r.id === item.id).qty; // a tap is an entry of its own (/moves); the row on the screen adds them up
    await run(rt, "pack_more", { id: item.id, qty: shown() });
    expect(shown()).toBe(2);
    for (let i = 0; i < 2; i++) await run(rt, "pack_less", { id: item.id, qty: shown() });
    expect(shown()).toBe(1); // never below one
    await run(rt, "pack_del", { id: item.id });
    expect(at(rt, "/view/s/packLeft")).toBe(left);
  });
  it("asks the weather service for the right dates and keeps the numbers", async () => {
    const url = "https://archive-api.open-meteo.com/v1/archive?latitude=38.7223&longitude=-9.1393&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto&start_date=2026-01-14&end_date=2026-01-18"; // the same days last year: it is a month away
    const rt = open(undefined, { [url]: { daily: { temperature_2m_max: [14, 17, 12], temperature_2m_min: [7, 9, 5], precipitation_sum: [0, 10, 4.5] } } });
    await run(rt, "weather");
    expect(rt.failures).toEqual([]);
    expect(at(rt, "/trips/0")).toMatchObject({ whi: 17, wlo: 5, wrain: 14.5, wsrc: "typical" });
    expect(at(rt, "/view/wxText")).toContain("typical for these dates");
  });
});

describe("budget and shared costs", () => {
  it("totals bookings and spending against the budget", () => {
    const rt = open();
    expect(at(rt, "/view/s/commit")).toBe(1105); // the costs of the 14 items
    expect(at(rt, "/view/s/spent")).toBe(59.1);
    expect(at(rt, "/view/s/budgetLeft")).toBeCloseTo(1400 - 1105 - 59.1, 2);
    expect(at(rt, "/view/bycat").find((c: Data) => c.label === "Food").value).toBeCloseTo(37.9, 2);
  });
  it("logs an expense quickly and splits shared costs between the people on the trip", async () => {
    const rt = open();
    await run(rt, "quick_spend");
    expect(rt.toasts.at(-1)).toBe("Add what it was and the amount");
    rt.write("/ui/qs", "Taxi");
    rt.write("/ui/qa", 30);
    await run(rt, "quick_spend");
    expect(at(rt, "/spend")[0]).toMatchObject({ title: "Taxi", amt: 30, who: "Ana", shared: true }); // newest first
    expect(at(rt, "/view/s/shared")).toBe(12 + 31.4 + 30);
    expect(at(rt, "/view/s/n")).toBe(3);
    expect(at(rt, "/view/s/share")).toBeCloseTo((12 + 31.4 + 30) / 3, 2);
  });
  it("validates an expense", async () => {
    const rt = open();
    await run(rt, "new_spend");
    await run(rt, "save_spend");
    expect(rt.toasts.at(-1)).toBe("What was it for?");
    rt.write("/draft/spend/title", "Museum");
    await run(rt, "save_spend");
    expect(rt.toasts.at(-1)).toBe("Enter an amount");
    rt.write("/draft/spend/amt", 15);
    await run(rt, "save_spend");
    expect(at(rt, "/spend")[0]).toMatchObject({ title: "Museum", amt: 15, trip: "t1", who: "Ana" });
  });
});

describe("trips", () => {
  it("refuses a trip that ends before it starts, then saves and opens a good one", async () => {
    const rt = open();
    await run(rt, "new_trip");
    rt.write("/draft/trip/name", "Test trip");
    rt.write("/draft/trip/start", "2027-06-10");
    rt.write("/draft/trip/end", "2027-06-08");
    await run(rt, "save_trip");
    expect(rt.toasts.at(-1)).toBe("The end is before the start");
    rt.write("/draft/trip/end", "2027-06-12");
    await run(rt, "save_trip");
    expect(at(rt, "/trips/0")).toMatchObject({ name: "Test trip", emoji: "✈️", cur: "USD" });
    expect(rt.current).toBe("trip");
    expect(at(rt, "/view/s/days")).toBe(3);
    expect(rt.calls.some(([k]) => k === "notify")).toBe(true); // a reminder the day before
  });
  it("finds a destination on the map", async () => {
    const q = "https://nominatim.openstreetmap.org/search?format=json&limit=1&q=Porto";
    const rt = open(undefined, { [q]: [{ lat: "41.1496", lon: "-8.6109" }] });
    await run(rt, "new_trip");
    rt.write("/draft/trip/dest", "Porto");
    await run(rt, "geo_trip");
    expect(at(rt, "/draft/trip")).toMatchObject({ lat: 41.1496, lng: -8.6109 });
  });
  it("the daily nudge only speaks when there is something left to pack", async () => {
    const rt = open();
    await run(rt, "nudge");
    expect(rt.calls.filter(([k]) => k === "notify")).toHaveLength(0); // the trip is a month away
  });
});

/** Data carried across from the apps this one absorbs (ADR 0027, "Nothing is lost"): the saved data of each opens in Travel as one trip. */
describe("data from the absorbed apps still opens", () => {
  const imported = (id: string) => open(seedOf(load(id)));
  const mine = (rt: AppRuntime, l: string) => at(rt, `/${l}`).filter((r: Data) => r.trip === "t_import");
  it.each([
    ["trip-itinerary", { plan: 3 }], ["itinerary-day", { plan: 3 }], ["planner-trip-itinerary", { plan: 7 }], ["stay-book", { plan: 3 }],
    ["trip-packing", { pack: 4 }], ["trip-budget", { spend: 3 }], ["trip-share", { spend: 3 }], ["trip-split", { spend: 3 }], ["group-trip", { pack: 3 }],
    ["trip-pot", { pack: 7, spend: 6, people: 4 }],
  ])("%s", (id, want) => {
    const rt = imported(id);
    expect(rt.failures).toEqual([]);
    expect(at(rt, "/trips").map((t: Data) => t.id)).toEqual(["t_import"]); // their data, not the sample
    expect(at(rt, "/ui/trip")).toBe("t_import");
    for (const [l, n] of Object.entries(want)) expect(mine(rt, l), `${id} → ${l}`).toHaveLength(n);
    for (const l of ["stops", "stays", "things", "packing", "tasks", "expenses", "costs"]) expect(at(rt, `/${l}`), `${l} is filed`).toEqual([]);
    expect(at(rt, "/plan").every((r: Data) => r.trip === "t_import")).toBe(true);
    expect(rt.failures).toEqual([]);
  });
  it("keeps what mattered: names, dates, confirmation numbers, money and who paid", () => {
    const a = imported("planner-trip-itinerary");
    expect(at(a, "/trips/0")).toMatchObject({ name: "Lisbon long weekend", dest: "Lisbon", start: "2026-12-20", end: "2026-12-23", budget: 1400 });
    expect(mine(a, "plan")[0]).toMatchObject({ title: "Flight to Lisbon", kind: "Flight", date: "2026-12-20", time: "08:30", at: "2026-12-20T08:30", ref: "AB123 · seat 14C", cost: 320, booked: true });
    const s = imported("stay-book");
    expect(mine(s, "plan")[0]).toMatchObject({ title: "Harbor Inn", kind: "Stay", date: "2026-12-14", until: "2026-12-18", ref: "HB8842", booked: true });
    const sp = imported("trip-split");
    expect(mine(sp, "spend")[1]).toMatchObject({ title: "Dinner at Ramiro", amt: 96.5, who: "Ben", shared: true });
    const pot = imported("trip-pot");
    expect(at(pot, "/trips/0")).toMatchObject({ name: "Lisbon long weekend", start: "2027-03-12" });
    expect(mine(pot, "people").map((p: Data) => p.name)).toEqual(["Ana", "Ben", "Cy", "Dee"]);
    const pk = imported("trip-packing");
    expect(mine(pk, "pack")[0]).toMatchObject({ name: "Passports", cat: "Docs", qty: 4, done: false });
    const tasks = imported("group-trip");
    expect(mine(tasks, "pack")[2]).toMatchObject({ name: "Buy snacks", cat: "To-do", done: true, who: "Cy" });
  });
  it("a second open is the same (the migration runs once)", () => {
    const first = imported("trip-budget");
    const again = open(structuredClone(first.data) as Data);
    expect(at(again, "/spend")).toHaveLength(3);
    expect(at(again, "/trips")).toHaveLength(1);
  });
});

/** Every screen renders and every button on it can be pressed. */
describe("every screen and every button", () => {
  it.each(surfaces(travel))("%s", async (id) => {
    const rt = open();
    const view = render(<AppView runtime={rt} />);
    await act(async () => void (rt.stack = [id], rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: id, path: "/", value: rt.data } })));
    expect(view.container.innerHTML).not.toContain("[unsupported");
    expect(view.container.textContent?.length).toBeGreaterThan(20);
    let pressed = 0;
    for (const b of [...view.container.querySelectorAll('[role="button"]')]) {
      if (!b.isConnected) continue;
      await act(async () => void fireEvent.click(b));
      await act(() => new Promise((r) => setTimeout(r, 0)));
      pressed++;
      if (rt.current !== id) { rt.stack = [id]; await act(async () => void rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: id, path: "/", value: rt.data } })); }
    }
    expect(pressed).toBeGreaterThan(0);
    expect(rt.toasts.filter((t) => /Unknown|Bad path|is not available|needs a|No handler|couldn't/.test(t))).toEqual([]);
    expect(rt.errors).toEqual([]);
    expect(rt.failures).toEqual([]);
  }, 60000);
});
