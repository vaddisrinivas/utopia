// @no-shell
// ADR 0077 §5 (R6) acceptance: seed rows are demo data. A fresh install opens empty; asked for, the seed rows come tagged; sample rows are tagged; start fresh deletes only tagged rows; an existing install's untouched seed rows get tagged and edited rows never do.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { autoTrack, clear, demoCount, isEmpty, prepare, removable, restoreDemo, seedLists, startData, TAGGED, withoutDemo, withSample } from "@utopia/runtime/demoData";
import { AppRuntime } from "@utopia/runtime/runtime";
import { initialData, parsePackage } from "@utopia/runtime/package";
import { keptFiles } from "../scripts/lib/catalog";

const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const seed = seedLists(habits).habits;

describe("demo data", () => {
  it("a fresh install opens empty; examples come when asked for, every one tagged demo", () => {
    expect(prepare(habits, undefined)!.habits).toEqual([]);
    const d = withSample(habits, undefined);
    expect((d.habits as { id: string; $demo?: boolean }[]).map((r) => r.id)).toEqual(seed.map((r) => r.id));
    expect((d.habits as { $demo?: boolean }[]).every((r) => r.$demo === true)).toBe(true);
    expect(d[TAGGED]).toBe(true);
    expect(isEmpty(habits, d)).toBe(false);
    expect((new AppRuntime(habits, d).data.habits as unknown[]).length).toBe(seed.length);
  });
  it("every starter app opens empty, and its examples are still told apart once the app holds them", () => {
    const wrong = keptFiles().filter((f) => {
      const p = parsePackage(JSON.parse(readFileSync(`apps/${f}`, "utf8")));
      if (!Object.keys(seedLists(p)).length) return false;
      const d = withSample(p, undefined);
      return !isEmpty(p, prepare(p, undefined)!) || demoCount(startData(p)) !== 0 || removable(p, new AppRuntime(p, d).data as never) !== demoCount(d);
    });
    expect(wrong).toEqual([]);
  }, 600000);
  it("seeding keeps the person's rows: saved data (even a started-fresh empty list) is never refilled or overwritten", () => {
    const mine = { id: "mine", name: "Stretch", done: false, streak: 0 };
    const kept = prepare(habits, { habits: [mine], [TAGGED]: true } as never)!;
    expect(kept.habits).toEqual([mine]);
    expect(withSample(habits, kept).habits).toEqual([mine, ...seed.map((r) => ({ ...r, $demo: true }))]);
    expect(prepare(habits, { habits: [], [TAGGED]: true } as never)!.habits).toEqual([]);
    expect((prepare(habits, { habits: [mine], log: [] } as never)!.habits as unknown[])).toContainEqual(mine);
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
  it("a sample row whose person changed, by a word or a tick, is theirs", async () => {
    const act = { ...habits, utopia: { ...habits.utopia, actions: { rename: [{ patch: "/habits", id: seed[0].id, with: { name: "My own" } }], tick: [{ patch: "/habits", id: seed[1].id, with: { done: true, name: seed[1].name } }] } } } as never;
    const rt = new AppRuntime(act, withSample(habits, undefined));
    for (const name of ["rename", "tick"]) expect(await rt.onAction({ action: { name, context: {} } } as never)).toMatchObject({ status: "ok" });
    expect((withoutDemo(rt.data).habits as { name: string }[]).map((r) => r.name)).toEqual(["My own", seed[1].name]);
  });
  it("start fresh deletes only demo rows", () => {
    const loaded = withSample(habits, prepare(habits, undefined));
    const mine = { id: "mine", name: "Stretch", done: false, streak: 0 };
    const mixed = { ...loaded, habits: [...(loaded.habits as never[]), mine] };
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

// ADR 0089: only lists an app names in `sample` are demo data; any other list is real content and installs with its rows.
describe("sample marker", () => {
  const content = (sample?: string[]) => parsePackage({
    spec: "2", name: "Verses", description: "A reading app", utopia: { id: "verses", icon: "book", color: "#123456", category: "Education", ...(sample ? { data: { sample } } : {}) },
    messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", components: [{ id: "root", component: "Text", text: "hi" }], dataModel: { sections: [{ id: "a", title: "One" }, { id: "b", title: "Two" }], demo: [{ id: "d", title: "Sample" }] } } }],
  });
  it("an unmarked list installs with all its rows", () => {
    const p = content();
    expect(seedLists(p)).toEqual({});
    expect(prepare(p, undefined)).toBeUndefined();
    expect((startData(p) as { sections: unknown[] }).sections).toHaveLength(2);
  });
  it("a marked list installs with its rows tagged demo, the unmarked one keeps its rows, and sample data adds nothing twice", () => {
    const p = content(["demo"]);
    const d = startData(p);
    expect((d.sections as unknown[])).toHaveLength(2);
    expect(d.demo).toEqual([]);
    expect((withSample(p, d).demo as unknown[]).length).toBe(1);
  });
  it("utopia-check warns about a list with rows that no marker names", async () => {
    const { unmarkedLists } = await import("@utopia/runtime/package");
    expect(unmarkedLists(content(["demo", "sections"]))).toEqual([]);
    expect(unmarkedLists(content())).toHaveLength(2);
  });
  it("rows tagged as examples lose the tag once their list is the app's own content; the examples keep it", () => {
    const p = content(["demo"]), rows = (k: string) => (initialData(p)[k] as object[]).map((r) => ({ ...r, $demo: true }));
    const got = prepare(p, { demo: rows("demo"), sections: rows("sections"), [TAGGED]: true } as never)!;
    expect(got.sections).toEqual(initialData(p).sections);
    expect((got.demo as { $demo?: boolean }[]).every((r) => r.$demo)).toBe(true);
    expect(prepare(p, got)).toBe(got);
  });
  it("a list the app marks as real content (x-utopia-real) is there on a fresh start; people who have the app keep what they have", async () => {
    const { lint, rowLists } = await import("@utopia/runtime/package");
    const marked = (key: string, rows: object[], sample = ["demo"]) => { const p = content(sample); (p.utopia as Record<string, unknown>)["x-utopia-real"] = [key]; const s = (p.messages[0] as unknown as { createSurface: { dataModel: Record<string, unknown> } }).createSurface; s.dataModel = { demo: s.dataModel.demo, [key]: rows }; return p; };
    const p = marked("aisles", [{ id: "a", name: "Produce", at: "", kg: 0 }, { id: "b", name: "Bakery" }]);
    expect(rowLists(p)).toEqual([]); // spec-build marks only what is left as sample
    expect(lint(p).filter((x) => /real/.test(x))).toEqual([]);
    expect(startData(p).aisles).toHaveLength(2);
    for (const aisles of [[], [{ id: "b", name: "Bakery" }]]) expect((new AppRuntime(p, prepare(p, { aisles, [TAGGED]: true } as never)).data.aisles)).toEqual(aisles);
    expect(clear(p, withSample(p, undefined)).aisles).toHaveLength(2);
    const says = (q: ReturnType<typeof content>) => lint(q).filter((x) => /real/.test(x)).join();
    for (const row of [{ who: "Ana" }, { amount: 4 }, { note: "2026-12-01" }, { mail: "ana@example.com" }, { call: "+1 555 0101" }]) expect(says(marked("aisles", [{ id: "a", ...row }]))).toContain(`"${Object.keys(row)[0]}" reads as somebody's own entry`);
    expect(says(marked("people", [{ id: "a", name: "Ana" }]))).toContain("somebody's own entry");
    expect(says(marked("aisles", []))).toContain("no starting rows");
    expect(says(marked("aisles", [{ id: "a" }], ["demo", "aisles"]))).toContain("sample too");
    expect(says(content())).toContain("sections: this list is kept as real content"); // an unmarked list is told as before
  });
});
