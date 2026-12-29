// The apps in front, used the way a person does in the first week: what they must not get wrong.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evaluate, ROOT_SCOPE } from "@utopia/a2ui";
import { DATA_VERSION, dataVersionOf } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
// @ts-expect-error tsx-only script path
import { reachable } from "../scripts/visuals.mts";
import { open, shipped } from "./support/families";
import "./sandbox";

const day = (d: string, time = "10:00:00") => vi.setSystemTime(new Date(`${d}T${time}`));
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); day("2026-12-07"); }); // a Monday
afterEach(() => { vi.useRealTimers(); });
const start = (id: string, saved: object) => open(shipped(id), saved);

describe("daily-journal", () => {
  const entry = (id: string, date: string, more: object = {}) => ({ id, headline: id, body: "", mood: 6, tags: [], photo: "", place: "", weather: "", date, locked: false, ...more });
  it("a few words are enough: without a headline the entry is named by its first words", async () => {
    const a = start("daily-journal", { entries: [] });
    await a.act("new"); await a.act("save");
    expect([a.rows("entries").length, a.said.at(-1)]).toEqual([0, "Write a few words first"]);
    await a.set("/draft/body", "Long walk by the river"); await a.act("save");
    expect(a.rows("entries")).toMatchObject([{ headline: "Long walk by the river", body: "Long walk by the river", date: "2026-12-07" }]);
  });
  it("words left behind are there again under New, and an edit left behind is not", async () => {
    const a = start("daily-journal", { entries: [entry("a", "2026-12-06")] });
    await a.act("new"); await a.set("/draft/body", "half a thought"); await a.act("back"); await a.act("new");
    expect(a.at("/draft/body")).toBe("half a thought");
    await a.act("cancel"); await a.act("open", { id: "a" }); await a.act("edit"); await a.act("back"); await a.act("new");
    expect(a.at("/draft/headline")).toBe("");
  });
  it("the streak comes from the entries: one written for yesterday counts, one removed doesn't", async () => {
    const a = start("daily-journal", { entries: [entry("a", "2026-12-05"), entry("b", "2026-12-07")], streak: { n: 9, last: "2026-12-07" } });
    expect(a.at("/view/s/streak")).toBe(1);
    await a.act("new"); await a.set("/draft/headline", "late"); await a.set("/draft/date", "2026-12-06"); await a.act("save");
    expect(a.at("/view/s/streak")).toBe(3);
  });
  it("this day in every earlier year, also over a leap day; a tag finds only its own entries; two entries a day don't add up to a mood of 14", async () => {
    const a = start("daily-journal", { entries: [entry("y1", "2025-12-07"), entry("y3", "2023-12-07"), entry("off", "2025-12-08"), entry("now", "2026-12-07", { mood: 7, body: "homework done" }), entry("two", "2026-12-07", { mood: 7, tags: ["Work"] })] });
    expect(a.rows("view/yearAgo").map((r) => r.id)).toEqual(["y1", "y3"]);
    await a.set("/ui/tag", ["Work"]);
    expect(a.rows("view/list").map((r) => r.id)).toEqual(["two"]);
    expect(Math.max(...a.rows("view/trend").map((r) => r.mood as number))).toBe(7);
  });
  it("Home draws a chart of the mood by date", () => {
    const home = shipped("daily-journal").messages!.map((m) => (m as { createSurface?: { surfaceId: string; components?: Parameters<typeof reachable>[0] } }).createSurface).find((x) => x?.surfaceId === "home");
    expect(reachable(home!.components!)).toContainEqual(expect.objectContaining({ component: "Chart", data: { "@path": "/view/trend" }, labelKey: "date", valueKey: "mood" }));
  });
  it("a locked entry's headline doesn't go to the AI, and the reminder comes every day until it is turned off", async () => {
    const a = start("daily-journal", { entries: [entry("open one", "2026-12-06"), entry("secret", "2026-12-07", { locked: true })] });
    expect(a.rows("view/open").map((r) => r.id)).toEqual(["open one"]);
    await a.act("remind"); await a.act("unremind");
    expect(a.native.filter(([k]) => k === "notify").map(([, x]) => x)).toMatchObject([{ id: "write", at: "2026-12-07T21:00", repeat: "day" }, { cancel: "write" }]);
    expect(a.at("/write/on")).toBe(false);
  });
  it("words not yet saved are still there after Write from the prompt", async () => {
    const a = start("daily-journal", { entries: [] });
    await a.act("new"); await a.set("/draft/body", "half a thought"); await a.act("back"); await a.set("/ui/prompt", "What went well?"); await a.act("from_prompt");
    expect([a.at("/draft/body"), a.said.at(-1)]).toEqual(["half a thought", "Here's what you hadn't saved yet"]);
    await a.act("cancel"); await a.act("from_prompt"); expect([a.at("/draft/headline"), a.at("/draft/body")]).toEqual(["What went well?", ""]);
  });
  it("a prompt opened and left without a word is not something unsaved", async () => {
    const a = start("daily-journal", { entries: [] }), draft = () => [a.at("/draft/headline"), a.at("/draft/body")];
    await a.set("/ui/prompt", "What went well?"); await a.act("from_prompt"); await a.act("back"); await a.act("new"); expect([draft(), a.said]).toEqual([["", ""], []]);
    await a.act("from_prompt"); await a.act("back"); await a.set("/ui/prompt", "Who helped you?"); await a.act("from_prompt"); expect(draft()).toEqual(["Who helped you?", ""]);
    await a.set("/draft/body", "Ana"); await a.act("back"); await a.act("new"); expect(draft()).toEqual(["Who helped you?", "Ana"]);
  });
});

describe("quiz-streak", () => {
  it("each answer button says its own answer to a screen reader", async () => {
    const a = start("quiz-streak", { qs: [] }), parts = shipped("quiz-streak").messages.flatMap((m) => ("createSurface" in m ? m.createSurface!.components! : [])) as unknown as { id: string; "@accessibility"?: { label?: unknown } }[];
    const answers = (a.rt.data.view as { q: { a: string[] } }).q.a;
    expect(new Set(answers).size).toBe(4);
    expect(["o0", "o1", "o2", "o3"].map((id) => evaluate(parts.find((c) => c.id === id)!["@accessibility"]!.label as never, { data: a.rt.data, scope: ROOT_SCOPE } as never))).toEqual(answers);
  });
});

describe("reading-log", () => {
  const book = (id: string, more: object = {}) => ({ id, title: id, author: "A", shelf: "Reading", pages: 100, page: 10, rating: 0, tags: [], cover: "", review: "", finished: "", ...more });
  it("a new page number is reading done: it counts for the streak, the last page finishes the book", async () => {
    const a = start("reading-log", { books: [book("a")], sessions: [{ id: "s", book: "a", bookId: "a", minutes: 20, pages: 5, date: "2026-12-06" }] });
    await a.act("book_open", { id: "a" }); await a.set("/ui/page", 40); await a.act("set_page");
    expect([a.rows("sessions")[0], a.at("/view/s/streak")]).toMatchObject([{ bookId: "a", minutes: 0, pages: 30, date: "2026-12-07" }, 2]);
    await a.set("/ui/page", 100); await a.act("set_page");
    expect(a.rows("books")).toMatchObject([{ shelf: "Read", page: 100, finished: "2026-12-07" }]);
  });
  it("logging moves a wanted book to Reading, never past its last page, and taking the session back gives the pages back", async () => {
    const a = start("reading-log", { books: [book("a", { shelf: "Want to read", page: 0 })], sessions: [] });
    const log = async (pages: number) => { await a.act("log_row", { id: "a", title: "a" }); await a.set("/draft/pages", pages); await a.act("log_save"); };
    await log(30); expect(a.rows("books")).toMatchObject([{ shelf: "Reading", page: 30 }]);
    await a.act("log_del", { id: a.rows("sessions")[0].id }); expect([a.rows("books")[0].page, a.at("/view/s/streak")]).toEqual([0, 0]);
    await log(130); expect([a.rows("books")[0], a.said.at(-1)]).toMatchObject([{ shelf: "Read", page: 100, finished: "2026-12-07" }, "Finished! 🎉"]);
  });
  it("Fiction does not show Nonfiction, a book found twice is added once, and the year is this one", async () => {
    const a = start("reading-log", { books: [book("a", { tags: ["Nonfiction"] }), book("b", { tags: ["Fiction"] })], sessions: [] });
    await a.set("/ui/btag", ["Fiction"]); expect(a.rows("view/shelf").map((r) => r.id)).toEqual(["b"]);
    for (let i = 0; i < 2; i++) await a.act("add_found", { title: "Dune", author: "Frank Herbert", pages: 612, cover: "" });
    expect([a.rows("books").length, a.said.at(-1)]).toEqual([3, "Dune is already on your shelves"]);
    expect(JSON.stringify(shipped("reading-log"))).toContain("format: 'yyyy')} so far");
  });
  it("a scan that is closed or finds nothing keeps the title already typed", async () => {
    const a = start("reading-log", { books: [], sessions: [] });
    await a.act("book_new"); await a.set("/bd/title", "Mine"); await a.act("scan_isbn");
    expect([a.at("/bd/title"), a.said.at(-1), a.native.some(([k]) => k === "fetch")]).toEqual(["Mine", "No code scanned", false]);
  });
  it("a book already read keeps the day it was finished", async () => {
    const a = start("reading-log", { books: [book("a", { shelf: "Read", page: 100, finished: "2026-03-01" })], sessions: [] });
    await a.act("book_open", { id: "a" }); await a.act("set_page"); await a.act("shelf", { s: "Read" });
    expect(a.rows("books")).toMatchObject([{ shelf: "Read", page: 100, finished: "2026-03-01" }]);
  });
});

describe("plant-watering", () => {
  const plant = (more: object = {}) => ({ id: "f", name: "Fern", room: "Hallway", intervalDays: 3, lastWatered: "2026-12-01", nextWatered: "2026-12-04", feedEvery: 30, lastFed: "2026-11-10", nextFed: "2026-12-10", remind: true, photo: "", notes: "", ...more });
  const row = { id: "f", name: "Fern", room: "Hallway", every: 3, feedEvery: 30, remind: true };
  const asked = (a: ReturnType<typeof start>) => a.native.filter(([k]) => k === "notify").map(([, x]) => x as { id: string; at: string }).map((x) => [x.id, x.at]);
  it("a slip is taken back by a second tap: the date, the timeline and the reminder", async () => {
    const a = start("plant-watering", { plants: [plant()], log: [{ id: "old", plant: "f", name: "Fern", kind: "Water", date: "2026-12-01", note: "", photo: "" }] });
    await a.act("water", row);
    expect([a.rows("plants")[0], a.rows("log").length]).toMatchObject([{ lastWatered: "2026-12-07", nextWatered: "2026-12-10" }, 2]);
    await a.act("water", row);
    expect([a.rows("plants")[0], a.rows("log").map((r) => r.id)]).toMatchObject([{ lastWatered: "2026-12-01", nextWatered: "2026-12-04" }, ["old"]]);
    await a.act("water", row);
    expect(a.rows("plants")).toMatchObject([{ lastWatered: "2026-12-07", nextWatered: "2026-12-10" }]);
    expect(asked(a)).toEqual([["water-f", "2026-12-10"], ["water-f", "2026-12-04"], ["water-f", "2026-12-10"]]);
  });
  it("still moist: again in two days, with its last watering as it was", async () => {
    const a = start("plant-watering", { plants: [plant()], log: [] });
    await a.act("later", row);
    expect([a.rows("plants")[0], a.rows("log"), a.rows("view/overdue"), asked(a)]).toMatchObject([{ lastWatered: "2026-12-01", nextWatered: "2026-12-09" }, [], [], [["water-f", "2026-12-09"]]]);
  });
  it("watering written down on the plant's page moves the next date, and Save keeps it; resting stretches it", async () => {
    const a = start("plant-watering", { plants: [plant({ intervalDays: 4 })], log: [], settings: { season: ["resting"] } });
    await a.act("edit", { id: "f" }); await a.set("/ui/entry/note", "deep soak"); await a.act("log_care");
    expect([a.rows("plants")[0].nextWatered, a.rows("log")[0]]).toMatchObject(["2026-12-13", { kind: "Water", note: "deep soak" }]);
    await a.act("save");
    expect(a.rows("plants")).toMatchObject([{ room: "Hallway", lastWatered: "2026-12-07", nextWatered: "2026-12-13", nextFed: "2026-12-25" }]);
  });
  it("a room of your own is a choice from then on", async () => {
    const a = start("plant-watering", { plants: [], log: [] });
    await a.act("new"); await a.set("/draft/name", "Aloe"); await a.set("/draft/place", "Hallway"); await a.act("save");
    expect(a.rows("plants")).toMatchObject([{ name: "Aloe", room: "Hallway" }]);
    expect(a.at<{ value: string }[]>("/view/roomOpts").map((o) => o.value)).toEqual(["Hallway", "Living room", "Kitchen", "Bedroom", "Bathroom", "Office", "Balcony"]);
  });
  it("taking a tap back leaves a watering with a note of the same day, and one from before the update", async () => {
    const kept = [{ id: "n", plant: "f", name: "Fern", kind: "Water", date: "2026-12-07", note: "deep soak", photo: "p" }, { id: "o", plant: "f", name: "Fern", kind: "Water", date: "2026-12-07", note: "", photo: "" }];
    const a = start("plant-watering", { plants: [plant()], log: kept });
    await a.act("water", row); expect(a.rows("log")).toHaveLength(3);
    await a.act("water", row); expect(a.rows("log")).toEqual(kept);
    const b = start("plant-watering", { plants: [plant({ lastWatered: "2026-12-07", nextWatered: "2026-12-10" })], log: [kept[1]] });
    await b.act("water", row); await b.act("water", row);
    expect([b.rows("plants")[0], b.rows("log")]).toMatchObject([{ lastWatered: "2026-12-07", nextWatered: "2026-12-10" }, [kept[1]]]);
  });
  it("a tap, then a note on the plant's page, then two taps: the note stays and no entry is there twice", async () => {
    const a = start("plant-watering", { plants: [plant()], log: [] });
    await a.act("water", row); await a.act("edit", { id: "f" }); await a.set("/ui/entry/note", "deep soak"); await a.act("log_care");
    await a.act("water", row); expect(a.rows("log")).toHaveLength(2);
    await a.act("water", row); expect(a.rows("log")).toMatchObject([{ note: "deep soak" }]);
  });
  it("Save on the plant's page keeps Still moist; another interval counts anew", async () => {
    const a = start("plant-watering", { plants: [plant()], log: [] });
    await a.act("later", row); await a.act("edit", { id: "f" }); await a.set("/draft/notes", "by the door"); await a.act("save");
    expect([a.rows("plants")[0], asked(a).filter(([id]) => id === "water-f").at(-1)]).toMatchObject([{ notes: "by the door", nextWatered: "2026-12-09" }, ["water-f", "2026-12-09"]]);
    await a.act("edit", { id: "f" }); await a.set("/draft/intervalDays", 10); await a.act("save"); expect(a.rows("plants")[0].nextWatered).toBe("2026-12-11");
  });
});

describe("grocery-run", () => {
  const item = (id: string, name: string, more: object = {}) => ({ id, name, qty: 1, aisle: "Dairy", store: "Market", note: "", got: false, photo: "", code: "", ...more });
  const staples = [{ id: "k1", name: "Milk", aisle: "Dairy" }, { id: "k2", name: "Oat milk", aisle: "Drinks" }];
  it("a meal's ingredient that was ticked off goes on the list again; one still to get does not", async () => {
    const a = start("grocery-run", { items: [item("a", "Milk", { got: true }), item("b", "Eggs")], staples, meals: [{ id: "m", name: "Pancakes", date: "2026-12-07", ings: ["milk", "eggs"] }], moves: [] });
    await a.act("cook", { ings: ["milk", "eggs"], name: "Pancakes" });
    expect(a.rows("view/todo").map((r) => [r.name, r.aisle])).toEqual([["Eggs", "Dairy"], ["milk", "Dairy"]]);
    await a.act("cook_week"); expect(a.said.at(-1)).toMatch(/already on the list|Added 0/);
    expect(a.rows("items").length).toBe(3);
  });
  it("milk is Milk: one line with two of them, the staple's aisle, and no second staple", async () => {
    const a = start("grocery-run", { items: [item("a", "Milk")], staples, meals: [], moves: [] });
    await a.set("/draft/name", "milk"); await a.act("quick");
    expect([a.rows("view/moved_items"), a.rows("staples").length]).toMatchObject([[{ name: "Milk", qty: 2 }], 2]);
    await a.set("/draft/name", "Oat milk"); await a.act("quick");
    expect(a.rows("items").map((r) => [r.name, r.aisle])).toEqual([["Oat milk", "Drinks"], ["Milk", "Dairy"]]);
  });
  it("a store of your own is remembered with the item and is a filter from then on", async () => {
    const a = start("grocery-run", { items: [], staples, meals: [], moves: [] });
    await a.act("new"); await a.set("/draft/name", "Milk"); await a.set("/draft/shop", "Lidl"); await a.act("save");
    expect([a.rows("items")[0].store, a.at<{ label: string }[]>("/view/shopsAll").map((o) => o.label)]).toEqual(["Lidl", ["All stores", "Corner shop", "Lidl", "Market"]]);
    await a.act("toggle", { id: a.rows("items")[0].id, v: false }); await a.act("clear");
    await a.act("stock", { name: "Milk", aisle: "Dairy" }); await a.act("stock", { name: "Oat milk", aisle: "Drinks" });
    expect(a.rows("items").map((r) => [r.name, r.store])).toEqual([["Oat milk", "Market"], ["Milk", "Lidl"]]);
  });
});

describe("sleep-log", () => {
  const night = (id: string, date: string, more: object = {}) => ({ id, night: id, date, hours: 7, quality: "Good", rating: 3, score: 84, bed: "22:15", wake: "05:15", bedm: 615, wakem: 315, caffeine: false, alcohol: false, screen: false, exercise: false, stress: false, tags: "", nap: false, note: "", ...more });
  it("the hours follow bed and wake, starting from the last night's times; the person's own number wins", async () => {
    const a = start("sleep-log", { nights: [night("a", "2026-12-06")] });
    await a.act("new"); expect([a.at("/draft/bed"), a.at("/view/d/slept")]).toEqual(["22:15", 7]);
    await a.set("/draft/bed", "23:15"); await a.act("save");
    expect(a.rows("nights")[0]).toMatchObject({ date: "2026-12-07", hours: 6, bed: "23:15", wake: "05:15" });
    day("2026-12-08"); await a.act("new"); await a.set("/draft/own", true); await a.set("/draft/hours", 4.5); await a.act("save");
    expect(a.rows("nights")[0].hours).toBe(4.5);
  });
  it("an old night whose hours differ from its clock keeps them when it is edited", async () => {
    const a = start("sleep-log", { nights: [night("a", "2026-12-06", { hours: 5 })] });
    await a.act("edit", { id: "a", quality: "Good" }); await a.set("/draft/note", "x"); await a.act("save");
    expect(a.rows("nights")).toMatchObject([{ hours: 5, note: "x" }]);
  });
  it("one night is logged once, a nap that day still can be; late coffee is found", async () => {
    const a = start("sleep-log", { nights: [night("a", "2026-12-07", { caffeine: true, tags: "☕ " }), night("b", "2026-12-06")] });
    await a.act("quick", { hours: 8, quality: "Great" }); await a.act("save");
    expect([a.rows("nights").length, a.said.at(-1)]).toEqual([2, "That night is logged already. Change the date, or open it in the list."]);
    await a.act("new_nap"); await a.act("save"); expect(a.rows("nights")[0]).toMatchObject({ nap: true, hours: 0.5 });
    await a.set("/ui/ft", ["☕"]); expect(a.rows("view/list").map((r) => r.id)).toEqual(["a"]);
  });
  it("the 5h button means five hours, whatever last night's clock says", async () => {
    const a = start("sleep-log", { nights: [night("a", "2026-12-06")] });
    await a.act("quick", { hours: 5, quality: "Poor" }); await a.act("save"); expect(a.rows("nights")[0]).toMatchObject({ date: "2026-12-07", hours: 5, quality: "Poor" });
  });
});

describe("deep-focus", () => {
  const fresh = (more: object = {}) => start("deep-focus", { sessions: [], tasks: [{ id: "t", name: "Talk", tag: "Writing", done: false, rounds: 0 }], tally: [], ...more });
  it("Finish logs the minutes that were focused, not the whole block; under a minute is nothing", async () => {
    const a = fresh(); await a.act("start"); day("2026-12-07", "10:00:30"); await a.act("finish");
    expect([a.rows("sessions").length, a.at("/ui/mode")]).toEqual([0, "focus"]);
    day("2026-12-07", "10:12:00"); await a.act("finish");
    expect([a.rows("sessions"), a.at("/ui/mode")]).toMatchObject([[{ mins: 12, date: "2026-12-07" }], "break"]);
  });
  it("a pause keeps the time that was left and its alert moves with it", async () => {
    const a = fresh(); await a.act("start"); day("2026-12-07", "10:10:00"); await a.act("pause");
    expect([a.at("/ui/mode"), a.at("/ui/left"), a.at("/ui/end")]).toEqual(["paused", 900, ""]);
    day("2026-12-07", "11:00:00"); await a.act("pause");
    expect([a.at("/ui/mode"), a.at("/ui/end")]).toEqual(["focus", new Date("2026-12-07T11:15:00").toISOString()]);
    expect(a.native.filter(([k]) => k === "notify").at(-1)![1]).toMatchObject({ id: "block", at: a.at("/ui/end") });
    await a.act("pause"); await a.act("finish"); expect(a.rows("sessions")).toMatchObject([{ mins: 10 }]);
    expect(a.rt.failures).toEqual([]);
  });
  it("a block that ran out overnight counts for the evening it was done, at the length it was started with", async () => {
    const a = fresh(); day("2026-12-07", "23:00:00"); await a.act("start"); await a.set("/cfg/mins", 50);
    day("2026-12-08", "08:00:00"); await a.act("timeup");
    expect(a.rows("sessions")).toMatchObject([{ mins: 25, date: "2026-12-07" }]);
  });
  it("skipping the long break starts a new round, and a done task is let go", async () => {
    const a = fresh({ ui: { mode: "break", end: "2026-12-07T17:00:00.000Z", round: 4, long: true, task: "t", party: 0, day: "", q: "", f: [""], was: 0, std: {} } });
    await a.act("stop"); expect([a.at("/ui/round"), a.at("/ui/long"), a.said.at(-1)]).toEqual([0, false, "Break skipped"]);
    await a.act("taskDone", { id: "t", done: false }); expect([a.at("/ui/task"), a.rows("tasks")[0].done]).toEqual(["", true]);
  });
});

describe("car-care", () => {
  const job = (id: string, more: object = {}) => ({ id, name: "Oil change", vehicle: "Van", date: "2026-01-05", km: 10000, cost: 80, photo: "", nextDate: "2026-12-10", nextKm: 20000, remind: true, notes: "", ...more });
  const fill = (id: string, more: object = {}) => ({ id, station: "S", vehicle: "Van", day: "2026-12-01", litres: 40, pricePerL: 2, odometer: 19800, tripKm: 500, full: true, fuel: "Petrol", photo: "", notes: "", cost: 80, economy: 8, ...more });
  const garage = [{ id: "v1", label: "Van", value: "Van" }, { id: "v2", label: "Mini", value: "Mini" }];
  it("a job done again leaves Coming due, with its reminder; the new one is filled in from the old", async () => {
    const a = start("car-care", { vehicles: garage, services: [job("a")], fillups: [fill("f")], ui: { q: "", v: ["Van"], fullOnly: false, editing: "", fediting: "", vname: "" } });
    expect([a.rows("view/due").map((r) => r.id), a.rows("view/dueKm").map((r) => r.id)]).toEqual([["a"], ["a"]]);
    await a.act("again", { id: "a" });
    expect(a.at("/draft")).toMatchObject({ name: "Oil change", vehicle: ["Van"], date: "2026-12-07", km: 19800, nextDate: "2027-11-11", nextKm: 29800, remind: true });
    await a.act("save");
    expect([a.rows("services").length, a.rows("view/due"), a.rows("view/dueKm")]).toEqual([2, [], []]);
    expect(a.native.map(([, x]) => x)).toContainEqual({ cancel: "svc-a" });
  });
  it("kilometres of one car say nothing about another", async () => {
    const a = start("car-care", { vehicles: garage, services: [job("a", { nextDate: "", nextKm: 12000 }), job("m", { vehicle: "Mini", km: 90000, nextDate: "", nextKm: 100000 })], fillups: [], ui: { q: "", v: [], fullOnly: false, editing: "", fediting: "", vname: "" } });
    expect(a.rows("view/dueKm")).toEqual([]);
    await a.set("/ui/v", ["Van"]); expect([a.rows("view/dueKm"), a.at("/view/s/count"), a.at("/view/s/odo")]).toEqual([[], 1, 10000]);
  });
  it("litres and the odometer are enough: the trip is worked out, and a fill without one doesn't lower the average", async () => {
    const a = start("car-care", { vehicles: garage, services: [], fillups: [fill("f"), fill("g", { odometer: 0, tripKm: 0, economy: 0, day: "2026-11-01" })], ui: { q: "", v: ["Van"], fullOnly: false, editing: "", fediting: "", vname: "" } });
    expect(a.at("/view/s/avg_economy")).toBe(8);
    await a.act("fnew"); await a.set("/fdraft/litres", 30); await a.set("/fdraft/odometer", 20300); await a.act("fsave");
    expect(a.rows("fillups")[0]).toMatchObject({ station: "Fill-up", vehicle: "Van", tripKm: 500, economy: 6 });
    expect(a.at("/view/s/avg_economy")).toBe(7);
  });
  it("with two cars and none picked, Done again takes that car's odometer, and a new service none", async () => {
    const a = start("car-care", { vehicles: garage, services: [job("a"), job("m", { vehicle: "Mini", km: 90000, nextDate: "", nextKm: 0 })], fillups: [], ui: { q: "", v: [], fullOnly: false, editing: "", fediting: "", vname: "" } });
    await a.act("new"); expect(a.at("/draft")).toMatchObject({ vehicle: [], km: 0 });
    await a.act("again", { id: "a" }); expect(a.at("/draft")).toMatchObject({ vehicle: ["Van"], km: 10000, nextKm: 20000 });
  });
  it("someone who never names a car still hears by the odometer, also with two cars in the list", async () => {
    const a = start("car-care", { vehicles: [{ id: "v0", label: "Family car", value: "Family car" }, ...garage], services: [job("a", { vehicle: "", nextDate: "", nextKm: 12000 })], fillups: [fill("f", { vehicle: "", odometer: 11800 })], ui: { q: "", v: ["Family car"], fullOnly: false, editing: "", fediting: "", vname: "" } });
    expect([a.at("/view/solo"), a.rows("view/dueKm").map((r) => r.id)]).toEqual([true, ["a"]]);
    await a.set("/ui/v", ["Van"]); expect([a.rows("view/dueKm").map((r) => r.id), a.at("/view/s/odo")]).toEqual([["a"], 11800]); await a.set("/ui/v", []);
    await a.act("new"); expect(a.at("/draft")).toMatchObject({ vehicle: [], km: 11800 });
    await a.act("again", { id: "a" }); expect(a.at("/draft")).toMatchObject({ km: 11800, nextKm: 13800 });
  });
});

describe("kid-bank", () => {
  const bank = () => start("kid-bank", { kids: [{ id: "a", name: "Mia", goal: 60, goalName: "Skates" }, { id: "b", name: "Leo", goal: 35, goalName: "Lego" }], tx: [{ id: "t", kid: "Mia", kidId: "a", amount: 10, note: "Gift", date: "2026-12-01" }] });
  it("allowance and interest are paid once a day, and an empty bank earns nothing", async () => {
    const a = bank(); await a.act("interest"); expect(a.rows("tx").map((t) => t.kid)).toEqual(["Mia", "Mia"]);
    await a.act("allowance"); await a.act("allowance"); await a.act("interest");
    expect(a.rows("tx").map((t) => t.kid).sort()).toEqual(["Leo", "Leo", "Mia", "Mia", "Mia"]); // Leo had nothing to earn on before
    await a.act("interest"); expect([a.rows("tx").length, a.said.at(-1)]).toEqual([5, "Interest was paid today already"]);
    day("2026-12-14"); await a.act("allowance"); expect(a.rows("tx").length).toBe(7);
  });
  it("a new goal price keeps its name, a wrong entry can go, the reminder is weekly and stops", async () => {
    const a = bank(); await a.set("/ui/kid", "a"); await a.set("/draft/goal", 80); await a.act("goal");
    expect(a.rows("kids")[0]).toMatchObject({ goal: 80, goalName: "Skates" });
    await a.act("tx_del", { id: "t" }); expect(a.at("/view/bal")).toBe(0);
    await a.act("remind"); await a.act("remind");
    expect(a.native.filter(([k]) => k === "notify").map(([, x]) => x)).toMatchObject([{ id: "allowance", repeat: "week" }, { cancel: "allowance" }]);
  });
  it("the first kid is the one shown", async () => {
    const a = start("kid-bank", { kids: [], tx: [] }); await a.set("/draft/kid", "Sam"); await a.act("addKid");
    expect([a.at<{ name: string }>("/view/kid").name, a.at("/ui/kid")]).toEqual(["Sam", a.rows("kids")[0].id]);
  });
  it("a kid added after the allowance was paid still gets theirs, the others not twice", async () => {
    const a = bank(); await a.act("allowance"); await a.set("/draft/kid", "Sam"); await a.act("addKid"); await a.act("allowance");
    expect(a.rows("tx").filter((t) => t.note === "Allowance").map((t) => t.kid).sort()).toEqual(["Leo", "Mia", "Sam"]);
  });
  it("two devices that both pay before they sync make the same entries, so each kid is paid once; an entry from before counts too", async () => {
    const both = [bank(), bank()]; for (const a of both) { await a.act("allowance"); await a.act("interest"); }
    const ids = both.map((a) => a.rows("tx").map((t) => t.id).sort()); expect(ids[0]).toEqual(ids[1]);
    expect(ids[0]).toEqual(["allowance-a-2026-12-07", "allowance-b-2026-12-07", "interest-a-2026-12-07", "interest-b-2026-12-07", "t"]);
    const old = start("kid-bank", { kids: [{ id: "a", name: "Mia", goal: 60, goalName: "Skates" }], tx: [{ id: "x", kid: "Mia", kidId: "a", amount: 5, note: "Allowance", date: "2026-12-07" }] });
    await old.act("allowance"); expect(old.rows("tx").map((t) => t.id)).toEqual(["x"]);
  });
});

describe("group-plan", () => {
  const option = (id: string, date: string, status = "open") => ({ id, title: id, date, place: "", status });
  const states = (a: ReturnType<typeof start>) => Object.fromEntries(a.rows("options").map((o) => [o.id, o.status]));
  it("one plan wins: choosing another opens the one before, and a refused choice changes nothing", async () => {
    const a = start("group-plan", { options: [option("a", "2026-12-19"), option("b", "2026-12-20"), option("c", "")], votes: [] });
    await a.act("choose", { id: "a" }); await a.act("choose", { id: "b" });
    expect(states(a)).toEqual({ a: "open", b: "chosen", c: "open" });
    await a.act("choose", { id: "c" });
    expect(states(a)).toEqual({ a: "open", b: "chosen", c: "open" });
  });
  it("an option added without a day gets one later, and its votes stay", async () => {
    const a = start("group-plan", { options: [option("a", "")], votes: [{ id: "v", option: "a", who: "Ana" }] });
    await a.act("edit", { id: "a" }); await a.set("/draft/o/date", "2026-12-19"); await a.act("saveOption");
    await a.act("choose", { id: "a" });
    expect([a.rows("options"), a.rows("votes").length, a.at("/view/going")]).toMatchObject([[{ title: "a", date: "2026-12-19", status: "chosen" }], 1, "Ana"]);
    await a.act("newOption"); await a.set("/draft/o/title", "Cinema"); await a.act("saveOption");
    expect(states(a)).toMatchObject({ a: "chosen" }); expect(a.rows("options").length).toBe(2);
  });
});

describe("food", () => {
  const recipe = { id: "r", name: "Risotto", type: "Dinner", servings: 2, kcal: 500, protein: 10, carbs: 80, fat: 12, ingredients: [{ id: "i", name: "Rice", qty: 200, unit: "g", aisle: "Other" }], steps: [] };
  const meal = (id: string, date: string, more: object = {}) => ({ id, date, slot: "Dinner", slotn: 3, name: "Risotto", recipe: "r", servings: 4, kcal: 2000, protein: 40, carbs: 320, fat: 48, ...more });
  const base = { [DATA_VERSION]: 2, recipes: [recipe], meals: [], shopping: [], pantry: [], moves: [], log: [], foods: [] };
  const list = (a: ReturnType<typeof start>) => a.rows("view/moved_shopping").map((r) => [r.name, r.qty]);
  it("a planned meal goes on the list once, one that is over not at all, and clearing keeps the amounts", async () => {
    day("2026-12-09");
    const a = start("food", { ...base, meals: [meal("m1", "2026-12-08"), meal("m2", "2026-12-09"), meal("typed", "2026-12-09", { recipe: "", name: "Out" })], shopping: [{ id: "s", name: "Soap", qty: 1, unit: "", aisle: "Other", recipe: "", done: true }] });
    await a.act("plan_to_shop"); await a.act("plan_to_shop");
    expect(list(a)).toEqual([["Soap", 1], ["Rice", 400]]);
    await a.act("shop_recipe", { id: "r", servings: 2 }); expect(list(a)).toEqual([["Soap", 1], ["Rice", 600]]);
    await a.act("clear_bought"); await a.act("clear_bought"); expect(list(a)).toEqual([["Rice", 600]]);
    await a.act("stock_bought"); expect(list(a)).toEqual([["Rice", 600]]);
  });
  it("a dinner cooked for four is one serving in my diary; a meal typed in counts as typed", async () => {
    const a = start("food", { ...base, meals: [meal("m", "2026-12-07")] });
    await a.act("log_meal", { slot: "Dinner", name: "Risotto", kcal: 2000, protein: 40, carbs: 320, fat: 48, servings: 4 });
    await a.act("log_meal", { slot: "Lunch", name: "Out", kcal: 700, protein: 0, carbs: 0, fat: 0, servings: 1 });
    await a.act("open_recipe", { id: "r" }); await a.act("recipe_log");
    expect([a.rows("log").map((r) => r.kcal), a.at("/view/eatenToday"), a.at("/view/avg")]).toEqual([[500, 700, 500], 1700, 1700]);
    await a.act("log_food", { name: "Cake", kcal: 420 }); expect([a.at("/view/leftToday"), a.at("/view/overToday")]).toEqual([-120, 120]);
  });
  it("what has no best-before date is not one to use first", () => {
    const thing = (id: string, expires: string) => ({ id, name: id, qty: 1, where: "pantry", expires });
    expect(start("food", { ...base, pantry: [thing("Salt", ""), thing("Milk", "2026-12-08")] }).rows("view/soon").map((r) => r.name)).toEqual(["Milk"]);
  });
});

describe("crm-contact-book", () => {
  const ana = (more: object = {}) => ({ id: "a", name: "Ana", company: "Nova", role: "", phone: "", email: "", group: "Client", last: "2026-12-04", next: "2026-12-07", every: 14, note: "", photo: "", ...more });
  it("a call written down late leaves the newer one standing, and removing the newest goes back to the one before", async () => {
    const a = start("crm-contact-book", { contacts: [ana()], touches: [{ id: "t", contact: "a", date: "2026-12-04", kind: "Call", note: "" }] });
    await a.act("open", { id: "a" }); await a.set("/ui/date", "2026-11-20"); await a.act("log");
    expect(a.rows("contacts")).toMatchObject([{ last: "2026-12-04", next: "2026-12-18" }]);
    await a.act("log"); expect(a.rows("contacts")).toMatchObject([{ last: "2026-12-07", next: "2026-12-21" }]);
    await a.act("log_del", { id: a.rows("view/hist")[0].id }); expect(a.rows("contacts")).toMatchObject([{ last: "2026-12-04" }]);
  });
  it("Done on the list writes today's touch; a follow-up without a rhythm is over then, a later one stays", async () => {
    const a = start("crm-contact-book", { contacts: [ana({ every: 0 }), ana({ id: "b", name: "Ben", every: 0, next: "2026-12-30" }), ana({ id: "c", name: "Cleo" })], touches: [] });
    for (const id of ["a", "b", "c"]) await a.act("touched", { id });
    expect([a.rows("contacts").map((r) => [r.last, r.next]), a.rows("touches").map((r) => [r.contact, r.date, r.kind]), a.rows("view/due"), a.at("/ui/kind")]).toEqual([
      [["2026-12-07", ""], ["2026-12-07", "2026-12-30"], ["2026-12-07", "2026-12-21"]], [["c", "2026-12-07", "In touch"], ["b", "2026-12-07", "In touch"], ["a", "2026-12-07", "In touch"]], [], ["Call"]]);
  });
  it("monthly means a day to do it, and a group of your own is a choice from then on", async () => {
    const a = start("crm-contact-book", { contacts: [], touches: [] });
    await a.act("new"); await a.set("/draft/name", "Dad"); await a.set("/draft/every", ["30"]); await a.set("/draft/own", "Family"); await a.act("save");
    expect(a.rows("contacts")).toMatchObject([{ name: "Dad", group: "Family", every: 30, next: "2027-01-06" }]);
    expect(a.at<{ value: string }[]>("/view/groupOpts").map((o) => o.value)).toContain("Family");
    await a.act("open", { id: a.rows("contacts")[0].id }); await a.act("edit"); await a.set("/draft/note", "x"); await a.act("save");
    expect(a.rows("contacts")).toMatchObject([{ group: "Family", every: 30, next: "2027-01-06" }]);
  });
  it("removing an older touch leaves the last day as it was", async () => {
    const a = start("crm-contact-book", { contacts: [ana()], touches: [{ id: "t", contact: "a", date: "2026-11-20", kind: "Call", note: "" }, { id: "u", contact: "a", date: "2026-11-10", kind: "Call", note: "" }] });
    await a.act("open", { id: "a" }); await a.act("log_del", { id: "t" }); expect(a.rows("contacts")).toMatchObject([{ last: "2026-12-04" }]);
  });
});

describe("travel", () => {
  const trip = { id: "t", name: "Lisbon", emoji: "🌊", dest: "Lisbon", start: "2026-12-04", end: "2026-12-07", budget: 900, cur: "EUR" };
  const begin = (saved: object) => start("travel", { [DATA_VERSION]: dataVersionOf(shipped("travel")), ...saved }); // or it is brought over from the first version
  const stop = (id: string, at: string, more: object = {}) => ({ id, trip: "t", title: id, date: at.slice(0, 10), time: at.slice(11) === "00:00" ? "" : at.slice(11), at, end: "", kind: "Sight", place: "", cost: 0, booked: true, ...more });
  it("a trip is still there on its last day, and past the day after", () => {
    const a = begin({ trips: [trip] }); expect([a.rows("view/up").length, a.rows("view/past").length]).toEqual([1, 0]);
    day("2026-12-08"); const b = begin({ trips: [trip] }); expect([b.rows("view/up").length, b.rows("view/past").length]).toEqual([0, 1]);
  });
  it("next up is what is still ahead, and something of today without a time counts", async () => {
    const plan = [stop("Breakfast", "2026-12-07T08:00"), stop("Museum", "2026-12-07T11:00"), stop("Flight", "2026-12-08T09:00")];
    const a = begin({ trips: [trip], plan }); await a.act("open_trip", { id: "t", start: trip.start }); expect(a.at("/view/upNext/title")).toBe("Museum");
    const b = begin({ trips: [trip], plan: [plan[0], plan[2], stop("Stroll", "2026-12-07T00:00")] }); await b.act("open_trip", { id: "t", start: trip.start }); expect(b.at("/view/upNext/title")).toBe("Stroll");
  });
  it("a passport without a date is no warning; money per day counts the days so far; the shared text says who is owed", async () => {
    day("2026-12-05");
    const a = begin({ trips: [trip], docs: [{ id: "d", title: "Passport", kind: "Passport", expires: "" }], people: [{ id: "p", trip: "t", name: "Ana" }, { id: "q", trip: "t", name: "Ben" }], spend: [{ id: "s", trip: "t", title: "Dinner", amt: 60, cat: "Food", date: "2026-12-05", who: "Ana", shared: true }] });
    await a.act("open_trip", { id: "t", start: trip.start }); await a.act("share_balances");
    expect([a.at("/view/s/docWarn"), a.at("/view/s/perDay")]).toEqual([0, 30]);
    const text = String(a.native.at(-1)![1]).split("\n"); expect(text).toHaveLength(3); expect(text[1]).toMatch(/^Ana: is owed .*30/); expect(text[2]).toMatch(/^Ben: owes .*30/);
  });
  it("money per day waits for the trip to start", async () => {
    day("2026-12-01"); const a = begin({ trips: [trip], spend: [{ id: "s", trip: "t", title: "Flight", amt: 200, cat: "Transport", date: "2026-11-01", who: "", shared: false }] });
    await a.act("open_trip", { id: "t", start: trip.start }); expect(a.at("/view/s/perDay")).toBe(0);
    day("2026-12-05"); await a.act("open_trip", { id: "t", start: trip.start }); expect(a.at("/view/s/perDay")).toBe(100);
  });
});

describe("studio-os", () => {
  const world = { clients: [{ id: "c", name: "Nova", email: "pay@nova.example", currency: "USD", status: "Active" }], projects: [{ id: "p", name: "Site", client: "c", rate: 50, status: "Active" }], rates: [{ id: "u", code: "USD", perUsd: 1 }], payments: [], lines: [], docs: [],
    entries: [{ id: "e", date: "2026-12-04", project: "p", pname: "Site", task: "Design", minutes: 120, hours: 2, billable: true, invoiced: false, note: "" }] };
  const bill = async () => { const a = start("studio-os", world); await a.act("new_doc_for", { client: "c", kind: "Invoice" }); await a.set("/ui/dcProject", ["p"]); await a.act("add_time_lines"); return a; };
  it("time on an invoice is billed once: also after its note is changed", async () => {
    const a = await bill();
    expect(a.at("/view/dc/total")).toBeCloseTo(100 * (1 + (a.at<number>("/doc/taxRate") || 0) / 100), 2); expect(a.rows("entries")[0].invoiced).toBe(true);
    await a.act("edit_entry", { id: "e" }); await a.set("/draft/entry/note", "logo"); await a.act("save_entry");
    expect(a.rows("entries")).toMatchObject([{ note: "logo", invoiced: true }]);
  });
  it("time taken off the invoice, or on one that is voided, is there to bill again", async () => {
    const a = await bill(); await a.act("del_line", { id: a.rows("view/dc/lines")[0].id }); expect(a.rows("entries")).toMatchObject([{ invoiced: false }]);
    const b = await bill(); await b.act("doc_void"); expect([b.rows("entries")[0].invoiced, b.rows("docs")[0].status]).toEqual([false, "Void"]);
  });
  it("a wrong payment comes out and the invoice is open again; late is a day that has passed", async () => {
    const a = await bill(); await a.act("doc_send"); await a.act("pay_balance"); await a.act("pay"); expect(a.rows("docs")).toMatchObject([{ status: "Paid", owedUsd: 0 }]);
    await a.act("del_pay", { id: a.rows("payments")[0].id }); expect([a.rows("docs")[0].status, a.at("/view/dc/balance"), a.at("/view/dc/late"), a.at("/view/s/overdue")]).toEqual(["Sent", a.at("/view/dc/total"), false, 0]);
    await a.set("/doc/issued", "2026-12-01"); await a.set("/doc/due", "2026-12-06"); await a.act("doc_save"); expect([a.at("/view/dc/late"), a.at("/view/s/overdue")]).toEqual([true, 1]);
  });
  it("print has the lines, and the mail goes to the client", async () => {
    const a = await bill(); await a.act("print"); expect((a.native.at(-1)![1] as { text: string }).text).toContain("Design (2026-12-04): 2 x 50 = 100");
    await a.act("email_doc"); expect(a.native.at(-1)).toMatchObject(["email", { to: "pay@nova.example" }]);
  });
  it("without a project chosen nobody's time is billed", async () => {
    const a = start("studio-os", { ...world, entries: [...world.entries, { ...world.entries[0], id: "x", project: "other", pname: "Other" }] });
    await a.act("new_doc_for", { client: "c", kind: "Invoice" }); expect(a.at("/view/dc/unbilledN")).toBe(0);
    await a.act("add_time_lines"); expect([a.rows("lines"), a.rows("entries").map((r) => r.invoiced), a.said.at(-1)]).toEqual([[], [false, false], "Choose a project first"]);
  });
  it("a client with an email can be changed; another one can't take that email", async () => {
    const a = start("studio-os", world); await a.act("edit_client", { id: "c" }); await a.set("/draft/client/notes", "pays late"); await a.act("save_client");
    expect(a.rows("clients")).toMatchObject([{ id: "c", notes: "pays late", email: "pay@nova.example" }]);
    await a.act("new_client"); await a.set("/draft/client/name", "Copy"); await a.set("/draft/client/email", "pay@nova.example"); await a.act("save_client"); expect([a.rows("clients").length, a.said.at(-1)]).toEqual([1, "Fix the marked fields first"]);
  });
});

/** An app whose device answers: `scan` gives this text, and so on. */
const answering = (id: string, saved: object, answers: Record<string, unknown>) => {
  const rt = new AppRuntime(shipped(id), saved as never, { toast: () => undefined, native: (async (k: string) => answers[k]) as never });
  return { rt, data: () => rt.data as Record<string, any>, act: (name: string, context: object = {}) => rt.onAction({ version: "1.0", action: { name, surfaceId: "home", sourceComponentId: "x", timestamp: "", context } } as never) };
};

describe("business-card", () => {
  const card = (more: object = {}) => ({ id: "c", name: "Grace", title: "", company: "", phone: "", email: "", website: "", met: "2026-12-01", note: "", raw: "", tag: "Client", follow: "2026-12-07", every: 0, last: "", ...more });
  it("a scanned contact card fills the form; a link goes to the website; any other text stays to be read", async () => {
    const a = answering("business-card", { cards: [] }, { scan: "BEGIN:VCARD\nVERSION:3.0\nFN:Ada Lovelace\nORG:Engines\nTITLE:Analyst\nTEL;TYPE=CELL:+44 20 1\nEMAIL:ada@example.com\nURL:\nEND:VCARD" });
    await a.act("scan"); expect(a.data().draft).toMatchObject({ name: "Ada Lovelace", company: "Engines", title: "Analyst", phone: "+44 20 1", email: "ada@example.com", website: "", raw: "", met: "2026-12-07" });
    await a.act("save"); expect(a.data().cards).toMatchObject([{ name: "Ada Lovelace", phone: "+44 20 1" }]);
    const b = answering("business-card", { cards: [] }, { scan: "https://example.com/ada" });
    await b.act("scan"); expect(b.data().draft).toMatchObject({ name: "", website: "https://example.com/ada", raw: "https://example.com/ada" });
    const c = answering("business-card", { cards: [] }, { scan: "TABLE 7" });
    await c.act("scan"); expect(c.data().draft).toMatchObject({ name: "", website: "", raw: "TABLE 7" });
  });
  it("a one-time follow-up is over once you talked, a later one stays, a rhythm sets the next", async () => {
    const a = start("business-card", { cards: [card(), card({ id: "d", follow: "2026-12-20" }), card({ id: "e", every: 14 })], log: [] });
    for (const id of ["c", "d", "e"]) { await a.act("open", { id }); await a.set("/ui/note", "Talked"); await a.act("log"); }
    expect([a.rows("cards").map((r) => r.follow), a.rows("view/due")]).toEqual([["", "2026-12-20", "2026-12-21"], []]);
  });
  it("the signature has no empty places", async () => {
    const a = start("business-card", { me: { name: "Ana", title: "Vet", company: "", phone: "", email: "ana@example.com", website: "", tagline: "", photo: "", style: ["Ocean"] } });
    expect(a.at("/view/signature")).toBe("Ana\nVet\nana@example.com");
  });
});

describe("home-finder", () => {
  const keys = { id: "k", name: "Keys", room: "Hall", x: 0, y: 1, z: 2, tag: "nfc", seen: "2026-12-01", note: "", lost: true };
  it("changing a pin keeps its sticker and that it is lost; reading the sticker finds it", async () => {
    const a = answering("home-finder", { things: [keys] }, { nfc: { text: "utopia-find:k" } });
    await a.act("pick", { id: "k" }); await a.act("edit"); a.rt.write("/draft/note", "Blue bowl"); await a.act("save");
    expect(a.data().things).toMatchObject([{ id: "k", tag: "nfc", lost: true, note: "Blue bowl" }]);
    await a.act("nfc"); expect(a.data().things).toMatchObject([{ lost: false, seen: "2026-12-07" }]);
    await a.act("new"); a.rt.write("/draft/name", "Scissors"); await a.act("save");
    expect(a.data().things.find((x: { name: string }) => x.name === "Scissors")).toMatchObject({ tag: "", lost: false });
  });
});

/** What a row's button hands over, read off the screen itself: a test that makes up the values would not see one left out. */
const press = (id: string, button: string, row: Record<string, unknown>) => {
  const c = shipped(id).messages.flatMap((m) => ((m as any).createSurface?.components ?? []) as Record<string, any>[]).find((x) => x.id === button)!, { name, context } = (c.action ?? c.primary?.action).event;
  return [name, Object.fromEntries(Object.entries(context as Record<string, { "@path": string }>).map(([k, v]) => [k, row[v["@path"]]]))] as const;
};

describe("workspace", () => {
  const ana = { id: "a", name: "Ana", phone: "+1 555 0101", email: "ana@example.com", company: "", notes: "" }, show = { id: "e", title: "Review", date: "2026-12-08", time: "", mins: 60, place: "Main hall", notes: "" };
  it("Call, Email, Card, Directions and To my calendar know who and where", async () => {
    const a = start("workspace", { people: [ana], events: [show] });
    for (const [b, row] of [["pl_c", ana], ["pl_m", ana], ["pl_s", ana], ["cl_g", show], ["cl_p", show]] as const) await a.act(...press("workspace", b, row));
    expect(a.native).toMatchObject([["call", { phone: "+1 555 0101" }], ["email", { to: "ana@example.com" }], ["navigate", { to: "Main hall" }], ["addEvent", { title: "Review", at: "2026-12-08T09:00", minutes: 60, place: "Main hall" }]]);
    expect(a.at("/view/ws/vcard")).toContain("FN:Ana\nTEL:+1 555 0101");
  });
  it("a tap on a task changes that task, a person can be typed in and changed, income is income", async () => {
    const a = start("workspace", { tasks: [{ id: "t", title: "Plan", stage: "Doing", owner: "Ana", due: "2026-12-18", priority: "High", points: 3 }], people: [], ledger: [] });
    await a.act("ws_task_edit", { id: "t" }); await a.set("/ws/t/due", "2026-12-20"); await a.act("ws_task_add");
    expect(a.rows("tasks")).toEqual([{ id: "t", title: "Plan", stage: "Doing", owner: "Ana", due: "2026-12-20", priority: "High", points: 3 }]);
    await a.set("/ws/t/title", "Next"); await a.act("ws_task_add"); expect(a.rows("tasks")).toMatchObject([{ title: "Next", stage: "Todo", owner: "" }, { id: "t" }]);
    await a.set("/ui/p/name", "Raj"); await a.act("ws_person_save"); await a.act("ws_person_edit", { id: a.rows("people")[0].id }); await a.set("/ui/p/phone", "12"); await a.act("ws_person_save");
    expect(a.rows("people")).toMatchObject([{ name: "Raj", phone: "12" }]);
    await a.set("/ws/m/amount", 100); await a.set("/ws/m/kind", ["Income"]); await a.set("/ws/m/cat", "Work"); await a.act("ws_money_add");
    expect([a.at("/view/ws/in"), a.at("/view/ws/out"), a.rows("ledger")[0].name]).toEqual([100, 0, "Work"]);
  });
  it("what comes next is on top, what is over is kept apart, and nothing is lost", async () => {
    const a = start("workspace", { events: [{ ...show, id: "old", date: "2026-12-01" }, { ...show, id: "late", date: "2026-12-07", time: "18:00" }, { ...show, id: "early", date: "2026-12-07", time: "09:30" }, { ...show, id: "none", date: "" }, show] });
    expect([a.rows("view/ws/ahead").map((r) => r.id), a.rows("view/ws/past").map((r) => r.id)]).toEqual([["early", "late", "e"], ["old", "none"]]);
  });
  it("this month's spending leaves last month out", () => {
    const row = (id: string, date: string, amount: number) => ({ id, name: id, kind: "Expense", cat: "Work", amount, date }), pkg = shipped("workspace");
    const mst = pkg.messages.flatMap((m) => ("createSurface" in m ? m.createSurface.components : []) as unknown as { id: string; text?: unknown }[]).find((c) => c.id === "mst")!, a = open(pkg, { ledger: [row("a", "2026-11-30", 40), row("b", "2026-12-01", 5)] });
    expect(evaluate(mst.text, { data: a.rt.data, scope: ROOT_SCOPE, functions: (a.rt as unknown as { fns: object }).fns } as never)).toContain("this month out 5.00");
  });
});

describe("nutri-meal-plan-week", () => {
  it("Plan on a recipe puts what it needs on the shopping list", async () => {
    const r = { id: "r", name: "Oats", slot: "Breakfast", prep: 5, kcal: 340, protein: 14, carbs: 52, fat: 9 }, a = start("nutri-meal-plan-week", { recipes: [r], ingredients: [{ id: "i", recipe: "Oats", recipeId: "r", item: "Rolled oats", qty: "50 g" }], meals: [], shop: [] });
    const at = shipped("nutri-meal-plan-week").messages.flatMap((m) => ((m as any).createSurface?.components ?? []) as Record<string, any>[]).find((c) => c.primary?.action?.event?.name === "plan_recipe")!.id;
    await a.act(...press("nutri-meal-plan-week", at, r));
    expect(a.rows("shop")).toMatchObject([{ item: "Rolled oats", recipe: "Oats" }]);
  });
});

describe("fantasy-picks", () => {
  it("changing a pick starts from that pick", async () => {
    const a = start("fantasy-picks", { picks: [{ id: "p", player: "Dan Kim", team: "Packers", week: "14", gameDate: "2026-12-07", status: "pending", points: 0 }] });
    await a.act("edit", { id: "p" }); await a.set("/draft/team", "Bears"); await a.act("save");
    expect(a.rows("picks")).toMatchObject([{ id: "p", player: "Dan Kim", team: "Bears", week: "14", gameDate: "2026-12-07", status: "pending" }]);
  });
});

describe("live-hub", () => {
  const msg = { id: "m", room: "g1", from: "Ana", text: "Tpyo", replyTo: "", kind: "text", media: "", up: 2, heart: 0, at: "2026-12-07T09:00:00.000Z" };
  it("a film from the queue plays that film, and a search shows films", async () => {
    const film = { id: "q", name: "Short films", caption: "42 min", image: "", url: "https://example.com/a.mp4" }, a = answering("live-hub", { queue: [film], party: [{ id: "w1", title: "Old", url: "old", playing: true, pos: 9, by: "Ana", upd: "" }] }, { mediaSearch: [{ id: "q", score: 1 }] });
    await a.act(...press("live-hub", "w_qs", film)); expect(a.data().party).toMatchObject([{ title: "Short films", url: film.url, pos: 0 }]);
    await a.act("party_find"); expect(a.data().ui.hits).toMatchObject([{ name: "Short films" }]);
  });
  it("Edit brings the words into the box, Send puts them back into the same message, and a new group is there to write in", async () => {
    const a = start("live-hub", { messages: [msg], rooms: [] });
    await a.act(...press("live-hub", "m_ed", msg)); expect(a.at("/ui/draft")).toBe("Tpyo");
    await a.set("/ui/draft", "Typo"); await a.act("send"); expect(a.rows("messages")).toMatchObject([{ id: "m", text: "Typo", up: 2 }]);
    await a.set("/ui/room_new", "Book club"); await a.act("room_add"); await a.set("/ui/draft", "Hi"); await a.act("send");
    expect([a.rows("rooms")[0].name, a.rows("messages")[1].room]).toEqual(["Book club", a.rows("rooms")[0].id]);
    expect(a.native.some(([k]) => k === "notify")).toBe(false);
  });
  it("Edit on one message, then on another, changes only the one that is sent; another room starts with an empty box", async () => {
    const b = { ...msg, id: "n", text: "Secnd" }, a = start("live-hub", { messages: [msg, b], rooms: [{ id: "g2", name: "Two", unread: 0 }] });
    await a.set("/ui/draft", "half typed"); await a.act("edit_msg", msg); await a.act("edit_msg", b);
    expect([a.rows("messages").map((r) => r.text), a.at("/ui/draft")]).toEqual([["Tpyo", "Secnd"], "Secnd"]);
    await a.set("/ui/draft", "Second"); await a.act("send"); expect(a.rows("messages").map((r) => r.text)).toEqual(["Tpyo", "Second"]);
    await a.act("edit_msg", msg); await a.act("open_room", { id: "g2" }); expect([a.at("/ui/edit"), a.at("/ui/draft")]).toEqual(["", ""]);
    await a.set("/ui/draft", "half typed"); await a.act("open_room", { id: "g2" }); expect(a.at("/ui/draft")).toBe("half typed");
  });
});

it.each(["live-hub", "live-hub-pro"])("%s: a message taken back while it is edited leaves nothing in the box; taking back another one leaves the edit", async (app) => {
  const m = (id: string) => ({ id, room: "g1", from: "Ana", text: `Text ${id}`, replyTo: "", kind: "text", media: "", up: 0, heart: 0, at: "2026-12-07T09:00:00.000Z" }), a = start(app, { messages: [m("m"), m("n")] });
  await a.act("edit_msg", { id: "m", text: "Text m" }); await a.act("unsend", { id: "n" }); expect([a.at("/ui/edit"), a.at("/ui/draft")]).toEqual(["m", "Text m"]);
  await a.act("unsend", { id: "m" }); expect([a.at("/ui/edit"), a.at("/ui/draft"), a.rows("messages").map((r) => r.kind)]).toEqual(["", "", ["deleted", "deleted"]]);
});

describe("live-hub-pro", () => {
  it("Edit brings the words into the box and changes only the message that is sent", async () => {
    const msg = (id: string, text: string) => ({ id, room: "g1", from: "Ana", text, replyTo: "", kind: "text", media: "", up: 0, heart: 0, at: "2026-12-07T09:00:00.000Z" }), a = start("live-hub-pro", { messages: [msg("m", "Tpyo"), msg("n", "Secnd")], rooms: [] });
    const texts = () => a.rows("messages").map((r) => r.text), edit = (id: string, text: string) => a.act(...press("live-hub-pro", "m_ed", msg(id, text)));
    await a.set("/ui/draft", "half typed"); await edit("m", "Tpyo"); await edit("n", "Secnd"); expect([texts(), a.at("/ui/draft")]).toEqual([["Tpyo", "Secnd"], "Secnd"]);
    await a.set("/ui/draft", "Second"); await a.act("send"); expect([texts(), a.at("/ui/edit"), a.at("/ui/draft"), a.native.some(([k]) => k === "notify")]).toEqual([["Tpyo", "Second"], "", "", false]);
    await a.set("/ui/draft", "New one"); await a.act("send"); expect(texts()).toEqual(["Tpyo", "Second", "New one"]);
    await edit("m", "Tpyo"); await a.act("open_room", { id: "g2" }); expect([a.at("/ui/edit"), a.at("/ui/draft")]).toEqual(["", ""]);
  });
});

describe("field-notebook", () => {
  it("changing an asset keeps its last check, its place and its next day; a new interval counts from the last check", async () => {
    const pump = { id: "p", code: "FN-A1", name: "Pump", kind: "Pump", site: "North", lat: 52.1, lng: 4.3, status: "OK", last: "2026-12-01", every: 30, next: "2026-12-31", notes: "" }, a = start("field-notebook", { assets: [pump] });
    await a.act("edit_asset", { id: "p" }); await a.set("/draft/asset/notes", "Oiled"); await a.act("save_asset");
    expect(a.rows("assets")).toMatchObject([{ ...pump, notes: "Oiled" }]);
    await a.act("edit_asset", { id: "p" }); await a.set("/draft/asset/every", 7); await a.act("save_asset");
    expect(a.rows("assets")).toMatchObject([{ last: "2026-12-01", next: "2026-12-08", lat: 52.1 }]);
  });
  it("a form started by mistake can go, with its answers", async () => {
    const a = start("field-notebook", { records: [{ id: "r", template: "t", ttitle: "Survey", asset: "", site: "", inspector: "", date: "2026-12-07", status: "Draft", located: false, lat: 0, lng: 0, score: 0, signature: "", notes: "" }], answers: [{ id: "x", record: "r", prompt: "?", type: "Number", value: "1", res: "", done: false }] });
    await a.act("del_record", { id: "r" }); expect([a.rows("records"), a.rows("answers")]).toEqual([[], []]);
  });
});

describe("media-studio", () => {
  const pic = (id: string, name: string, album: string) => ({ id, name, kind: "Photo", uri: "file:///a.png", thumb: "", album, caption: "", filter: "None", crop: "Original", start: 0, end: 0, dur: 0, fav: false, date: "2026-12-01", text: "" });
  it("an album of your own can be picked, All leads back, and every find can be opened", async () => {
    const a = answering("media-studio", { media: [pic("a", "Boat", "Trip"), pic("b", "Cake", "")] }, { mediaSearch: [{ id: "b", score: 2 }, { id: "a", score: 1 }], pickImage: "file:///n.png" });
    a.rt.write("/ui/an", "Garden"); await a.act("album_add");
    expect(a.data().view.albumOpts.map((o: { value: string }) => o.value)).toContain("Garden");
    a.rt.write("/ui/f", ["Garden"]); await a.act("add_photo"); expect(a.data().media[0].album).toBe("Garden");
    a.rt.write("/ui/f", [""]); expect(a.data().view.list).toHaveLength(3); await a.act("add_photo"); expect(a.data().media[0].album).toBe("Unsorted");
    a.rt.write("/ui/fq", "cake"); await a.act("find"); expect(a.data().ui.found.map((m: { name: string }) => m.name)).toEqual(["Cake", "Boat"]);
  });
});

describe("automations", () => {
  it("a rule can be changed and keeps being on, and a new one starts empty", async () => {
    const rule = { id: "r", name: "Morning", when: "time", detail: "08:00", cond: "", then: "Notify", perms: "Sends you a notification", enabled: true, runs: 4 }, a = start("automations", { rules: [rule], history: [] });
    await a.act("edit_rule", { id: "r" }); await a.set("/ui/draft/then", "Drink water"); await a.act("save_rule");
    expect(a.rows("rules")).toEqual([{ ...rule, then: "Drink water" }]);
    await a.act("run_now", a.rows("rules")[0]); expect(a.native.find(([k]) => k === "notify")![1]).toMatchObject({ body: "Drink water" });
    await a.act("new_rule"); await a.set("/ui/draft/name", "Two"); await a.act("save_rule"); expect(a.rows("rules").map((r) => [r.name, r.enabled])).toEqual([["Two", false], ["Morning", true]]);
  });
});

describe("party-game", () => {
  const q = (n: number) => ({ id: String(n), n, q: `Q${n}`, a: "A", b: "B", c: "C", d: "D" });
  it("every question gets its turn, also your own, after one was deleted and in a long party", async () => {
    const a = start("party-game", { prompts: [q(1), q(2), q(3)], rooms: [{ id: "g", code: "g", name: "Us", seed: 2 }], moves: [] });
    await a.act("delPrompt", { id: "2" }); await a.set("/draft/q", "Mine"); await a.act("savePrompt"); expect(a.rows("prompts")).toHaveLength(2);
    await a.set("/draft/a", "Yes"); await a.set("/draft/b", "No"); await a.act("savePrompt"); await a.act("open", { id: "g" }); await a.set("/ui/me", "Ann");
    const seen: unknown[] = [];
    for (let i = 0; i < 7; i++) { seen.push(a.at("/view/prompt/q")); await a.act("pick", { opt: 0 }); await a.act("reveal"); await a.act("next"); }
    expect(seen).toEqual(["Q3", "Mine", "Q1", "Q3", "Mine", "Q1", "Q3"]);
  });
  it("a question shows its answers, and only those it has", async () => {
    const a = start("party-game", { prompts: [{ ...q(1), d: "" }], rooms: [{ id: "g", code: "g", name: "Us", seed: 0 }], moves: [] });
    await a.act("open", { id: "g" });
    expect(["o0", "o1", "o2", "o3"].map((o) => a.at(`/view/${o}`))).toEqual(["A", "B", "C", ""]); // each answer's button is there while this has words
  });
  it("the results file has the points", async () => {
    const a = start("party-game", { moves: [{ id: "m", room: "g", type: "score", round: 0, who: "Ann", opt: 0, pts: 3 }] });
    await a.act("share"); expect(a.native.find(([k]) => k === "shareFile")![1]).toMatchObject({ text: "who,points\nAnn,3" });
  });
});

describe("care-circle", () => {
  const dose = (o: object) => ({ id: "t", person: "Grandma", task: "Tablet", type: "Medication", who: "Asha", due: "2026-12-07", done: false, notes: "", photo: "", every: "day", ...o });
  const list = (a: { rows: (l: string) => Record<string, unknown>[] }) => a.rows("care items").map((r) => [r.due, r.done]);
  it("what comes back every day is there again tomorrow after the tick, and gone again when the tick is taken back", async () => {
    const a = start("care-circle", { "care items": [dose({})] });
    await a.act("toggle", { id: "t", v: false }); expect(list(a)).toEqual(expect.arrayContaining([["2026-12-07", true], ["2026-12-08", false]])); expect(a.rows("care items")).toHaveLength(2);
    expect([a.at("/view/s/now"), a.at("/view/s/did")]).toEqual([0, 1]);
    await a.act("toggle", { id: "t", v: true }); expect(list(a)).toEqual([["2026-12-07", false]]);
  });
  it("a late one comes back after today, not in the past, and one without a repeat stays done", async () => {
    const a = start("care-circle", { "care items": [dose({ due: "2026-12-01" }), dose({ id: "u", every: "" })] });
    await a.act("toggle", { id: "t", v: false }); await a.act("toggle", { id: "u", v: false });
    expect(a.rows("care items").filter((r) => !r.done).map((r) => r.due)).toEqual(["2026-12-08"]);
  });
  it("entries from before still show, open ones by day and done ones apart, and the shared text says what to do", async () => {
    const { every: _, ...old } = dose({ due: "2026-12-09" }), a = start("care-circle", { "care items": [old, { ...old, id: "o", task: "Call", due: "", done: true }] });
    expect([a.at("/view/list/0/task"), a.at("/view/doneList/0/task")]).toEqual(["Tablet", "Call"]);
    await a.act("share"); expect(String(a.native.find(([k]) => k === "share")![1])).toContain("Tablet (Grandma), Wed, Dec 9: Asha");
  });
  it("every month on the 31st stays the 31st after a short month, and its reminder is kept", async () => {
    day("2027-01-31"); const a = start("care-circle", { "care items": [dose({ due: "2027-01-31", every: "month", remind: true })] }), next = () => a.rows("care items").find((r) => !r.done)!;
    await a.act("toggle", { id: "t", v: false }); expect(next()).toMatchObject({ due: "2027-02-28", remind: true });
    day("2027-02-28"); await a.act("toggle", { id: next().id, v: false }); expect(next()).toMatchObject({ due: "2027-03-31", remind: true });
  });
  it("a monthly date changed by hand counts from the new day", async () => {
    day("2027-02-15"); const a = start("care-circle", { "care items": [dose({ due: "2027-02-15", every: "month", anchor: "2027-01-31" })] });
    await a.act("toggle", { id: "t", v: false }); expect(a.rows("care items").find((r) => !r.done)).toMatchObject({ due: "2027-03-15" });
  });
});

describe("agents-studio", () => {
  it("a new agent is off until the person ticks it; the history has the newest run first", async () => {
    const a = answering("agents-studio", { agents: [] }, { agent: [{ agent: "A", at: 1, text: "old" }, { agent: "A", at: 2, text: "new" }] });
    await a.act("new"); a.rt.write("/draft/name", "Digest"); await a.act("save"); expect(a.data().agents).toMatchObject([{ name: "Digest", on: false, calls: 5, every: "Daily" }]);
    await a.act("toggle", { id: a.data().agents[0].id, v: false }); expect(a.data().agents[0].on).toBe(true);
    await a.act("refresh"); expect(a.data().view.runs.map((r: { text: string }) => r.text)).toEqual(["new", "old"]);
  });
});

describe("workflows", () => {
  it("the form asks only for what the chosen start and step need", async () => {
    const a = start("workflows", { flows: [] }), c = (id: string) => shipped("workflows").messages.flatMap((m) => ("createSurface" in m ? m.createSurface.components : [])).find((x) => (x as { id?: string } | undefined)?.id === id) as unknown as { visible: { args: { a?: object; b?: string } } };
    expect([c("time_row").visible.args.b, c("net_pick").visible.args.b, c("watch").visible.args.b]).toEqual(["time", "network", "connector"]);
    await a.act("new"); await a.act("pickThen", { value: "notify", label: "Notify me" }); expect([a.at("/view/hasStep"), a.at("/view/fields")]).toEqual([true, false]);
  });
});

describe("fitness", () => {
  const lift = (id: string, name: string, kg: number, date = "2026-12-07") => ({ id, name, date, kg, reps: 5, sets: 1, muscle: "Legs", rpe: 7, e1rm: kg, vol: kg * 5, warm: false });
  it("a template saved after a workout opens with that workout's exercises", async () => {
    const a = start("fitness", { lifts: [lift("a", "Back squat", 80), lift("b", "Back squat", 80), lift("c", "Bench press", 60, "2026-12-01")] });
    await a.set("/sx/tpl/name", "Mondays"); await a.act("sx_tpl_save"); const made = a.rows("routines").find((r) => r.name === "Mondays")!;
    await a.act("start_routine", made); expect((a.at("/view/wk") as { name: string }[]).map((x) => x.name)).toEqual(["Back squat"]);
  });
  it("the watch page repeats the last set, and says so when there is none", async () => {
    const a = start("fitness", { lifts: [lift("a", "Back squat", 82.5)] });
    await a.act("sx_w_set"); expect(a.rows("lifts")).toHaveLength(2); expect(a.rows("lifts")[0]).toMatchObject({ name: "Back squat", kg: 82.5, reps: 5, vol: 412.5 });
  });
  it("a corrected or deleted run corrects the week's minutes", async () => {
    const a = start("fitness", { runs: [], sessions: [] });
    await a.act("run_new"); await a.set("/run_draft/km", 5); await a.set("/run_draft/mins", 300); await a.act("run_save"); expect(a.at("/hub/mins")).toBe(300);
    await a.act("run_edit", { id: a.rows("runs")[0].id }); await a.set("/run_draft/mins", 30); await a.act("run_save"); expect(a.at("/hub/mins")).toBe(30);
    await a.act("run_edit", { id: a.rows("runs")[0].id }); await a.act("run_remove"); expect([a.at("/hub/mins"), a.rows("sessions")]).toEqual([0, []]);
  });
  it("a workout from Health lands on its day, once", async () => {
    const a = start("fitness", { sessions: [] }), w = { kind: "cycling", mins: 40, date: "2026-12-06T09:00:00.000" };
    await a.act("sx_hw_add", w); await a.act("sx_hw_add", w); expect(a.rows("sessions")).toMatchObject([{ date: "2026-12-06", mins: 40 }]); expect(a.rows("sessions")).toHaveLength(1);
  });
  it("Post my week counts this week", async () => {
    const a = start("fitness", { rank: [{ id: "me", name: "You", pts: 0, me: true, week: "2026-11-30" }], lifts: [lift("a", "Back squat", 100), lift("b", "Back squat", 100, "2026-11-02")] });
    await a.act("sx_post"); expect(a.rows("rank")).toMatchObject([{ name: "You", pts: 50 }]);
  });
  it("deleting a run that another device already deleted leaves the other runs' sessions", async () => {
    const other = { id: "s", name: "Easy", date: "2026-12-06", mins: 30, kind: "Run", rounds: 0, rpe: 5, score: 5 };
    const a = start("fitness", { runs: [], sessions: [other] });
    await a.set("/ui/run/editing", "gone"); await a.act("run_remove"); expect(a.rows("sessions")).toEqual([other]);
  });
});

describe("kanban-sprint-board", () => {
  it("after a break the next sprint starts today, no days are left of the old one, and the board has your limit", async () => {
    const a = start("kanban-sprint-board", { cycle: { n: 3, ends: "2026-11-01", length: 14, wip: 3 }, cards: [] });
    expect(a.at("/view/s/daysLeft")).toBe(0); await a.set("/cycle/wip", 5); await a.act("cycle_next");
    expect([a.at("/cycle/n"), a.at("/cycle/ends"), a.at("/columns/1/wip")]).toEqual([4, "2026-12-21", 5]);
  });
});

describe("a name or code that may be there only once", () => {
  it.each([
    ["household-os", "members", "member", { name: "Asha", kid: false, points: 5 }, "name", { kid: true }],
    ["household-os", "rooms", "room", { name: "Kitchen", emoji: "🍳" }, "name", { emoji: "🔪" }],
    ["learning-lab", "students", "student", { name: "Asha" }, "name", {}],
    ["field-notebook", "assets", "asset", { name: "Pump", code: "FN-A001", status: "OK", every: 30, notes: "" }, "code", { notes: "leaks" }],
  ])("%s: one of the %s can be changed and saved; another one can't take it", async (app, list, kind, row, once, change) => {
    const a = start(app, { [list]: [{ id: "one", ...row }] }), value = (row as Record<string, unknown>)[once];
    await a.act(`edit_${kind}`, { id: "one" }); for (const [k, v] of Object.entries(change)) await a.set(`/draft/${kind}/${k}`, v); await a.act(`save_${kind}`);
    expect([a.rows(list), a.at(`/ui/editing/${kind}`)]).toMatchObject([[{ id: "one", ...row, ...change }], ""]);
    await a.act(`new_${kind}`); for (const [k, v] of Object.entries({ ...row, name: "Other", [once]: value })) await a.set(`/draft/${kind}/${k}`, v); await a.act(`save_${kind}`); expect(a.rows(list)).toHaveLength(1);
    await a.set(`/draft/${kind}/${once}`, "Else"); await a.act(`save_${kind}`); expect(a.rows(list)).toHaveLength(2);
    await a.act(`edit_${kind}`, { id: "one" }); await a.set(`/draft/${kind}/${once}`, "Else"); await a.act(`save_${kind}`); expect(a.rows(list).find((r) => r.id === "one")![once]).toBe(value);
  });
  it.each([
    ["client-jobs", { clients: [{ id: "c", name: "Nova", email: "n@nova.example", ref: "C-1" }] }, { client: "c", amount: 5 }, ["quote", "booked", "done", "paid"]],
    ["field-service", { customers: [{ id: "c", name: "Nova", address: "1 Road", ref: "C-1" }] }, { customer: "c", tech: "Sam", slot: "AM", minutes: 30 }, ["new", "scheduled", "onsite", "done", "invoiced"]],
  ])("%s: a job can be changed and saved in every state", async (app, people, more, states) => {
    for (const status of states) {
      const a = start(app, { ...people, jobs: [{ id: "j", title: "Fix", date: "2026-12-08", due: "2026-12-09", ...more, status }] });
      await a.act("editJob", { id: "j" }); await a.set("/draft/j/title", "Fix it"); await a.act("saveJob");
      expect([a.rows("jobs"), a.said.at(-1)]).toMatchObject([[{ id: "j", title: "Fix it", status }], "Job saved"]);
    }
  });
});
