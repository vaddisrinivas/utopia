// Fitness, the flagship that absorbs strength, HIIT, running, steps and yoga: its key flows driven through its own actions, and every absorbed
// app's lists and fields have a declared place in it. All data is made up.
import { compile } from "../scripts/lib/catalog";
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "fs";
import { AppRuntime } from "@utopia/runtime/runtime";
import { initialData, lint, shapeOf } from "@utopia/runtime/package";
import { loadTypes } from "@utopia/runtime/typefns";
import { parseV1 as parsePackage } from "./support/v1";

type Row = Record<string, unknown>;
const load = (id: string) => compile(JSON.parse(readFileSync(existsSync(`apps/${id}.utopia.json`) ? `apps/${id}.utopia.json` : `apps/retired/${id}.utopia.json`, "utf8")));
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = ymd(new Date());

function open() {
  const toasts: string[] = [];
  const rt = new AppRuntime(load("fitness"), undefined, { toast: (m) => toasts.push(m), native: async (k: string) => (k === "steps" ? 7000 : undefined) });
  const act = (name: string, context: Row = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
  const set = (path: string, to: unknown) => rt.run([{ set: path, to } as never], {});
  const v = (p: string) => p.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Row)?.[k], rt.data);
  const rows = (p: string) => v(p) as Row[];
  return { rt, toasts, act, set, v, rows };
}

describe("Fitness app", () => {
  it("passes the app linter and keeps its options under settings", () => {
    expect(lint(load("fitness"))).toEqual([]);
    const { v } = open();
    expect(Object.keys(v("settings") as Row).sort()).toEqual(["activeMinutes", "autoRest", "barKg", "hiitMinutes", "ivCool", "ivRec", "ivReps", "ivRun", "ivWarm", "liftDays", "quickRest", "quickRounds", "quickWork", "restSeconds", "runDays", "runMonthKm", "runWeekKm", "stepGoal", "voice", "yogaMinutes"]);
  });

  it("opens with real sample data in every mode", () => {
    const { rows, v } = open();
    const kinds = new Set(rows("sessions").map((s) => s.kind));
    expect([...kinds].sort()).toEqual(["HIIT", "Lifting", "Run", "Yoga"]);
    expect(rows("days").length).toBeGreaterThan(20);
    expect(rows("flows").length).toBeGreaterThan(3);
    expect(rows("runs").length).toBeGreaterThan(10);
    expect(rows("exercises").length).toBeGreaterThan(10);
    expect(v("view/top_stats")).toBeGreaterThan(2); // the best streak of the example, which comes and goes with its rows
  });

  it("logs a workout of any kind, moves the streak and tells the data channel", async () => {
    const { rt, act, set, v, rows, toasts } = open();
    const before = rows("sessions").length;
    await act("f_quick_new");
    expect(rt.current).toBe("quick");
    await set("/qdraft/name", "Evening ride");
    await set("/qdraft/kind", ["Cycle"]);
    await set("/qdraft/mins", 45);
    await act("f_quick_save");
    expect(rt.failures).toEqual([]);
    expect(rows("sessions")).toHaveLength(before + 1);
    expect(rows("sessions")[0]).toMatchObject({ name: "Evening ride", kind: "Cycle", mins: 45, date: today });
    expect(v("stats/last")).toBe(today);
    expect(v("stats/streak")).toBeGreaterThanOrEqual(1);
    expect(v("hub/mins")).toBeGreaterThanOrEqual(45);
    expect(toasts).toContain("Workout logged");
    expect(rt.current).toBe("home");
  });

  it("refuses a workout with no minutes", async () => {
    const { act, set, rows, toasts } = open();
    const before = rows("sessions").length;
    await act("f_quick_new");
    await set("/qdraft/mins", 0);
    await act("f_quick_save");
    expect(rows("sessions")).toHaveLength(before);
    expect(toasts).toContain("Add the minutes first");
  });

  it("steps: sync reads the counter, a day is updated rather than duplicated, the goal is celebrated", async () => {
    const { act, set, rows, toasts, v } = open();
    await act("steps_sync");
    expect(rows("days").filter((d) => d.date === today)).toHaveLength(1);
    expect(v("hub/stepsN")).toBe(7000);
    await set("/ui/steps/steps", 9500);
    await act("steps_save");
    const day = rows("days").filter((d) => d.date === today);
    expect(day).toHaveLength(1);
    expect(day[0].steps).toBe(9500);
    expect(toasts).toContain("🎉 Step goal reached");
    await act("steps_remove", { id: day[0].id });
    expect(rows("days").filter((d) => d.date === today)).toHaveLength(0);
  });

  it("yoga: a flow runs pose by pose, finishing logs a session and counts the run", async () => {
    const { rt, act, rows, v } = open();
    const before = rows("sessions").length, runs = Number(rows("flows").find((f) => f.id === "f1")!.runs);
    await act("yoga_start", { id: "f1" });
    expect(rt.current).toBe("yoga_run");
    expect(v("yoga_view/pose")).toBe("Mountain pose");
    for (let i = 0; i < 6; i++) await act("yoga_next");
    expect(v("ui/yoga/mode")).toBe("done");
    await act("yoga_finish");
    expect(rt.failures).toEqual([]);
    expect(rows("sessions")[0]).toMatchObject({ kind: "Yoga", name: "Morning wake-up", date: today });
    expect(rows("sessions")).toHaveLength(before + 1);
    expect(rows("flows").find((f) => f.id === "f1")!.runs).toBe(runs + 1);
    expect(rt.current).toBe("home");
  });

  it("yoga: a new flow can be saved, edited and deleted", async () => {
    const { rt, act, set, rows, toasts } = open();
    await act("yoga_new");
    await set("/yoga_draft/name", "Evening stretch");
    await act("yoga_save");
    expect(toasts).toContain("Add at least one pose");
    await set("/yoga_draft/p1", "Child's pose");
    await set("/yoga_draft/p2", "Cat and cow");
    await set("/yoga_draft/secs", 60);
    await act("yoga_save");
    const made = rows("flows").find((f) => f.name === "Evening stretch")!;
    expect(made).toMatchObject({ n: 2, min: 2, secs: 60 });
    await act("yoga_edit", { id: made.id, style: made.style, level: made.level });
    await set("/yoga_draft/p3", "Legs up the wall");
    await act("yoga_save");
    expect(rows("flows").find((f) => f.id === made.id)).toMatchObject({ n: 3, min: 3 });
    await act("yoga_edit", { id: made.id, style: made.style, level: made.level });
    await act("yoga_remove");
    expect(rows("flows").some((f) => f.id === made.id)).toBe(false);
    expect(rt.failures).toEqual([]);
  });

  it("a finished HIIT circuit and a saved run both land in the one activity feed", async () => {
    const { act, set, rows, v } = open();
    const n0 = rows("sessions").length;
    await act("hiit_start", { id: "c1" });
    await act("hiit_finish");
    expect(rows("sessions")[0]).toMatchObject({ kind: "HIIT", date: today });
    const r0 = rows("runs").length;
    await act("run_new");
    await set("/run_draft/km", 8);
    await set("/run_draft/mins", 44);
    await act("run_save");
    expect(rows("runs")).toHaveLength(r0 + 1);
    expect(rows("sessions")).toHaveLength(n0 + 2);
    expect(rows("sessions")[0]).toMatchObject({ kind: "Run", mins: 44, score: 8 });
    expect(v("hub/runs")).toBeGreaterThanOrEqual(1);
  });

  it("a strength workout logs a set and finishes into the feed", async () => {
    const { act, rows } = open();
    await act("start_free");
    await act("log_set", { id: "x1" });
    expect(rows("lifts")[0]).toMatchObject({ name: "Back squat", date: today });
    const n = rows("sessions").length;
    await act("finish");
    expect(rows("sessions")).toHaveLength(n + 1);
    expect(rows("sessions")[0]).toMatchObject({ kind: "Lifting", date: today });
  });

  it("the home widget points at numbers that exist", () => {
    const { v } = open();
    for (const w of load("fitness").utopia.widget ?? []) {
      expect(typeof v(w.value as string), w.value as string).toBe("number");
      if (w.of) expect(typeof v(w.of as string)).toBe("number");
    }
  });
});

// Every near-copy this app absorbs: each of its lists and fields has a declared place here. (`kind` defaults for the yoga, dance and walking sources are not said by a map.)
const ABSORBED: Record<string, Record<string, { to: string; fields?: Record<string, string> }>> = {
  "gym-lift-log": { lifts: { to: "lifts" }, exercises: { to: "exercises", fields: { ssn: "sso" } }, routines: { to: "routines" }, programs: { to: "programs" }, sessions: { to: "sessions" }, body: { to: "body" } },
  "hiit-circuits": { circuits: { to: "circuits" }, moves: { to: "moves" }, lifts: { to: "hiit_lifts" }, sessions: { to: "sessions" }, programs: { to: "hiit_programs" }, plan: { to: "plan" }, body: { to: "body" } },
  "run-pace-log": { runs: { to: "runs" }, records: { to: "records" } },
  "gym-lifts": { lifts: { to: "lifts", fields: { lift: "name" } } },
  "gym-pr-wall": { records: { to: "exercises", fields: { kg: "pr", date: "prdate", type: "tags" } } },
  "gym-rest-timer-sets": { sets: { to: "exercises" } },
  "gym-routine-builder": { exercises: { to: "exercises" } },
  "gym-split-planner": { days: { to: "sessions", fields: { focus: "note" } } },
  "gym-body-comp": { "weigh-ins": { to: "body", fields: { kg: "weight", name: "note" } } },
  "streak-gym-days": { workouts: { to: "sessions", fields: { workout: "name" } } },
  "morning-run": { runs: { to: "runs", fields: { route: "name" } } },
  "step-daily-count": { days: { to: "days", fields: { name: "note", goal: "hit" } } },
  "step-goal": { days: { to: "days" } },
  "yoga-flows": { flows: { to: "flows" } },
  "yoga-pose-library": { poses: { to: "poses", fields: { notes: "note" } } },
  "yoga-sequence-builder": { sequences: { to: "flows", fields: { mins: "min", focus: "style", notes: "note" } } },
  "yoga-session-log": { sessions: { to: "sessions", fields: { style: "note" } } },
  "yoga-daily-practice": { days: { to: "sessions", fields: { name: "name" } } },
  "dance-workouts": { sessions: { to: "sessions", fields: { min: "mins", style: "note" } } },
  "fit-active-minutes": { sessions: { to: "sessions" } },
  "fit-calorie-burn": { activities: { to: "sessions", fields: { effort: "note" } } },
  "fit-workout-streak": { workouts: { to: "sessions", fields: { type: "kind" } } },
};

/** What an app keeps only to add up taps from two devices, not something a person fills in: the taps wait in a list and a typed count in a mark on the row,
 *  and `shown` is where the app has added them up. Named here one by one; any other new list or field needs a place. */
const COUNTING: Record<string, { lists: string[]; fields: string[]; shown: string }> = { "fit-active-minutes": { lists: ["tally"], fields: ["counted"], shown: "/view/counted" } };
const without = (names: string[], skip: string[] = []) => names.filter((x) => !skip.includes(x)).sort();
/** Where a field of an absorbed list goes. */
const placeOf = (id: string, l: string, f: string, declared: string[]) => ABSORBED[id][l].fields?.[f] ?? declared.find((d) => d.toLowerCase() === f.toLowerCase()) ?? f;

describe("every absorbed app's data has a place in Fitness", () => {
  const fit = parsePackage(load("fitness"));
  /** The lists and fields of `old` that have no place in Fitness, and declared lists it no longer has. */
  const homeless = (id: string, old: ReturnType<typeof parsePackage>): string[] => {
    const data = initialData(old) as Row, want = ABSORBED[id], marks = COUNTING[id];
    const lists = without([...new Set([...Object.keys(data).filter((k) => Array.isArray(data[k]) || shapeOf(old, k)), ...Object.keys(old.utopia.lists ?? {})])], marks?.lists); // also a list that is only declared, with no rows to start from
    return [...lists.filter((l) => !want[l]), ...Object.keys(want).filter((l) => !lists.includes(l)).map((l) => `${l} (gone)`), ...lists.filter((l) => want[l]).flatMap((l) => {
      const declared = Object.keys(shapeOf(fit, want[l].to) ?? {});
      return without(Object.keys(shapeOf(old, l) ?? {}), marks?.fields).filter((f) => !declared.includes(placeOf(id, l, f, declared))).map((f) => `${l}.${f}`);
    })];
  };
  it.each(Object.keys(ABSORBED))("%s", (id) => expect(homeless(id, parsePackage(load(id)))).toEqual([]));

  it("a new list or field without a place is named, also in an app with counting marks", () => {
    const file = JSON.parse(readFileSync("apps/fit-active-minutes.utopia.json", "utf8")), lists = file.utopia.data.schema.properties;
    lists.sessions.items.properties.place = { type: "string" };
    lists.friends = { type: "array", items: { type: "object", properties: { name: { type: "string" } } } };
    expect(homeless("fit-active-minutes", parsePackage(compile(file)))).toEqual(["friends", "sessions.place"]);
  });

  it("Active Minutes: the minutes a person sees, taps and a typed count included, are the ones Fitness would hold", async () => {
    const id = "fit-active-minutes", old = load(id), want = ABSORBED[id].sessions, marks = COUNTING[id];
    await loadTypes(old);
    const rt = new AppRuntime(old, { sessions: [{ id: "a", name: "Walk", date: today, mins: 30 }, { id: "b", name: "Bike", date: today, mins: 20 }] } as never, { toast: () => undefined, native: async () => undefined });
    const act = (name: string, context: Row = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
    const at = (d: unknown, p: string) => p.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Row)?.[k], d) as Row[];
    for (let i = 0; i < 3; i++) await act("bump", { id: "a" });
    await act("edit", { id: "b" }); await rt.run([{ set: "/draft/mins", to: 45 } as never], {}); await act("save");
    await act("bump", { id: "b" });
    expect(at(rt.data, "/sessions").map((r) => r.mins)).toEqual([30, 20]); // the stored number stands still: whoever takes the list as it lies loses the taps
    const seen = at(rt.data, "/view/list"), mins = Object.fromEntries(seen.map((r) => [r.id, r.mins]));
    expect(mins).toEqual({ a: 33, b: 46 });
    const declared = Object.keys(shapeOf(fit, want.to) ?? {}), filled = without(Object.keys(shapeOf(old, "sessions") ?? {}), marks.fields);
    const moved = at(rt.data, marks.shown).map((r) => Object.fromEntries([["id", r.id], ...filled.map((f) => [placeOf(id, "sessions", f, declared), r[f]])]) as Row);
    const there = new AppRuntime(load("fitness"), { ...initialData(fit), [want.to]: moved } as never, { toast: () => undefined, native: async () => undefined });
    expect(Object.fromEntries(at(there.data, want.to).map((r) => [r.id, r.mins]))).toEqual(mins);
    expect(at(there.data, want.to).map((r) => [r.name, r.date])).toEqual([["Walk", today], ["Bike", today]]);
    const trend = JSON.stringify(at(there.data, "/hub/trend")); expect(trend).toContain("79"); // what Fitness draws from them
  });
});
