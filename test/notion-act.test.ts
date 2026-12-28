// @no-shell
// N3 (ADR 0073): database buttons and daily automations, synced blocks, linked views, date reminders, Home widget rows.
import { describe, expect, it } from "vitest";
import { make } from "@utopia/blocks/editor";
import type { Block, Page, PropertySchema, PropertyValue } from "@utopia/blocks/notion";
import { buttonsOf, press, runDaily } from "@utopia/blocks/notionAct";
import { linked, reminders, tick, widgetRows } from "@utopia/blocks/notionLink";
import { live } from "@utopia/blocks/notionLive";
import { syncMake, syncPaste, syncSources } from "@utopia/blocks/notionSync";
import { isDb } from "@utopia/blocks/notionTree";

const rt = (s: string) => [{ type: "text", text: { content: s, link: null }, plain_text: s, href: null }] as never;
const P = (name: string, type: string, body: object = {}): PropertySchema => ({ id: name, name, type, [type]: body }) as never;
const row = (id: string, p: Record<string, PropertyValue>): Page => ({ object: "page", id, properties: p });
const t = (s: string): PropertyValue => ({ type: "title", title: rt(s) });
const n = (x: number): PropertyValue => ({ type: "number", number: x });
const d = (s: string): PropertyValue => ({ type: "date", date: { start: s, end: null, time_zone: null } });
const cb = (b: boolean): PropertyValue => ({ type: "checkbox", checkbox: b });
const NOW = new Date(2026, 11, 15, 10, 0).getTime(); // 15 Dec 2026, local
const dbBlock = (id: string, title: string, props: Record<string, PropertySchema>, rows: Page[], extra: object = {}) => ({ ...make("child_database"), id, child_database: { title, views: [{ id: "v1", name: "Table", type: "table" }], database: { schema: { properties: props }, rows }, ...extra } }) as unknown as Block;
const rowsOf = (b: Block) => (isDb(b) ? b.child_database.database.rows : []);
const val = (p: Page, k: string) => { const v = p.properties[k] as never as Record<string, unknown>; const x = v[v.type as string]; return typeof x === "object" && x && "number" in (x as object) ? (x as { number: number }).number : x; };

const habits = (extra: object = {}) => dbBlock("h", "Habits", { Habit: P("Habit", "title"), "Done today": P("Done today", "checkbox"), Streak: P("Streak", "number"), Best: P("Best", "number"), Shown: P("Shown", "formula", { expression: 'prop("Streak") + if(prop("Done today"), 1, 0)' }) }, [
  row("r1", { Habit: t("Read"), "Done today": cb(true), Streak: n(6), Best: n(9) }), row("r2", { Habit: t("Stretch"), "Done today": cb(false), Streak: n(12), Best: n(12) })], extra);
const NEW_DAY = [{ set: { Streak: '=if(prop("Done today"), prop("Streak") + 1, 0)' } }, { set: { Best: '=max(prop("Best"), prop("Streak"))' } }, { set: { "Done today": false } }];

describe("buttons", () => {
  const b = dbBlock("tasks", "Tasks", { Task: P("Task", "title"), Status: P("Status", "select", { options: [{ name: "Todo" }, { name: "Done" }] }), Day: P("Day", "date"), Done: P("Done", "checkbox") }, [row("t1", { Task: t("A"), Status: { type: "select", select: { name: "Todo" } }, Day: d("2026-12-14"), Done: cb(false) }), row("t2", { Task: t("B"), Status: { type: "select", select: { name: "Todo" } }, Day: d("2026-12-20"), Done: cb(false) })], {
    buttons: [{ id: "all", label: "Finish all", do: [{ set: { Status: "Done", Done: true } }] }, { id: "late", label: "Move late to today", do: [{ set: { Day: "@today" }, where: { property: "Day", date: { before: "@today" } } }] }, { id: "new", label: "Add a task", do: [{ add: { Task: "New task", Day: "@today" } }, { open: "n2" }] }, { id: "calc", label: "Bump", do: [{ set: { Day: '=dateAdd(prop("Day"), 1, "days")' } }] }] });
  it("lists a page's buttons", () => expect(buttonsOf([b]).map((x) => x.label)).toEqual(["Finish all", "Move late to today", "Add a task", "Bump"]));
  it("set props on every row, or on the rows matching", () => {
    expect(rowsOf(press([b], "tasks", "all", "", NOW).children[0]).map((r) => [val(r, "Status"), val(r, "Done")])).toEqual([[{ name: "Done" }, true], [{ name: "Done" }, true]].map(([s, x]) => [(s as { name: string }).name, x]).map(([s, x]) => [{ name: s }, x]));
    const r = rowsOf(press([b], "tasks", "late", "", NOW).children[0]);
    expect((val(r[0], "Day") as { start: string }).start).toBe("2026-12-15");
    expect((val(r[1], "Day") as { start: string }).start).toBe("2026-12-20");
  });
  it("add a page, open a note, run a formula over the row, press on one row only", () => {
    const a = press([b], "tasks", "new", "", NOW);
    expect(a.open).toBe("n2");
    expect(rowsOf(a.children[0])).toHaveLength(3);
    expect(JSON.stringify(rowsOf(a.children[0])[2].properties.Task)).toContain("New task");
    const c = rowsOf(press([b], "tasks", "calc", "t2", NOW).children[0]);
    expect((val(c[0], "Day") as { start: string }).start).toBe("2026-12-14");
    expect((val(c[1], "Day") as { start: string }).start).toBe("2026-12-21");
  });
});

describe("daily automations (habit streaks)", () => {
  const note = { id: "n", title: "Habits", children: [habits({ automations: [{ id: "day", every: "day", do: NEW_DAY }] })] };
  it("the first sight only stamps; the next day runs once; the same day never again", () => {
    const first = runDaily([note], NOW) as typeof note[];
    expect((first[0].children[0] as never as { child_database: { automations: { last: string }[] } }).child_database.automations[0].last).toBe("2026-12-15");
    expect(val(rowsOf(first[0].children[0])[0], "Streak")).toBe(6);
    expect(runDaily(first, NOW)).toBe(first);
    const next = runDaily(first, NOW + 864e5) as typeof note[], r = rowsOf(next[0].children[0]);
    expect([val(r[0], "Streak"), val(r[0], "Done today"), val(r[1], "Streak"), val(r[0], "Best")]).toEqual([7, false, 0, 9]);
    expect(val(r[1], "Best")).toBe(12);
  });
  it("opening the app catches up, and the formula column reads the stored streak", () => {
    const old = { ...note, children: [habits({ automations: [{ id: "day", every: "day", last: "2026-12-14", do: NEW_DAY }] })] };
    const a = live({ pages: [old] }, undefined, NOW), r = rowsOf((a.data.pages as typeof note[])[0].children[0]);
    expect(val(r[0], "Streak")).toBe(7);
    expect(val(r[0], "Shown")).toBe(7);
    expect(JSON.stringify(r[0].properties.Shown)).toContain('"number":7');
  });
  it("a weekly one runs on its 7th day and a monthly one on the same date, for someone who opens the app daily", () => {
    let pages: unknown[] = [{ ...note, children: [habits({ automations: [{ id: "w", every: "week", do: [{ add: { Habit: "W" } }] }, { id: "m", every: "month", do: [{ add: { Habit: "M" } }] }] })] }];
    const ran: string[] = [];
    for (let i = 0; i <= 32; i++) {
      const was = rowsOf((pages[0] as typeof note).children[0]).length;
      pages = runDaily(pages, NOW + i * 864e5);
      const rows = rowsOf((pages[0] as typeof note).children[0]).slice(was);
      if (rows.length) ran.push(`${i}${rows.map((r) => (JSON.stringify(r).includes('"W"') ? "w" : "m")).join("")}`);
    }
    expect(ran).toEqual(["7w", "14w", "21w", "28w", "31m"]);
  });
  it("days missed reset the streak", () => {
    const old = { ...note, children: [habits({ automations: [{ id: "day", every: "day", last: "2026-12-10", do: NEW_DAY }] })] };
    const r = rowsOf((runDaily([old], NOW) as typeof note[])[0].children[0]);
    expect([val(r[0], "Streak"), val(r[1], "Streak")]).toEqual([0, 0]);
  });
});

describe("synced blocks", () => {
  const para = make("paragraph", "Shared line");
  it("make one, paste a copy elsewhere, an edit in the copy shows in the original", () => {
    const a = { id: "a", title: "A", children: syncMake([para], para.id) }, src = a.children[0];
    expect(src.type).toBe("synced_block");
    expect(syncSources([a]).map((s) => s.id)).toEqual([src.id]);
    const b = { id: "b", title: "B", children: syncPaste([a], "b", src.id)! };
    const first = live({ pages: [a, b] }, undefined, NOW);
    const edited = make("paragraph", "Shared line, edited");
    const copy = b.children[0];
    const b2 = { ...b, children: [{ ...copy, children: [edited] } as Block] };
    const out = live({ pages: [(first.data.pages as never[])[0], b2] }, first.pages, NOW).data.pages as { children: Block[] }[];
    expect(JSON.stringify(out[0].children[0].children)).toContain("Shared line, edited");
    expect(out[0].children[0].children).toEqual(b2.children[0].children);
  });
});

describe("a linked view across databases (My Day)", () => {
  const tasks = { id: "n1", title: "Work", children: [dbBlock("t", "Tasks", { Task: P("Task", "title"), Day: P("Day", "date"), Done: P("Done", "checkbox") }, [row("a", { Task: t("Reply"), Day: d("2026-12-15"), Done: cb(false) }), row("b", { Task: t("Later"), Day: d("2026-12-30"), Done: cb(false) }), row("c", { Task: t("Old"), Day: d("2026-12-01"), Done: cb(false) })])] };
  const home = { id: "n2", title: "Home", children: [dbBlock("c", "Chores", { Chore: P("Chore", "title"), When: P("When", "date"), Done: P("Done", "checkbox") }, [row("x", { Chore: t("Water plants"), When: d("2026-12-15T07:30"), Done: cb(false) }), row("y", { Chore: t("Bins"), When: d("2026-12-15"), Done: cb(true) })])] };
  const gone = { id: "n3", title: "Trash", trashed: true, children: tasks.children };
  it("today's items from every database, soonest first; ticked ones leave unless asked", () => {
    const r = linked([tasks, home, gone], { id: "d", name: "My day", when: "today", sources: "*" }, NOW);
    expect(r.map((x) => x.title)).toEqual(["Reply", "Water plants"]);
    expect(r[1]).toMatchObject({ time: "07:30", db: "Chores", note: "n2", block: "c", doneable: true });
    expect(linked([tasks, home], { id: "d", name: "x", when: "today", done: true }, NOW).map((x) => [x.title, x.done])).toEqual([["Reply", false], ["Water plants", false], ["Bins", true]]);
  });
  it("overdue, a chosen source, ticking writes where the item lives", () => {
    expect(linked([tasks, home], { id: "d", name: "x", when: "overdue" }, NOW).map((x) => [x.title, x.late])).toEqual([["Old", true]]);
    expect(linked([tasks, home], { id: "d", name: "x", when: "today", sources: ["Tasks"] }, NOW).map((x) => x.title)).toEqual(["Reply"]);
    const after = tick(home.children, "c", "x", NOW);
    expect(val(rowsOf(after[0])[0], "Done")).toBe(true);
    expect(linked([{ ...home, children: after }], { id: "d", name: "x", when: "today" }, NOW)).toEqual([]);
  });
});

describe("reminders on date properties", () => {
  const b = dbBlock("t", "Tasks", { Task: P("Task", "title"), Due: P("Due", "date"), Done: P("Done", "checkbox") }, [row("a", { Task: t("Rent"), Due: d("2026-12-20"), Done: cb(false) }), row("b", { Task: t("Call"), Due: d("2026-12-22T16:45"), Done: cb(false) }), row("c", { Task: t("Paid"), Due: d("2026-12-20"), Done: cb(true) }), row("d", { Task: t("None"), Due: { type: "date", date: null }, Done: cb(false) })], { reminders: [{ property: "Due", at: "08:00" }] });
  it("one reminder per item at the date, a time on the date wins, done or cleared ones cancel", () => {
    const r = reminders([{ id: "n", title: "Tasks", children: [b] }], NOW);
    expect(r.map((x) => [x.title, x.at, x.cancel])).toEqual([["", "", true], ["Rent", "2026-12-20T08:00", false], ["Call", "2026-12-22T16:45", false]]);
    expect(new Set(r.map((x) => x.id)).size).toBe(3);
  });
  it("a date that was cleared cancels, and items done early never crowd out what is coming", () => {
    const db = dbBlock("t", "Tasks", { Task: P("Task", "title"), Due: P("Due", "date"), Done: P("Done", "checkbox") }, [
      ...Array.from({ length: 9 }, (_, i) => row(`done${i}`, { Task: t("Paid"), Due: d("2026-12-20"), Done: cb(true) })),
      { ...row("cleared", { Task: t("None"), Due: { type: "date", date: null }, Done: cb(false) }), last_edited_time: "2026-12-15T06:00:00.000Z" },
      ...["18", "19", "20", "21", "22"].map((x) => row(x, { Task: t(x), Due: d(`2026-12-${x}`), Done: cb(false) }))], { reminders: [{ property: "Due" }] });
    const r = reminders([{ id: "n", children: [db] }], NOW);
    expect(r[0]).toMatchObject({ id: expect.arrayContaining(["t:cleared:Due", "t:done8:Due"]), cancel: true });
    expect(r.slice(1).map((x) => x.title)).toEqual(["18", "19", "20", "21", "22"]);
  });
  it("a lead of days moves it earlier; demo notes never remind", () => {
    const l = dbBlock("t", "Tasks", { Task: P("Task", "title"), Due: P("Due", "date") }, [row("a", { Task: t("Rent"), Due: d("2026-12-20") })], { reminders: [{ property: "Due", lead: 2 }] });
    expect(reminders([{ id: "n", children: [l] }], NOW)[0].at).toBe("2026-12-18T09:00");
    expect(reminders([{ id: "n", demo: true, children: [l] }], NOW)[0].cancel).toBe(true);
  });
});

describe("a locked note", () => {
  it("its database rows are not shown by a reminder", () => {
    const l = dbBlock("t", "Tasks", { Task: P("Task", "title"), Due: P("Due", "date") }, [row("a", { Task: t("Secret"), Due: d("2026-12-20") })], { reminders: [{ property: "Due" }] });
    expect(reminders([{ id: "n", locked: true, children: [l] }], NOW).map((x) => x.cancel)).toEqual([true]);
  });
  it("however many rows it has, all their reminders are cancelled, in one call, and the other notes' still come", () => {
    const rem = { reminders: [{ property: "Due" }] }, rows = (n: number) => Array.from({ length: n }, (_, i) => row(`r${i}`, { Task: t("Secret"), Due: d("2026-12-20") })), S = { Task: P("Task", "title"), Due: P("Due", "date") };
    const r = reminders([{ id: "n", locked: true, children: [dbBlock("t", "Tasks", S, rows(20), rem)] }, { id: "m", children: [dbBlock("u", "Open", S, rows(9), rem)] }], NOW);
    expect(r[0]).toMatchObject({ cancel: true, title: "", id: Array.from({ length: 20 }, (_, i) => `t:r${i}:Due`) });
    expect(r.slice(1).map((x) => x.cancel)).toEqual(Array(8).fill(false));
  });
  it("a date property that was deleted takes its reminders with it", () => {
    const l = dbBlock("t", "Tasks", { Task: P("Task", "title") }, [row("a", { Task: t("Rent") })], { reminders: [{ property: "Due" }] });
    expect(reminders([{ id: "n", children: [l] }], NOW)).toMatchObject([{ id: ["t:a:Due"], cancel: true }]);
  });
  it("its synced blocks are not offered to other notes, nor pasted into them", () => {
    const a = { id: "a", title: "A", locked: true, children: syncMake([make("paragraph", "Secret")], "none") }, own = syncMake(a.children, a.children[0].id), src = own[0].id, locked = { ...a, children: own };
    expect(syncSources([locked])).toEqual([]);
    expect(syncPaste([locked, { id: "b", children: [] }], "b", src)).toBeUndefined();
    expect(syncPaste([locked], "a", src)).toHaveLength(2); // inside the note itself it still works
  });
});

describe("page totals", () => {
  const b = dbBlock("t", "Trip", { Item: P("Item", "title"), Cost: P("Cost", "number"), Paid: P("Paid", "checkbox"), Day: P("Day", "date") }, [row("a", { Item: t("Hotel"), Cost: n(120), Paid: cb(true), Day: d("2026-12-15") }), row("b", { Item: t("Train"), Cost: n(30.5), Paid: cb(false), Day: d("2026-12-14") }), row("c", { Item: t("Old"), Cost: n(5), Paid: cb(false), Day: d("2026-12-01") })], { stats: [{ label: "Spent", fn: "sum", property: "Cost" }, { label: "Paid", fn: "percent_checked", property: "Paid" }, { label: "Items", fn: "count" }, { label: "Days in a row", fn: "streak", property: "Day" }, { label: "Unpaid", fn: "sum", property: "Cost", where: { property: "Paid", checkbox: { equals: false } } }] });
  it("sums, percent, counts, streaks and filtered sums", async () => {
    const { stats } = await import("@utopia/blocks/notionLink");
    expect(stats([b], NOW).map((x) => x.text)).toEqual(["Spent 155.5", "Paid 33%", "Items 3", "Days in a row 2", "Unpaid 35.5"]);
  });
});

describe("Home widget rows from a database", () => {
  it("a database that asks for it puts today's items on the widget", () => {
    const b = dbBlock("t", "Tasks", { Task: P("Task", "title"), Day: P("Day", "date"), Done: P("Done", "checkbox") }, [row("a", { Task: t("Reply"), Day: d("2026-12-15"), Done: cb(false) }), row("b", { Task: t("Later"), Day: d("2026-12-30"), Done: cb(false) })], { widget: { when: "today" } });
    expect(widgetRows([{ id: "n", children: [b] }], NOW).map((x) => x.title)).toEqual(["Reply"]);
    const h = dbBlock("h", "Habits", { Habit: P("Habit", "title"), "Done today": P("Done today", "checkbox") }, [row("x", { Habit: t("Read"), "Done today": cb(true) }), row("y", { Habit: t("Stretch"), "Done today": cb(false) })], { widget: { pending: true } });
    expect(widgetRows([{ id: "n", children: [h] }], NOW).map((x) => x.title)).toEqual(["Stretch"]);
    expect(widgetRows([{ id: "n", children: [{ ...b, child_database: { ...(b as never as { child_database: object }).child_database, widget: undefined } } as Block] }], NOW)).toEqual([]);
  });
});
