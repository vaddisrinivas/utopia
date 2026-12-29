// My Day, the flagship (ADR 0027 row 2): quick add in plain words, Today/Inbox/Upcoming, repeats, triage, the day plan, projects,
// and "nothing is lost": the data of the apps it replaces comes across once, never twice. The clock is fixed at Saturday 2026-12-12.
import { compile } from "../scripts/lib/catalog";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import { AppRuntime } from "@utopia/runtime/runtime";
import { lint, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check } from "./support/v1";
import { fakeDevice } from "./fakeDevice";

type Row = Record<string, unknown>;
const load = (id: string) => compile(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-12T10:30:00") }));
afterEach(() => vi.useRealTimers());

function open(linked: Row = {}) {
  const toasts: string[] = [], dev = fakeDevice(["calendar", "camera", "notify", "share"]);
  const rt = new AppRuntime(load("my-day"), undefined, { toast: (m) => toasts.push(m), native: dev.native, linked: () => linked as never });
  const v = <T = unknown>(p: string) => p.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Row)?.[k], rt.data) as T;
  const act = (name: string, context: Row = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
  const set = (path: string, to: unknown) => rt.run([{ set: path, to } as never], {});
  const task = (id: string) => (v<Row[]>("tasks")).find((t) => t.id === id)!;
  const add = async (text: string) => { set("/ui/quick", text); await act("quick"); return v<Row[]>("tasks").at(-1)!; };
  return { rt, toasts, calls: dev.calls, v, act, set, task, add };
}

describe("My Day: the file", () => {
  it("passes the checker and the linter with nothing to say", () => {
    expect(check(load("my-day"))).toEqual([]);
    expect(lint(load("my-day"), (id) => load(id))).toEqual([]);
  });

  it("keeps its id, so the data people already have is kept", () => expect(load("my-day").utopia.id).toBe("my-day"));

  it("starts with real sample data and every option has a default under settings", () => {
    const a = open();
    expect(a.v<Row[]>("tasks").length).toBeGreaterThan(30);
    expect(a.v("settings")).toMatchObject({ dailyGoal: 5, remind: true, remindAt: "09:00", digest: true, defaultList: "Personal", defaultMins: 30, workFrom: "09:00", workTo: "17:00", dayStart: 7, dayEnd: 22, showDone: true });
    expect(a.rt.failures).toEqual([]);
  });
});

describe("My Day: the views", () => {
  it("splits the sample into overdue, today, inbox, someday and the week ahead", () => {
    const a = open();
    expect(a.v("view/s")).toMatchObject({ overdue: 2, today: 7, inbox: 2, doneToday: 2, open: 19 });
    expect((a.v<Row[]>("view/someday")).map((t) => t.title)).toEqual(["Learn pottery", "Write a short zine"]);
    expect((a.v<Row[]>("view/weekShown")).map((d) => d.date)).toEqual(["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-19"]);
    expect((a.v<Row[]>("view/focus")).map((t) => t.title)).toEqual(["Call the plumber", "Write the quarterly plan"]);
  });

  it("keeps the habits, shopping and meals lines from the other apps", () => {
    const a = open({ habits: { habits: [{ id: "h1", name: "Stretch", done: false, streak: 3 }, { id: "h2", name: "Read", done: true, streak: 1 }] }, food: { shopping: [{ id: "s1", name: "Milk", done: false }], pantry: [{ id: "p1" }], meals: [] } });
    expect(a.v("view")).toMatchObject({ total: 2, done: 1, toBuy: 1, pantry: 1 });
  });

  it("shows today's meals only, and the habits still owed today: not one ticked yesterday, on hold or for other days", () => {
    const h = (id: string, more: Row) => ({ id, name: id, done: false, streak: 0, days: [], ...more });
    const a = open({
      habits: { habits: [h("owed", {}), h("ticked", { done: true, last: "2026-12-12" }), h("yesterday", { done: true, last: "2026-12-11" }), h("paused", { paused: true }), h("weekdays", { days: ["mon", "fri"] }), h("saturday", { days: ["sat"] })] },
      food: { shopping: [], pantry: [], meals: [{ id: "a", date: "2026-12-12", slot: "Dinner", slotn: 3, name: "Tacos" }, { id: "b", date: "2026-12-12", slot: "Breakfast", slotn: 1, name: "Oats" }, { id: "c", date: "2026-12-11", slot: "Dinner", slotn: 3, name: "Curry" }] },
    });
    expect((a.v<Row[]>("view/left")).map((r) => r.id)).toEqual(["owed", "yesterday", "saturday"]);
    expect(a.v("view")).toMatchObject({ total: 4, done: 1 });
    expect((a.v<Row[]>("view/meals")).map((r) => r.name)).toEqual(["Oats", "Tacos"]);
  });

  it("a repeating task ticked by mistake goes back to the day it was on, with no second copy", async () => {
    const a = open(), n = a.v<Row[]>("tasks").length;
    await a.set("/tasks", [{ id: "r", title: "Bins", list: "Home", due: "2026-12-12", time: "", repeat: "week", remind: false, done: false, doneOn: "" }]);
    await a.act("toggle", { id: "r" });
    const [r, copy] = a.v<Row[]>("tasks");
    expect([n > 0, r.due, copy.done]).toEqual([true, "2026-12-19", true]);
    await a.act("toggle", { id: copy.id });
    expect(a.v<Row[]>("tasks").map((t) => [t.id, t.due, t.done])).toEqual([["r", "2026-12-12", false]]);
    expect(a.rt.failures).toEqual([]);
  });

  it("un-ticking puts the reminder back: on the old day of a repeating task, and of a plain one", async () => {
    const a = open(), row = { list: "Home", time: "", remind: true, done: false, doneOn: "" };
    await a.set("/tasks", [{ ...row, id: "r", title: "Bins", due: "2026-12-13", repeat: "week" }, { ...row, id: "p", title: "Rent", due: "2026-12-14", repeat: "" }]);
    await a.act("toggle", { id: "r" }); await a.act("toggle", { id: a.v<Row[]>("tasks").find((t) => t.of === "r")!.id }); await a.act("toggle", { id: "p" }); await a.act("toggle", { id: "p" });
    expect(a.calls.filter(([k]) => k === "notify").map(([, x]) => x)).toMatchObject([{ id: "task-r", at: "2026-12-20T09:00" }, { id: "task-r", at: "2026-12-13T09:00" }, { cancel: "task-p" }, { id: "task-p", at: "2026-12-14T09:00" }]);
  });

  it("renaming a list that is gone moves no task", async () => {
    const a = open(), lists = () => a.v<Row[]>("tasks").map((t) => t.list), before = lists();
    await a.act("proj_edit", { id: "gone" }); await a.set("/pdraft/name", "New name"); await a.act("proj_save");
    expect(lists()).toEqual(before);
  });
});

describe("My Day: quick add in plain words", () => {
  it.each([
    ["call the plumber tomorrow at 9am p1", { title: "call the plumber", due: "2026-12-13", time: "09:00", priority: "High", repeat: "" }],
    ["gym fri 6pm weekly", { title: "gym", due: "2026-12-18", time: "18:00", repeat: "week" }],
    ["dinner at 7:30pm", { title: "dinner", due: "2026-12-12", time: "19:30" }],
    ["lunch with Sam next week 12:30pm", { title: "lunch with Sam", due: "2026-12-19", time: "12:30" }],
    ["water plants every weekday", { title: "water plants", repeat: "weekdays", due: "2026-12-12" }],
    ["buy milk", { title: "buy milk", due: "", time: "", priority: "None", repeat: "" }],
    ["ask sam", { title: "ask sam", due: "", time: "" }], // "am" inside a word is not a time
  ])("%s", async (text, want) => {
    const a = open();
    expect(await a.add(text)).toMatchObject(want);
    expect(a.rt.failures).toEqual([]);
  });

  it("answers an empty box with a hint, and a lone date word stays the title", async () => {
    const a = open();
    await a.act("quick");
    expect(a.toasts.at(-1)).toMatch(/Type a task/);
    expect(await a.add("tomorrow")).toMatchObject({ title: "tomorrow", due: "" });
  });

  it("sets a reminder when it has a date, from the settings", async () => {
    const a = open();
    const t = await a.add("pay rent tomorrow");
    expect(t.remind).toBe(true);
    expect(a.calls.find(([k]) => k === "notify")?.[1]).toMatchObject({ id: `task-${t.id}`, at: "2026-12-13T09:00" });
  });
});

describe("My Day: ticking, repeats and triage", () => {
  it("ticks a plain task done today, and un-ticks it", async () => {
    const a = open();
    await a.act("toggle", { id: "t7" });
    expect(a.task("t7")).toMatchObject({ done: true, doneOn: "2026-12-12" });
    expect(a.v("view/s/doneToday")).toBe(3);
    await a.act("toggle", { id: "t7" });
    expect(a.task("t7")).toMatchObject({ done: false, doneOn: "" });
  });

  it("a repeating task logs the finished one and moves on to its next date", async () => {
    const a = open();
    await a.act("toggle", { id: "t6" }); // daily stretch
    expect(a.task("t6")).toMatchObject({ done: false, due: "2026-12-13" });
    const log = a.v<Row[]>("tasks").filter((t) => t.title === "Stretch for 10 minutes" && t.done);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ doneOn: "2026-12-12", repeat: "" });
    await a.act("toggle", { id: "t5" }); // weekly update: next week
    expect(a.task("t5").due).toBe("2026-12-19");
    expect(a.rt.failures).toEqual([]);
  });

  it("weekdays skip the weekend", async () => {
    const a = open();
    const t = await a.add("check mail every weekday");
    await a.act("toggle", { id: t.id });
    expect(a.task(t.id as string).due).toBe("2026-12-14"); // Saturday → Monday
  });

  it("moves overdue to today, triages the inbox and stars a task", async () => {
    const a = open();
    await a.act("to_today");
    expect(a.v("view/s")).toMatchObject({ overdue: 0, today: 9 });
    await a.act("triage", { id: "t16", due: "2026-12-13", someday: false });
    expect(a.task("t16")).toMatchObject({ due: "2026-12-13", someday: false });
    await a.act("triage", { id: "t17", due: "", someday: true });
    expect(a.v("view/s/inbox")).toBe(0);
    await a.act("star", { id: "t7", focus: false });
    expect(a.task("t7").focus).toBe(true);
  });
});

describe("My Day: the task form, steps and projects", () => {
  it("adds, edits, copies and deletes a task with its steps", async () => {
    const a = open();
    await a.act("new", { due: "2026-12-12" });
    expect(a.rt.current).toBe("task");
    a.set("/draft/title", "Book the venue");
    a.set("/draft/priority", ["High"]);
    a.set("/draft/repeat", ["month"]);
    a.set("/draft/mins", ["60"]);
    await a.act("save");
    const t = a.v<Row[]>("tasks").at(-1)!;
    expect(t).toMatchObject({ title: "Book the venue", priority: "High", repeat: "month", mins: 60, due: "2026-12-12", list: "Personal", remind: true });
    await a.act("edit", { id: t.id });
    expect(a.v("draft/priority")).toEqual(["High"]);
    a.set("/ui/step", "Ask for a quote");
    await a.act("step_add");
    expect(a.v("view/s")).toMatchObject({ steps: 1, stepsDone: 0 });
    a.set("/draft/title", "Book the big venue");
    await a.act("save");
    expect(a.task(t.id as string).title).toBe("Book the big venue");
    await a.act("edit", { id: t.id });
    await a.act("remove");
    expect(a.v<Row[]>("tasks").some((x) => x.id === t.id)).toBe(false);
    expect(a.v<Row[]>("steps").some((x) => x.parent === t.id)).toBe(false);
    expect(a.rt.failures).toEqual([]);
  });

  it("a deleted task can be brought back, steps and all", async () => {
    const a = open();
    await a.act("edit", { id: "t1" });
    a.set("/ui/step", "Measure");
    await a.act("step_add");
    await a.act("remove");
    expect(a.v<Row[]>("view/ifLast")).toHaveLength(1);
    expect(a.v<Row[]>("tasks").some((t) => t.id === "t1")).toBe(false);
    await a.act("undo");
    expect(a.task("t1")).toBeTruthy();
    expect(a.v<Row[]>("steps").filter((x) => x.parent === "t1").length).toBeGreaterThan(0);
    expect(a.v<Row[]>("view/ifLast")).toEqual([]);
  });

  it("refuses a task with no name", async () => {
    const a = open();
    await a.act("new", { due: "" });
    await a.act("save");
    expect(a.toasts.at(-1)).toBe("Give it a name");
    expect(a.rt.current).toBe("task");
  });

  it("renaming a list renames it on its tasks; deleting it keeps the tasks", async () => {
    const a = open();
    await a.act("proj_edit", { id: "j3" });
    a.set("/pdraft/name", "House");
    await a.act("proj_save");
    expect(a.task("t1").list).toBe("House");
    await a.act("proj_edit", { id: "j3" });
    await a.act("proj_del");
    expect(a.v<Row[]>("projects").map((p) => p.name)).not.toContain("House");
    expect(a.task("t1")).toBeTruthy();
  });

  it("assigns a task to someone from the live share", () => {
    const a = open({ $share: { on: true, count: 2, role: "owner", members: [{ id: "m1", name: "You", role: "owner", me: true }, { id: "m2", name: "Sam", role: "editor", me: false }], options: [{ label: "You", value: "You" }, { label: "Sam", value: "Sam" }] } });
    expect(a.v<Row[]>("view/ifShared")).toHaveLength(1);
    a.set("/ui/mine", ["Sam"]);
    expect((a.v<Row[]>("view/all")).map((t) => t.who)).toEqual(["Sam"]);
  });
});

describe("My Day: the plan", () => {
  it("moving a block in the grid changes its day, time and length", async () => {
    const a = open();
    a.set("/ui/drop", { id: "t3", date: "2026-12-13", time: "15:00", mins: 45 });
    await a.act("moved");
    expect(a.task("t3")).toMatchObject({ due: "2026-12-13", time: "15:00", mins: 45 });
  });

  it("schedules a task in the first free slot of the work day", async () => {
    const a = open();
    await a.act("auto", { id: "t7" });
    expect(a.task("t7")).toMatchObject({ due: "2026-12-12", time: "09:00", mins: 30 }); // 09:30 is taken by the plumber, so 09:00 to 09:30 is the first gap
    await a.act("auto", { id: "t9" });
    expect(a.task("t9").time).not.toBe("");
    expect(a.rt.failures).toEqual([]);
  });

  it("starts from a template with real dates", async () => {
    const a = open();
    const before = a.v<Row[]>("tasks").length;
    await a.act("tpl_week");
    expect(a.v<Row[]>("tasks").length).toBe(before + 4);
    expect(a.v<Row[]>("tasks").find((t) => t.title === "Laundry")).toMatchObject({ due: "2026-12-19", repeat: "week" }); // a Saturday chore, on a Saturday: the next one
  });
});

describe("My Day: nothing is lost (the apps it replaces)", () => {
  const old: Row = {
    "todo-inbox-zero": { tasks: [{ id: "s1", title: "Renew passport", due: "2026-12-15", area: "Errands", done: false }, { id: "s4", title: "Gym session", due: "2026-12-07", area: "Health", done: true }] },
    "todo-daily-focus": { tasks: [{ id: "s1", title: "Reply to landlord", due: "2026-12-12", done: false, prio: "high" }] },
    "todo-someday-maybe": { ideas: [{ id: "s1", title: "Learn pottery", why: "Calm hands", effort: "Medium", review: "2026-12-20" }] },
    "todo-weekly-reset": { chores: [{ id: "s1", title: "Laundry", day: "Sat", done: false }] },
    "planner-day-blocks": { blocks: [{ id: "s1", title: "Write report", day: "2026-12-12", start: "09:00", mins: 120, kind: "Focus", repeat: "", done: false, notes: "" }] },
    "plug-reminders": { reminders: [{ id: "s1", name: "Charge before trip", when: "2026-12-14", spot: "Public", done: false }] },
  };

  it("offers to bring them in only when there is something to bring", () => {
    expect(open().v<Row[]>("view/ifOld")).toEqual([]);
    expect(open(old).v<Row[]>("view/ifOld")).toEqual([{ n: 7 }]);
  });

  it("copies every old list into tasks, keeping what each field meant, and a second go adds nothing", async () => {
    const a = open(old);
    const before = a.v<Row[]>("tasks").length;
    await a.act("import_old");
    const mine = a.v<Row[]>("tasks").filter((t) => String(t.src ?? "").length);
    expect(mine).toHaveLength(7);
    const by = (s: string) => mine.find((t) => t.src === s)!;
    expect(by("todo-inbox-zero-s1")).toMatchObject({ title: "Renew passport", list: "Errands", due: "2026-12-15", done: false });
    expect(by("todo-inbox-zero-s4")).toMatchObject({ done: true, doneOn: "2026-12-07" });
    expect(by("todo-daily-focus-s1")).toMatchObject({ focus: true, priority: "High" });
    expect(by("todo-someday-maybe-s1")).toMatchObject({ someday: true, due: "", notes: "Calm hands" });
    expect(by("todo-weekly-reset-s1")).toMatchObject({ repeat: "week", due: "2026-12-19" });
    expect(by("planner-day-blocks-s1")).toMatchObject({ time: "09:00", mins: 120, kind: "Focus", due: "2026-12-12" });
    expect(by("plug-reminders-s1")).toMatchObject({ title: "Charge before trip", list: "Public", due: "2026-12-14" });
    await a.act("import_old");
    expect(a.v<Row[]>("tasks")).toHaveLength(before + 7);
    expect(a.rt.failures).toEqual([]);
  });

  it("its own old data still opens: an old My Day save (no new fields) keeps every task and fills the new settings", () => {
    const oldSave = { tasks: [{ id: "t1", title: "Call the plumber", list: "Home", due: "2026-12-07", time: "09:30", priority: "High", tags: "#phone", repeat: "", remind: true, photo: "", notes: "", done: false }], steps: [], ui: { q: "" } };
    const rt = new AppRuntime(load("my-day"), oldSave as never, { toast: () => {} });
    expect((rt.data.tasks as Row[])[0]).toMatchObject({ title: "Call the plumber", due: "2026-12-07", tags: "#phone" });
    expect(rt.data.settings).toMatchObject({ dailyGoal: 5 });
    expect(rt.failures).toEqual([]);
  });
});

describe("My Day: the morning digest", () => {
  it("says what is due, only when it is on and something is", async () => {
    const a = open();
    await a.act("digest");
    expect(a.calls.find(([k]) => k === "notify")?.[1]).toMatchObject({ title: "☀️ Your day", body: expect.stringContaining("7 due today") });
    const b = open();
    b.set("/settings/digest", false);
    await b.act("digest");
    expect(b.calls.some(([k]) => k === "notify")).toBe(false);
  });
});

describe("My Day: the empty page stays quiet (R95)", () => {
  const home = () => (JSON.parse(readFileSync("apps/my-day.utopia.json", "utf8")).messages[0].createSurface.components as Row[]);
  const byId = (id: string) => home().find((c) => c.id === id)!;
  it("hides a section's heading and action when it has nothing, and the ring when nothing is due", () => {
    for (const id of ["row37", "lis38", "row52", "lis53", "rin9"]) expect(byId(id).visible, id).toBeDefined();
  });
  it("says what the cross-app lists are, never that Habits and Food are missing", () => {
    expect(JSON.stringify(home())).not.toContain("when they're installed");
    for (const id of ["lis58", "lis59", "lis60"]) expect(byId(id).empty, id).toEqual(expect.any(String));
  });
  it("the quick-add placeholder reads as an example", () => expect(byId("tex15").placeholder).toMatch(/^e\.g\. /));
  it("the page is two balanced columns on a wide window and one on a phone", () => expect(byId("row73")).toMatchObject({ columns: { compact: 1, expanded: 2 } }));
  it("Due today counts exactly the tasks the Today list shows", async () => {
    const a = open(), day = "2026-12-12";
    a.set("/tasks", [{ id: "a", title: "A", due: day, done: false }, { id: "b", title: "B", due: "2026-12-13", done: false }, { id: "c", title: "C", due: "2026-12-11", done: false }]);
    expect(a.v<Row[]>("view/today").map((x) => x.id)).toEqual(["a"]);
    expect(a.v<Row>("view/s").today).toBe(1);
    expect(a.v<Row>("view/s").overdue).toBe(1);
  });
});
