// What home and the sidebar keep between redraws (E8): app files parsed once, widgets and Coming up kept until their inputs change.
// Every way an app or its data can change must show at once: install, update, remove, a save, Undo, sync, another tab, a new day.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JsonObject } from "@utopia/a2ui";
import { initialData, parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { comingUp, find, installed, widget, widgetSnapshot } = await import("@utopia/device/home");
const { removeApp } = await import("@utopia/device/undo");
const { AppRuntime } = await import("@utopia/runtime/runtime");

const load = (id: string): UtopiaPackage => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const ids = () => installed().map((a) => a.utopia.id);
const today = () => new Date().toLocaleDateString("en-CA");
/** The app's starting rows as the person's own: sample rows are never counted (ADR 0077). */
const asOwn = (p: UtopiaPackage) => ({ ...initialData(p), $demoTagged: true });
beforeEach(() => (store.clear(), ["notes", "money", "habits"].forEach((id) => library.install(load(id)))));
afterEach(() => vi.useRealTimers());

describe("installed apps", () => {
  it("parses each file once, and shows an update, a remove and an Undo at once", () => {
    const [a, b] = [installed(), installed()];
    expect(b).toEqual(library.all());
    b.forEach((p, i) => expect(p).toBe(a[i])); // the same objects: nothing parsed again
    const notes = load("notes");
    library.install({ ...notes, name: "Notes 2", utopia: { ...notes.utopia, icon: "🗒️", color: "#123456" } });
    const now = installed(), n = now.find((p) => p.utopia.id === "notes")!;
    expect([n.name, n.utopia.icon, n.utopia.color]).toEqual(["Notes 2", "🗒️", "#123456"]); // no stale icon after an update
    expect(now.find((p) => p.utopia.id === "money")).toBe(a.find((p) => p.utopia.id === "money"));
    const undo = removeApp("money");
    expect(ids()).not.toContain("money");
    undo();
    expect(ids()).toEqual(library.ids());
    expect(ids()).toContain("money");
  });

  it("sees what a sync or another tab wrote straight to storage", () => {
    installed();
    const habits = load("habits"), s = library.snapshot();
    library.apply({ ...s, order: s.order.filter((id) => id !== "notes"), apps: { ...s.apps, notes: undefined as never } }); // removed on another device
    expect(ids()).toEqual(library.ids());
    store.set("utopia:pkg:habits", JSON.stringify({ ...habits, name: "Habits (other tab)" }));
    expect(installed().find((p) => p.utopia.id === "habits")?.name).toBe("Habits (other tab)");
  });
});

describe("widgets", () => {
  it("are kept until the app's data changes, and recomputed each minute", () => {
    vi.useFakeTimers({ now: new Date(`${today()}T10:00:00`), toFake: ["Date"] });
    const money = installed().find((p) => p.utopia.id === "money")!;
    library.save("money", asOwn(money));
    const w = widget(money)!;
    expect(widget(money)).toBe(w);
    const spent = (library.data("money")!.expenses ?? []) as JsonObject[];
    library.save("money", { ...library.data("money"), expenses: [{ id: "x", amount: 1000, date: today(), category: "Food", note: "big" }, ...spent] });
    expect(widget(money)).not.toBe(w);
    expect(widget(money)!.stats[0].value).not.toBe(w.stats[0].value);
    const again = widget(money);
    vi.setSystemTime(Date.now() + 6e4);
    expect(widget(money)).not.toBe(again); // formulas read today() and now()
  });

  it("follow the data they read", () => {
    ["my-day", "food"].forEach((id) => library.install(load(id)));
    const day = installed().find((p) => p.utopia.id === "my-day")!, today = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    library.save("my-day", { ...asOwn(day), tasks: [] });
    const due = () => widget(day)!.stats.find((x) => x.label === "Due today");
    expect(due()).toMatchObject({ value: "0" });
    library.save("my-day", { ...asOwn(day), tasks: [{ id: "t1", title: "Stretch", due: today, done: false }] });
    expect(due()).toMatchObject({ value: "1" });
  });

  it("go to the phone's home-screen widget as plain props: the first 4 pinned apps, as widget() has them", () => {
    ["my-day", "food"].forEach((id) => library.install(load(id)));
    expect(widgetSnapshot().apps).toEqual([]); // nothing pinned
    ["notes", "money", "habits", "my-day", "food"].forEach((id) => library.pin(id)); // newest pin first
    const apps = installed(), s = widgetSnapshot(apps), want = library.pinned().flatMap((id) => widget(apps.find((p) => p.utopia.id === id)!) ?? []).slice(0, 4);
    expect(s.apps.map((a) => a.id)).toEqual(want.map((w) => w.app.utopia.id));
    s.apps.forEach((a, i) => {
      expect(a).toMatchObject({ name: want[i].app.name, url: `utopia://app/${a.id}` });
      expect(a.stats).toEqual(want[i].stats.map((x) => (x.pct === undefined ? { label: x.label, value: x.value } : x)));
    });
    expect(JSON.parse(JSON.stringify(s))).toEqual(s); // survives the trip to the widget as JSON
  });

  it("work out the same values as opening the app, without building its screens", () => {
    for (const p of ["notes", "money", "habits", "my-day"].map(load)) expect(AppRuntime.values(p, initialData(p))).toEqual(new AppRuntime(p, initialData(p)).data);
  });
});

describe("Coming up and Search", () => {
  it("name a row by its title, name or text, never by another row's id it holds first", () => {
    const d = today(), app = installed().find((p) => p.utopia.id === "notes")!;
    library.save("notes", { pages: [{ id: "p1", habit: "d546885d79f5bc9b", name: "Walk", updated: d }, { id: "p2", place: "Dentist", updated: d }] });
    expect(comingUp([app]).map((x) => x.text).sort()).toEqual(["Dentist", "Walk"]); // a row with no name says its first words, as before
  });
  it("see a save at once, and move with the day", () => {
    vi.useFakeTimers({ now: new Date(`${today()}T10:00:00`), toFake: ["Date"] });
    const apps = installed(), d = today(), up = () => comingUp(apps).filter((x) => x.app.utopia.id === "notes"); // other starters may have their own dates today
    library.save("notes", { pages: [] }); // the starting pages carry dates of their own
    expect(up()).toEqual([]);
    library.save("notes", { pages: [{ id: "p1", title: "Dentist", updated: d }] });
    expect(up().map((x) => x.text)).toEqual(["Dentist"]);
    library.save("notes", { pages: [{ id: "p1", title: "Dentist", updated: d, done: true }] });
    expect(up()).toEqual([]);
    library.save("notes", { pages: [{ id: "p1", title: "Dentist", updated: d }] });
    vi.setSystemTime(Date.now() + 8 * 864e5);
    expect(up()).toEqual([]); // a week on, it's past
    library.grant("notes");
    expect(find("dentist", apps).hits).toHaveLength(1);
    library.save("notes", { pages: [{ id: "p1", title: "Doctor", updated: d }] });
    expect(find("dentist", apps).hits).toHaveLength(0);
    expect(find("doctor", apps).hits).toHaveLength(1);
  });
});

describe("widget units", () => {
  it("separates a word unit from its number and keeps a symbol unit tight", () => {
    const water = load("water-intake");
    library.install(water);
    library.save("water-intake", asOwn(water));
    const stats = widgetSnapshot([water], ["water-intake"]).apps[0].stats;
    expect(stats.find((s) => s.label === "Total Glasses")?.value).toMatch(/^\d+(\.\d)? glasses$/);
  });
});

describe("widget snapshot with several pins", () => {
  it("keeps every pinned app that has a widget, newest pin first", () => {
    const tasks = load("my-day"), water = load("water-intake");
    [tasks, water].forEach((a) => (library.install(a), library.grant(a.utopia.id)));
    const ids2 = widgetSnapshot([tasks, water], [water.utopia.id, tasks.utopia.id]).apps.map((a) => a.id);
    expect(ids2).toEqual(["water-intake", "my-day"]);
  });
});

describe("Coming up", () => {
  it("is about dates the person set, not the moment a row was added", () => {
    const app = { name: "Shelf", utopia: { v: 1, id: "shelf" }, messages: [] } as unknown as UtopiaPackage;
    library.install(app);
    const later = new Date(Date.now() + 2 * 864e5).toLocaleDateString("en-CA");
    library.save("shelf", { books: [
      { id: "a", at: new Date().toISOString(), title: "Just added" }, // the runtime stamps every new row (runtime.ts append)
      { id: "b", at: new Date().toISOString(), title: "Due back", due: later },
      { id: "c", at: later, title: "Planned" }, // an app's own `at` is still a date
    ] } as unknown as JsonObject);
    expect(comingUp([app]).map((s) => s.text).sort()).toEqual(["Due back", "Planned"]);
  });
  it("names a row by its title, or by the row it stands for; one known only by an id waits, and a tick is over", () => {
    const app = { name: "Walks", utopia: { v: 1, id: "walks" }, messages: [] } as unknown as UtopiaPackage, date = new Date(Date.now() + 864e5).toLocaleDateString("en-CA");
    library.install(app);
    library.save("walks", { habits: [{ id: "bf1eeea615d6daaa", icon: "walk", name: "Nine walk" }], log: [
      { id: "1", habit: "bf1eeea615d6daaa", date }, { id: "2", habit: "bf1eeea615d6daaa", date, name: "Long walk" }, { id: "3", habit: "0123456789abcdef", date }, { id: "4", habit: "bf1eeea615d6daaa", date, kind: "done" }, { id: "5", note: "Bring boots", date },
    ] } as unknown as JsonObject);
    expect(comingUp([app]).map((s) => s.text).sort()).toEqual(["Bring boots", "Long walk", "Nine walk"]);
  });
  it("a title or name that looks like an id is still what the person wrote", () => {
    const app = { name: "Buy", utopia: { v: 1, id: "buy" }, messages: [] } as unknown as UtopiaPackage, date = new Date(Date.now() + 864e5).toLocaleDateString("en-CA"), titles = ["5551234567", "iphone16pro", "python312"];
    library.install(app);
    library.save("buy", { things: titles.map((t, i) => ({ id: `t${i}`, date, [i ? "title" : "name"]: t })) } as unknown as JsonObject);
    expect(comingUp([app]).map((s) => s.text).sort()).toEqual(titles);
  });
});
