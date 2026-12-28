// @no-shell
// N3 (ADR 0073): the Notes templates use live formulas, rollups, buttons, daily automations, reminders, the My day linked view and the Home widget;
// nothing the old apps (habits, my-day, journals, travel, learning-lab, studio-os, planner-event-calendar, reading-log) did is lost. Driven through the real app.
import { compile } from "../scripts/lib/catalog";
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes } from "@utopia/runtime/typefns";
import { lint } from "@utopia/runtime/package";
import { isDb } from "@utopia/blocks/notionTree";
import type { Block } from "@utopia/blocks/notion";
beforeAll(() => loadTypes(notes)); // Notes counts its week by the calendar: the date library is there before the app opens, as on the screen (useApp starts it again once it is in)

type Row = Record<string, unknown>;
const notes = compile(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8")));
function open() {
  const sent: { kind: string; args: Row }[] = [];
  const rt = new AppRuntime(notes, undefined, { toast: () => undefined, native: async (k, a) => { sent.push({ kind: k, args: a as Row }); return k === "notify" ? "r1" : undefined; } });
  const act = (name: string, context: Row = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
  const v = (p: string) => p.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Row)?.[k], rt.data);
  return { rt, sent, act, v };
}
/** A template becomes a note (the same path "New from template" takes), its database back out. */
async function fromTemplate(a: ReturnType<typeof open>, name: string) {
  const t = (a.v("templates") as Row[]).find((x) => x.name === name)!;
  await a.act("tpl", { icon: t.icon, title: t.title, body: "", tags: [], stamp: false, day: "2026-12-15", blocks: t.blocks });
  const id = a.v("ui/open") as string;
  const made = (a.v("pages") as Row[]).find((p) => p.id === id)!;
  await a.rt.run([{ patch: "/pages", id, with: { children: JSON.parse(String(made.blocks)), blocks: "" } } as never], {}); // what DocPage does when the new note opens
  return id;
}
const note = (a: ReturnType<typeof open>, id: string) => (a.v("pages") as Row[]).find((p) => p.id === id) as Row;
const dbs = (a: ReturnType<typeof open>, id: string) => ((typeof note(a, id).children === "string" ? JSON.parse(note(a, id).children as string) : note(a, id).children ?? []) as Block[]).filter(isDb);
const cell = (r: Row, k: string) => { const p = (r.properties as Row)[k] as Row; const x = p[p.type as string]; return x && typeof x === "object" && "number" in (x as Row) ? (x as Row).number : x && typeof x === "object" && "string" in (x as Row) ? (x as Row).string : x; };

describe("the templates use what N3 built", () => {
  it("passes the linter", () => expect(lint(notes)).toEqual([]));

  it("Habits: streak, best, level and totals are formulas and a daily automation; the Home widget lists habits still to do", async () => {
    const a = open(), id = await fromTemplate(a, "Habits"), db = dbs(a, id)[0].child_database;
    const rows = db.database.rows;
    expect(rows.map((r) => cell(r, "Streak now"))).toEqual([6, 13]); // 6 not ticked, 12 ticked today
    expect(rows.map((r) => cell(r, "Level"))).toEqual([5, 9]);
    expect(db.automations).toHaveLength(1);
    expect(((db.stats ?? []) as Row[]).map((s) => s.label)).toEqual(["Done today", "Habits", "Best streak"]);
    expect((a.v("view/wrows") as Row[]).map((r) => r.title)).toEqual(["Read 10 pages"]);
    expect(a.rt.failures).toEqual([]);
  });

  it("a day passes: the automation counts the tick, the streak moves and resets, nothing repeats within the day", async () => {
    const a = open(), id = await fromTemplate(a, "Habits");
    const yesterday = () => { const b = dbs(a, id)[0]; (b.child_database.automations as Row[])[0].last = "2000-01-01"; return b; };
    const block = yesterday(), kids = (JSON.parse(JSON.stringify(note(a, id).children)) as Block[]);
    kids[0] = block;
    await a.rt.run([{ patch: "/pages", id, with: { children: kids } } as never], {});
    await a.act("add_recurring_rows");
    const r = dbs(a, id)[0].child_database.database.rows;
    expect(r.map((x) => [cell(x, "Streak"), cell(x, "Done today")])).toEqual([[0, false], [0, false]]); // 2000: days missed, so both end at 0
    const again = JSON.stringify(a.v("pages"));
    await a.act("add_recurring_rows");
    expect(JSON.stringify(a.v("pages"))).toBe(again);
  });

  it("My day: today's items from every database show on Notes' Home, ticking one ticks it where it lives, reminders are planned", async () => {
    const a = open();
    const day = await fromTemplate(a, "My day"), hh = await fromTemplate(a, "Household");
    const today = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10); // the app's today is the local day
    // two databases with an item due today
    for (const id of [day, hh]) {
      const kids = JSON.parse(JSON.stringify(note(a, id).children)) as Block[], d = (kids[0] as never as { child_database: { database: { rows: Row[]; schema: { properties: Row } } } }).child_database.database;
      const dateName = Object.values(d.schema.properties).find((p) => (p as Row).type === "date") as Row;
      (d.rows[0].properties as Row)[dateName.name as string] = { id: dateName.id, type: "date", date: { start: today, end: null, time_zone: null } };
      await a.rt.run([{ patch: "/pages", id, with: { children: kids } } as never], {});
    }
    const mine = a.v("view/myday") as Row[];
    expect(mine.length).toBeGreaterThanOrEqual(2);
    expect(new Set(mine.map((r) => r.db))).toEqual(new Set(["My day", "Household"]));
    expect(a.v("view/s/mydayn")).toBe(mine.length);
    const first = mine.find((r) => r.db === "My day")!;
    await a.act("link_tick", { note: first.note, block: first.block, row: first.id });
    const left = (a.v("view/myday") as Row[]).find((r) => r.id === first.id)!;
    expect(left.done).toBe(true);
    expect(a.v("view/s/mydayn")).toBe(mine.length - 1);
    await a.act("db_remind");
    const planned = a.sent.filter((s) => s.kind === "notify");
    expect(planned.length).toBeGreaterThan(0);
    expect(planned.every((p) => [p.args.id ?? p.args.cancel].flat().every((x) => typeof x === "string"))).toBe(true);
    expect(a.rt.failures).toEqual([]);
  });

  it("Travel: costs roll up into Spent and Left, and the page shows totals", async () => {
    const a = open(), id = await fromTemplate(a, "Travel planner"), d = dbs(a, id);
    expect(d).toHaveLength(2);
    const trip = d[0].child_database.database.rows[0];
    expect(cell(trip, "Spent")).toBe(405);
    expect(cell(trip, "Left")).toEqual(expect.any(Number));
    await a.rt.run([{ set: "/ui/open", to: id } as never], {});
    expect((a.v("view/dbstats") as Row[]).map((s) => s.text)).toEqual(expect.arrayContaining(["Spent 405"]));
  });

  it("every database template is still a database with its views, and has something live", async () => {
    const a = open();
    for (const t of (a.v("templates") as Row[]).filter((x) => String(x.blocks ?? "").includes("child_database"))) {
      const id = await fromTemplate(a, String(t.name)), d = dbs(a, id);
      expect(d.length, String(t.name)).toBeGreaterThan(0);
      const c = d[0].child_database as never as Row;
      expect(Object.keys(c).filter((k) => ["stats", "buttons", "reminders", "widget", "automations"].includes(k)).length, String(t.name)).toBeGreaterThan(0);
      expect((c.views as Row[]).length).toBeGreaterThan(1);
    }
  });

  it("a button changes rows; Mood journal keeps a score and a nudge", async () => {
    const a = open(), id = await fromTemplate(a, "Mood journal");
    expect(cell(dbs(a, id)[0].child_database.database.rows[0], "Score")).toBe(4);
    await a.rt.run([{ set: "/ui/open", to: id } as never], {});
    const nudge = (a.v("view/dbbtns") as Row[]).find((b) => b.label === "Remind me every evening")!;
    await a.act("db_press", { block: nudge.block, button: nudge.button });
    const n = a.sent.find((s) => s.kind === "notify" && s.args.repeat === "day");
    expect(n?.args.title).toBe("How are you feeling?");
    const add = (a.v("view/dbbtns") as Row[]).find((b) => b.label === "Check in now")!;
    await a.act("db_press", { block: add.block, button: add.button });
    expect(dbs(a, id)[0].child_database.database.rows).toHaveLength(2);
  });
});

// Holds with one cancel per reminder and with one call that cancels them all (`id` a text or a list of ids).
it.each(["notes", "notes-quick-pad"])("%s: locking a note takes its words out of the reminders already set, unlocking puts them back", async (id) => {
  const app = compile(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))), set = new Map<string, Row>(); let n = 0;
  await loadTypes(app);
  const rt = new AppRuntime(app, undefined, { toast: () => undefined, native: async (k, a) => {
    const r = a as Row; if (k === "unlock") return true; if (k !== "notify") return undefined;
    if (r.cancel != null) return void [r.cancel].flat().forEach((x) => set.delete(String(x)));
    const key = String(r.id || `r${++n}`); if (Date.parse(String(r.at)) <= Date.now()) return set.delete(key), "past"; // as reminders.ts: a time gone by ends the one it was to replace
    set.set(key, r); return key;
  } });
  const act = (name: string, context: Row = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never), said = () => JSON.stringify([...set.values()]);
  const list = id === "notes" ? "pages" : "notes", day = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  if (id === "notes") {
    const p = (name: string, type: string) => ({ id: name, name, type, [type]: {} }), db = { schema: { id: "d", properties: { Task: p("Task", "title"), Due: p("Due", "date") } }, rows: [{ object: "page", id: "row1", properties: { Task: { type: "title", title: [{ type: "text", text: { content: "Secret row" }, plain_text: "Secret row" }] }, Due: { type: "date", date: { start: day, end: null } } } }] };
    await rt.run([{ set: "/pages", to: [{ id: "a", icon: "", title: "Secret note", body: "", tags: [], locked: false, children: [{ object: "block", id: "b", type: "child_database", child_database: { title: "Tasks", views: [], reminders: [{ property: "Due" }], database: db } }] }] }] as never, {});
    await act("db_remind"); expect(said()).toContain("Secret row");
  } else await rt.run([{ set: "/notes", to: [{ id: "a", title: "Secret note", body: "", locked: false }] }] as never, {});
  await rt.run([{ set: "/ui/open", to: "a" }, { set: "/ui/when", to: `${day}T09:00` }, { call: "remind" }] as never, {}); expect(said()).toContain("Secret note");
  const remind = (at: string) => rt.run([{ set: "/ui/when", to: at }, { call: "remind" }] as never, {}), own = () => [...set.values()].filter((r) => String(r.title).includes("Secret note")).map((r) => r.at);
  await remind(`${day}T10:00`); expect(own(), "set again: moved, not a second one").toEqual([`${day}T10:00`]);
  await remind("2020-01-01T09:00"); expect(own(), "a time gone by changes nothing").toEqual([`${day}T10:00`]);
  await act("lock"); expect((rt.data as Record<string, Row[]>)[list][0].locked).toBe(true); expect(said()).not.toContain("Secret"); expect(set.size, "the note's own still rings, by the app's name").toBe(1);
  await act("lock"); expect(said()).toContain("Secret note"); if (id === "notes") expect(said()).toContain("Secret row");
  expect([set.size, rt.failures]).toEqual([id === "notes" ? 2 : 1, []]);
});
