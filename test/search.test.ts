// The cross-app index (packages/runtime/search.ts): every allowed app's list items, grouped by app, and the OS payload.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "../packages/runtime/package";

vi.mock("react-native", () => ({ Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("../packages/device/device");
const { buildIndex, groupByApp, indexApp, osItems, searchIndex, itemUrl } = await import("../packages/runtime/search");

const app = (f: string): UtopiaPackage => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
let habits: UtopiaPackage;
beforeEach(() => {
  store.clear();
  habits = app("habits");
  library.install(habits);
  library.grant("habits");
});

describe("indexApp", () => {
  it("turns each list item into an entry with a title, fields, a deep link and searchable text", () => {
    const items = indexApp(habits, { habits: [{ id: "a", name: "Morning run", streak: 4 }, { id: "b", name: "Read" }] });
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ appId: "habits", appName: habits.name, key: "habits", id: "a", title: "Morning run" });
    expect(items[0].fields).toContainEqual({ label: "Streak", value: "4" });
    expect(items[0].url).toBe(itemUrl("habits", "a"));
    expect(items[0].hay).toContain("morning run");
  });
  it("skips ui/draft lists, $ keys and non-list values", () => {
    const items = indexApp(habits, { draft: [{ name: "x" }], view: [{ name: "y" }], $apps: [{ name: "z" }], count: 3, habits: [{ id: "a", name: "keep" }] });
    expect(items.map((i) => i.title)).toEqual(["keep"]);
  });
  it("synthesizes an id when an item has none", () => {
    const items = indexApp(habits, { habits: [{ name: "no id here" }] });
    expect(items[0].id).toBe("habits:0");
  });
  it("falls back to a type/key title when an item has no text field", () => {
    const items = indexApp(habits, { habits: [{ id: "a", streak: 2 }] });
    expect(items[0].title).toBe("Habits item");
  });
});

describe("buildIndex", () => {
  it("never holds a locked app's items, open or not (nor hands them to the OS)", () => {
    library.save("habits", { habits: [{ id: "a", name: "run" }] });
    store.set("utopia:locks", JSON.stringify({ habits: {} }));
    expect(buildIndex([habits])).toEqual([]);
    expect(osItems(buildIndex([habits]))).toEqual([]);
  });
  it("reads only apps you allowed", () => {
    library.save("habits", { habits: [{ id: "a", name: "run" }] });
    expect(buildIndex([habits])).toHaveLength(1);
    library.revoke("habits");
    expect(buildIndex([habits])).toHaveLength(0);
  });
});

describe("searchIndex", () => {
  const index = () => indexApp(habits, { habits: [{ id: "a", name: "Morning run" }, { id: "b", name: "Evening run club" }, { id: "c", name: "Read a book about running" }] });
  it("matches case- and accent-blind, across title and fields", () => {
    const i = indexApp(habits, { habits: [{ id: "a", name: "Café", note: "au LAIT" }] });
    expect(searchIndex(i, "cafe").map((x) => x.id)).toEqual(["a"]);
    expect(searchIndex(i, "lait").map((x) => x.id)).toEqual(["a"]);
  });
  it("ranks a title-prefix above a title match above a body match", () => {
    const i = index();
    expect(searchIndex(i, "run").map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
  it("finds a near-miss spelling and a partial word (typo tolerance, prefix)", () => {
    const i = indexApp(habits, { habits: [{ id: "g", name: "Groceries" }, { id: "p", name: "Pay rent" }] });
    expect(searchIndex(i, "grocries").map((x) => x.id)).toEqual(["g"]);
    expect(searchIndex(i, "gro").map((x) => x.id)).toEqual(["g"]);
    expect(searchIndex(i, "rentt").map((x) => x.id)).toEqual(["p"]);
  });
  it("keeps mid-word substring hits and ranks title hits above body hits", () => {
    const i = indexApp(habits, { habits: [{ id: "a", name: "Morning run" }, { id: "b", name: "Evening", note: "go running" }, { id: "c", name: "Walk" }] });
    expect(searchIndex(i, "ning").map((x) => x.id)).toEqual(["a", "b"]);
    expect(searchIndex(i, "run").map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("returns nothing for a blank query and caps at max", () => {
    expect(searchIndex(index(), "   ")).toEqual([]);
    const many = indexApp(habits, { habits: Array.from({ length: 10 }, (_, n) => ({ id: `h${n}`, name: `run ${n}` })) });
    expect(searchIndex(many, "run", 3)).toHaveLength(3);
  });
});

describe("groupByApp", () => {
  it("groups hits under their app, in first-seen order", () => {
    const other = app("habits"); // a second app id, reusing the fixture shape
    (other.utopia as { id: string }).id = "other";
    other.name = "Other";
    library.install(other);
    library.grant("other");
    const hits = [...indexApp(other, { habits: [{ id: "x", name: "run" }] }), ...indexApp(habits, { habits: [{ id: "a", name: "run" }] })];
    const groups = groupByApp(hits, [habits, other]);
    expect(groups.map((g) => g.app.utopia.id)).toEqual(["other", "habits"]);
    expect(groups[0].items).toHaveLength(1);
  });
});

describe("osItems", () => {
  it("flattens the index into OS-searchable items with a composite id, subtitle and keywords", () => {
    const i = indexApp(habits, { habits: [{ id: "a", name: "Morning run", streak: 4 }] });
    const [os] = osItems(i);
    expect(os).toMatchObject({ id: "habits/a", app: "habits", title: "Morning run", url: itemUrl("habits", "a") });
    expect(os.subtitle).toContain("4");
    expect(os.keywords).toContain(habits.name);
  });
});
