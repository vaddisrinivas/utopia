// Fitness, the flagship that absorbs strength, HIIT, running, steps and yoga: its key flows driven through its own actions, and every absorbed
// app's data carried into it through the merge plan (consolidate.ts) with nothing dropped. All data is made up.
import { compile } from "../scripts/lib/catalog";
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "fs";
import { AppRuntime } from "../packages/runtime/runtime";
import { initialData, lint, type UtopiaPackage } from "../packages/runtime/package";
import { parseV1 as parsePackage } from "./support/v1";
import { mergeData, planMerge } from "../packages/ai/consolidate";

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
    expect(v("stats/best")).toBeGreaterThan(2);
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
    await set("/steps_ui/steps", 9500);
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
    expect(v("yoga_ui/mode")).toBe("done");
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

// Every near-copy this app absorbs: its lists and fields go to a list here, nothing left over. The map is the alias entry each one needs at merge time
// (`kind` defaults for the yoga, dance and walking sources are the one thing the merge plan has no way to say).
const ABSORBED: Record<string, Record<string, { to: string; fields?: Record<string, string> }>> = {
  "gym-lift-log": { lifts: { to: "lifts" }, exercises: { to: "exercises", fields: { ssn: "sso" } }, routines: { to: "routines" }, programs: { to: "programs" }, sessions: { to: "sessions" }, body: { to: "body" } },
  "hiit-circuits": { circuits: { to: "circuits" }, moves: { to: "moves" }, lifts: { to: "hiit_lifts" }, sessions: { to: "sessions" }, programs: { to: "hiit_programs" }, plan: { to: "plan" }, body: { to: "body" } },
  "run-pace-log": { runs: { to: "runs" } },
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

describe("every absorbed app's data opens in Fitness", () => {
  const full = load("fitness"); // a Fitness that has not been used yet: its lists and screens, no rows
  const fit = parsePackage({ ...full, messages: (full.messages as any[]).map((m, i) => i ? m : { ...m, createSurface: { ...m.createSurface, dataModel: Object.fromEntries(Object.entries(m.createSurface.dataModel ?? {}).map(([k, x]) => [k, Array.isArray(x) ? [] : x])) } }) });
  const fresh = () => initialData(fit) as Row;
  it.each(Object.keys(ABSORBED))("%s", (id) => {
    const old = parsePackage(load(id)), oldData = initialData(old) as Row, want = ABSORBED[id];
    const plan = planMerge(fit, old, oldData);
    for (const l of plan.lists) {
      const m = want[l.from];
      expect(m, `${id}: a map for list ${l.from}`).toBeDefined();
      l.to = m.to;
      for (const f of l.fields) f.to = m.fields?.[f.from] ?? f.from;
    }
    expect(Object.keys(want).sort()).toEqual(plan.lists.map((l) => l.from).sort());
    const got = mergeData(plan, fresh(), oldData);
    expect(got.dropped, `${id}: fields dropped`).toEqual([]);
    for (const l of plan.lists) {
      const old = (oldData[l.from] as Row[]) ?? [];
      const into = (got.data[l.to] as Row[]).filter((r) => old.some((o) => o.id === r.id));
      expect(into.length, `${id}.${l.from} rows carried into ${l.to}`).toBeGreaterThanOrEqual(Math.min(old.length, (got.data[l.to] as Row[]).length));
      expect((got.data[l.to] as Row[]).length, `${id}.${l.from}`).toBeGreaterThanOrEqual(old.length);
    }
    const bad = plan.lists.flatMap((l) => l.fields.filter((f) => f.to && !(f.to in (fit.utopia.lists?.[l.to] ?? {}))).map((f) => `${l.from}.${f.from} -> ${l.to}.${f.to}`));
    expect(bad, `${id}: every field lands on a declared field`).toEqual([]);
  });
});
