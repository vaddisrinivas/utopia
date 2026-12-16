// ADR 0077 §5 (R6) acceptance: seed rows are demo data. A fresh install is really empty; sample rows are tagged; start fresh deletes only tagged rows; an existing install's untouched seed rows get tagged and edited rows never do.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { autoTrack, demoCount, isEmpty, prepare, restoreDemo, seedLists, startData, TAGGED, withoutDemo, withSample } from "../packages/runtime/demoData";
import { AppRuntime } from "../packages/runtime/runtime";
import { parsePackage } from "../packages/runtime/package";

const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const seed = seedLists(habits).habits;

describe("demo data", () => {
  it("a fresh install is real-empty, and says it is", () => {
    const d = prepare(habits, undefined)!;
    expect(d.habits).toEqual([]);
    expect(d[TAGGED]).toBe(true);
    expect(isEmpty(habits, d)).toBe(true);
    expect(new AppRuntime(habits, d).data.habits).toEqual([]);
  });
  it("data saved with nothing in it counts as never used", () => {
    expect(prepare(habits, {} as never)!.habits).toEqual([]);
    expect(prepare(habits, { $version: 1 } as never)!.habits).toEqual([]);
  });
  it("sample data is the seed, every row tagged; loading twice adds nothing", () => {
    const d = withSample(habits, prepare(habits, undefined));
    expect((d.habits as { id: string; $demo?: boolean }[]).map((r) => r.id)).toEqual(seed.map((r) => r.id));
    expect((d.habits as { $demo?: boolean }[]).every((r) => r.$demo === true)).toBe(true);
    expect(withSample(habits, d).habits).toEqual(d.habits);
    expect(isEmpty(habits, d)).toBe(false);
  });
  it("start fresh deletes only demo rows", () => {
    const loaded = withSample(habits, prepare(habits, undefined));
    const mine = { id: "mine", name: "Stretch", done: false, streak: 0 };
    const mixed = { ...loaded, habits: [...(loaded.habits as never[]), mine] } as never;
    expect(demoCount(mixed)).toBe(seed.length);
    expect(withoutDemo(mixed).habits).toEqual([mine]);
    expect(demoCount(withoutDemo(mixed))).toBe(0);
  });
  it("a run on data without demo rows gets them back after", () => {
    const loaded = withSample(habits, undefined), run = { ...withoutDemo(loaded), habits: [{ id: "n", name: "New" }] };
    const back = restoreDemo(run, loaded).habits as { id: string }[];
    expect(back.map((r) => r.id).sort()).toEqual(["h1", "h2", "n"]);
  });
  it("migration: an existing install's untouched seed rows are tagged; an edited or added row never is", () => {
    const saved = { habits: [{ ...seed[0] }, { ...seed[1], name: "Read 30 pages" }, { id: "x", name: "Mine" }], log: [] };
    const d = prepare(habits, saved as never)!;
    const rows = d.habits as { id: string; $demo?: boolean }[];
    expect(rows.map((r) => !!r.$demo)).toEqual([true, false, false]);
    expect(d[TAGGED]).toBe(true);
    expect(prepare(habits, d)).toBe(d); // once
    expect(demoCount(withoutDemo(d))).toBe(0);
    expect((withoutDemo(d).habits as unknown[]).length).toBe(2);
  });
  it("an app with no seed rows is left alone", () => {
    const p = parsePackage({ spec: "2", name: "T", description: "", utopia: { id: "t" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { n: 1 }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
    expect(prepare(p, undefined)).toBeUndefined();
  });
  it("an app that ships no demo track gets one made from it", () => {
    const t = autoTrack(habits);
    expect(t.steps.some((s) => s.do === "open")).toBe(true);
    expect(t.steps.some((s) => s.do === "set" && s.path === "/habits")).toBe(true);
  });
  it("the starting data is a valid app start", () => {
    expect(() => new AppRuntime(habits, startData(habits))).not.toThrow();
  });
});
