// Examples (WALK-sample): an app starts empty, they come only when asked for, a changed one is yours, and nothing outside the app's screen counts them.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { clear, demoCount, prepare, removable, startData, withSample } from "@utopia/runtime/demoData";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), get length() { return store.size; }, key: (i: number) => [...store.keys()][i] ?? null } });
const { library } = await import("@utopia/device/device");
const { open } = await import("@utopia/sync/channel");

const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const reader: UtopiaPackage = { ...habits, name: "Reader", utopia: { ...habits.utopia, id: "reader", shares: [], permissions: [], schedule: [], uses: ["habits/habits"] } };
type Row = { id: string; name: string; done?: boolean; $demo?: true };
const rows = (d: unknown) => ((d as { habits?: Row[] }).habits ?? []);
const changed = () => { const d = withSample(habits, undefined), [a, b, ...rest] = rows(d); return { ...d, habits: [{ ...a, name: "Mine now" }, { ...b, done: !b.done }, ...rest, { id: "own", name: "Own" }] }; };
beforeEach(() => store.clear());

describe("examples", () => {
  it("an app starts with none; asking adds them, marked", () => {
    expect(rows(startData(habits))).toEqual([]);
    expect(rows(prepare(habits, undefined))).toEqual([]);
    expect(demoCount(withSample(habits, undefined))).toBe(2);
  });
  it("Clear removes only those still as shipped; a changed one stays and is yours", () => {
    const d = changed();
    expect(removable(habits, d)).toBe(demoCount(d) - 2);
    const left = rows(clear(habits, d));
    expect(left.map((r) => !!r.$demo)).toEqual([false, false, false]);
    expect(left.map((r) => r.id)).toEqual(["h1", "h2", "own"]);
  });
  it("saved by 2.8.7: opening deletes nothing and marks only an untouched seed row", () => {
    const seed = rows(withSample(habits, undefined)).map(({ $demo: _, ...r }) => r), old = { habits: [{ ...seed[0], name: "Mine" }, seed[1]] };
    expect(rows(prepare(habits, old)).map((r) => [r.name, !!r.$demo])).toEqual([["Mine", false], [seed[1].name, true]]);
  });
  it("another app reads yours, never the examples", () => {
    library.install(habits);
    library.install(reader);
    library.grant("reader");
    const d = withSample(habits, undefined), [a, ...rest] = rows(d);
    library.save("habits", { ...d, habits: [{ id: a.id, name: "Mine now" }, ...rest, { id: "own", name: "Own" }] });
    expect((open("reader").linked() as { habits: { habits: Row[] } }).habits.habits.map((r) => r.id)).toEqual(["h1", "own"]);
  });
});
