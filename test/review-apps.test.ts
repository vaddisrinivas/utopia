// What single apps got wrong in the 2.8.8 review (APPS1-3 to APPS1-17, NET-6, NET-7, RUN-5), each driven through the app's own actions.
import { evaluate, ROOT_SCOPE } from "@utopia/a2ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { saveResume } from "@utopia/device/resume";
import { restoreInto } from "@utopia/device/useResume";
import { callConnector, type Connector } from "@utopia/runtime/connector";
import { openForm } from "@utopia/runtime/newForm";
import { AppRuntime } from "@utopia/runtime/runtime";
import { compile } from "../scripts/lib/catalog";
import { withRemoved } from "@utopia/device/rowUndo";

vi.mock("expo-router", () => ({}));
vi.mock("@utopia/device/device", () => ({ library: { get: (id: string) => file(id) } }));
vi.mock("@utopia/core/ui", () => ({}));
type Row = Record<string, unknown> & { id: string };
const file = (id: string) => compile(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
function open(id: string, data?: object, native: (op: string, args: Row) => unknown = () => undefined) {
  const rt = new AppRuntime(file(id), data as never, { toast: () => undefined, native: async (op, a) => native(op, a as Row) });
  const v = <T = unknown>(p: string) => p.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Row)?.[k], rt.data) as T;
  const set = (o: Record<string, unknown>) => rt.run(Object.entries(o).map(([k, to]) => ({ set: k, to })) as never, {});
  const comp = (cid: string, screen?: string) => (rt.pkg.messages as { createSurface: { surfaceId: string; components: Record<string, unknown>[] } }[]).filter((m) => !screen || m.createSurface.surfaceId === screen).flatMap((m) => m.createSurface.components).find((c) => c.id === cid)!;
  const show = (x: unknown, row: object = {}, locale?: string) => evaluate(x, { data: rt.data, scope: { ...ROOT_SCOPE, item: row, value: row, data: row } as never, functions: (rt as unknown as { fns: object }).fns, locale } as never);
  return { rt, v, set, comp, show, act: (n: string, e: object = {}) => rt.call(n, e as never), rows: (l: string) => v<Row[]>(l) };
}
const day = (s: string) => vi.setSystemTime(new Date(`${s}T10:00`));
beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, x: string) => void m.set(k, x), removeItem: (k: string) => void m.delete(k) });
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => vi.useRealTimers());

describe("a locked note stays locked", () => {
  const pages = [{ id: "a", title: "Open", body: "" }, { id: "b", title: "Secrets", body: "x", locked: true }];
  it("going to it by its title asks for the unlock (APPS1-4)", async () => {
    let ok = false;
    const a = open("notes", { pages }, (op) => (op === "unlock" ? ok : undefined));
    await a.act("open", pages[0]);
    await a.set({ "/ui/link": "Secrets" });
    await a.act("open_link");
    expect([a.v("/ui/open"), a.rt.stack.length]).toEqual(["a", 2]);
    ok = true;
    await a.act("open_link");
    expect(a.v("/ui/open")).toBe("b");
  });
  it.each([["notes", "pages", "page"], ["notes-quick-pad", "notes", "note"], ["daily-journal", "entries", "entry"], ["mood-journal", "entries", "entry"]])("%s does not open on it after a restart, by where it was left or by address (APPS1-5)", async (id, list, screen) => {
    saveResume(id, ["home", screen]);
    for (const locked of [true, false]) {
      const data = { [list]: [{ id: "b", title: "Secrets", locked }], ui: { open: "b" } }, a = open(id, data), b = open(id, data);
      restoreInto(id, a.rt);
      await b.rt.run(openForm(b.rt.pkg, screen) as never, {});
      expect([a.rt.stack, b.rt.stack]).toEqual(locked ? [["home"], ["home"]] : [["home", screen], ["home", screen]]);
    }
  });
  it("a new entry's form still opens by address, empty, while the open entry is locked", async () => {
    const a = open("daily-journal", { entries: [{ id: "b", title: "Secrets", locked: true }], ui: { open: "b", editing: "b" }, draft: { title: "Secrets" } });
    await a.rt.run(openForm(a.rt.pkg, "edit") as never, {});
    expect([a.rt.current, a.v("/ui/editing"), a.v("/draft/title") ?? ""]).toEqual(["edit", "", ""]);
  });
  it.each([["notes", "pages"], ["notes-quick-pad", "notes"]])("a copy of it in %s is locked too (APPS1-17)", async (id, list) => {
    const a = open(id, { [list]: [{ id: "b", title: "Secrets", body: "x", locked: true }], ui: { open: "b" } });
    await a.act("duplicate");
    expect(a.rows(list).map((r) => r.locked)).toEqual([true, true]);
  });
});

it("the address of Money's form goes back to an edit it was left in, and starts a new row after one left with Back", async () => {
  for (const [left, editing] of [[["home", "add"], "e"], [["home"], ""]] as const) {
    const a = open("money", { expenses: [{ id: "e", name: "Tea", amount: 3, date: "2026-12-01" }] });
    await a.act("edit", a.rows("expenses")[0]);
    saveResume("money", [...left]);
    const b = open("money", a.rt.data);
    await b.rt.run(openForm(b.rt.pkg, "add") as never, {});
    expect([b.rt.current, b.v("/ui/editing"), b.v("/draft/name") || ""]).toEqual(["add", editing, editing && "Tea"]);
  }
});

it("Habits: a day that was not due keeps the streak, a missed one ends it (APPS1-6)", async () => {
  day("2026-11-30"); // a Monday
  const a = open("habits", { habits: [{ id: "h", name: "Gym", streak: 1, done: true, days: ["mon", "wed"], count: 0 }, { id: "d", name: "Read", streak: 1, done: true, days: [], count: 0 }], stats: { lastDay: "2026-11-30" } });
  const streaks = async (d: string) => { day(d); await a.act("check", { do: "newday" }); return a.rows("habits").map((h) => h.streak); };
  expect(await streaks("2026-12-01")).toEqual([1, 1]);
  expect(await streaks("2026-12-02")).toEqual([1, 0]);
  expect(await streaks("2026-12-03")).toEqual([0, 0]); // Wednesday was due
});

describe("Money", () => {
  const eur = { id: "e", name: "Hotel", amount: 108, cur: "EUR", orig: 100, cat: "Food", date: "2026-12-02", who: "Sam", account: "Card" };
  const sum = (a: ReturnType<typeof open>, k: string) => a.rows("view/all").reduce((n, r) => n + Number(r[k]), 0);
  it("splitting foreign money keeps the total, and saving the first part again changes nothing (APPS1-7)", async () => {
    day("2026-12-10");
    const a = open("money", { expenses: [eur], rates: [{ id: "r", cur: "EUR", rate: 1.08 }], settings: { currency: "USD" } });
    await a.act("edit", eur);
    await a.act("split");
    await a.set({ "/sdraft/amount": 40, "/sdraft/cat": ["Fun"] });
    await a.act("save_split");
    expect([sum(a, "amount"), sum(a, "orig")]).toEqual([108, 100]);
    expect(a.rows("expenses").find((r) => r.id !== "e")).toMatchObject({ amount: 43.2, orig: 40, cur: "EUR", who: "Sam", account: "Card" });
    await a.act("save");
    expect([sum(a, "amount"), sum(a, "orig")]).toEqual([108, 100]);
  });
  it("an expense in the main currency opens for editing with its amount", async () => {
    const row = { ...eur, amount: 12, cur: "", orig: 0 }, a = open("money", { expenses: [row] });
    await a.act("edit", row);
    expect(a.v("/draft/amount")).toBe(12);
  });
  it.each([["money", "expenses"], ["envelope-budget", "transactions"]])("%s: a bill on day 31 is logged on the last day of a short month, once; next month's spending is not this month's (APPS1-8, APPS1-16)", async (id, list) => {
    day("2026-11-29");
    const a = open(id, { bills: [{ id: "b", name: "Rent", amount: 5, day: 31, auto: true, paid: "2026-10" }], [list]: [{ id: "n", amount: 9, date: "2026-12-01" }, { id: "l", amount: 2, date: "2026-11-30" }, { id: "f", amount: 1, date: "2026-11-01" }] });
    expect(a.rows("view/month").map((r) => r.id)).toEqual(["f"]); // money spent stops at today; tomorrow's is "Coming up" (STATS)
    expect(a.v("view/s/ahead")).toBe(11);
    await a.act("post_due");
    expect(a.rows(list)).toHaveLength(3);
    day("2026-11-30");
    await a.act("post_due");
    await a.act("post_due");
    expect(a.rows(list)).toHaveLength(4);
    expect(a.rows("bills")[0].paid).toBe("2026-11");
    expect(a.rows(list)[0]).toMatchObject({ amount: 5, date: "2026-11-30" });
    expect(a.rows("view/month").map((r) => r.amount)).toEqual([5, 2, 1]);
  });
  it.each([["money", "expenses"], ["envelope-budget", "transactions"]])("%s: a bill whose day passed while Utopia was closed is logged for that month, once, on its own day", async (id, list) => {
    day("2026-11-29");
    const bill = (o: object) => ({ name: "Rent", amount: 5, day: 31, auto: true, paid: "2026-10", ...o });
    const a = open(id, { bills: [bill({ id: "end" }), bill({ id: "early", day: 5, amount: 6, paid: "2026-11" }), bill({ id: "new", paid: "" }), bill({ id: "hand", auto: false }), bill({ id: "mid", day: 12, amount: 7 })], [list]: [] });
    day("2026-12-01");
    for (let i = 0; i < 3; i++) await a.act("post_due");
    expect(a.rows(list).map((r) => [r.date, r.amount]).sort()).toEqual([["2026-11-12", 7], ["2026-11-30", 5]]);
    day("2026-12-31");
    for (let i = 0; i < 2; i++) await a.act("post_due");
    expect(a.rows(list).filter((r) => String(r.date) > "2026-12").map((r) => [r.date, r.amount]).sort()).toEqual([["2026-12-31", 5], ["2026-12-31", 5], ["2026-12-31", 6], ["2026-12-31", 7]]);
  });
  it.each(["money", "envelope-budget"])("%s: a paid bill says Paid with native digits and in another calendar (RUN-5)", (id) => {
    day("2026-12-10");
    const a = open(id), tag = (a.rt.pkg.messages as unknown as { createSurface: { components: { id: string; text: unknown }[] } }[]).flatMap((m) => m.createSurface.components).find((c) => c.id === "r_tag" && JSON.stringify(c).includes('"paid"'))!;
    for (const locale of ["en-US", "hi-IN-u-nu-deva", "en-IN-u-ca-indian"]) {
      const at = (row: object) => a.show(JSON.parse(JSON.stringify(tag.text).replace(/"@path":"(paid|day)"/g, '"@path":"/row/$1"')), {}, locale) ?? row;
      a.rt.data = { ...a.rt.data, row: { paid: "2026-12", day: 3 } };
      expect(at({}), locale).toBe("Paid");
      a.rt.data = { ...a.rt.data, row: { paid: "2026-11", day: 3 } };
      expect(at({}), locale).toBe("Late");
    }
  });
});

it("Split Bills: a group with expenses says that a new currency converts nothing (APPS1-9)", async () => {
  const a = open("split-bills", { groups: [{ id: "g", value: "Trip", currency: "USD" }, { id: "n", value: "New", currency: "USD" }], expenses: [{ id: "e", group: "Trip", amount: 100 }] });
  const says = async (id: string) => { await a.act("group_edit", { id }); return a.show(a.comp("cur_note")?.visible); };
  expect([await says("g"), await says("n")]).toEqual([true, false]);
});

it("two Undos bring a deleted row back once (APPS1-10)", async () => {
  for (const [id, list, data, gone, undo] of [
    ["food", "recipes", { recipes: [{ id: "x", name: "Soup" }], sel: { id: "x", name: "Soup" } }, "delete_recipe", "undo_delete"],
    ["my-day", "tasks", { tasks: [{ id: "x", title: "Post" }], steps: [{ id: "s", parent: "x" }], ui: { editing: "x" } }, "remove", "undo"]] as const) {
    const a = open(id, data), before = a.rt.data;
    await a.act(gone);
    expect(a.rows(list)).toHaveLength(0);
    a.rt.data = withRemoved(a.rt.data, before, a.rt.data);
    await a.act(undo);
    expect(a.rows(list), id).toHaveLength(1);
    if (id === "my-day") expect(a.rows("steps")).toHaveLength(1);
    await a.act(undo);
    expect(a.rows(list), id).toHaveLength(1);
  }
});

it.each(["billable-hours", "invoice-simple-bills"])("%s: a client owes in their own currency, and the top tile names its one (APPS1-12)", (id) => {
  const inv = { kind: "Invoice", status: "Unpaid", client: "Ada", due: "2026-12-30" };
  const a = open(id, { invoices: [{ ...inv, id: "1", currency: "EUR", amount: 50 }, { ...inv, id: "2", currency: "USD", amount: 7 }], entries: [] });
  const text = JSON.parse(JSON.stringify(a.comp("c_owes").text).replace(/"@path":"(id|name|currency)"/g, '"@path":"/row/$1"'));
  a.rt.data = { ...a.rt.data, row: { id: "c", name: "Ada", currency: "EUR" } };
  expect(String(a.show(text))).toMatch(/€50/);
  expect(a.show(a.comp("st_owed").caption)).toBe("USD");
});

it.each(["fitness", "gym-lift-log"])("%s: a record typed by mistake goes with its set, or its correction (APPS1-13)", async (id) => {
  const ex = { id: "x", name: "Press", pr: 0, e1rm: 0 }, a = open(id, { exercises: [ex, { id: "y", name: "Row", pr: 80, e1rm: 90 }], lifts: [] });
  const log = async (kg: number) => { await a.set({ "/ui/editing": "", "/draft": { name: "Press", date: "2026-12-01", kg, reps: 1, sets: 1, warm: false } }); await a.act("save_log"); return a.rows("lifts")[0]; };
  const pr = () => a.rows("exercises").map((e) => e.pr);
  await log(100);
  const wrong = await log(1000);
  expect(pr()).toEqual([1000, 80]);
  await a.set({ "/ui/editing": wrong.id, "/draft": { ...wrong, kg: 90 } });
  await a.act("save_log");
  expect(pr()).toEqual([100, 80]);
  await a.set({ "/ui/editing": (await log(1000)).id });
  await a.act("remove_log");
  expect(pr()).toEqual([100, 80]);
  expect(a.rows("exercises")[0]).toMatchObject({ e1rm: 103.3, prdate: "2026-12-01" });
});

it.each([["sleep-log", "/cfg/remind", "save_settings", "bedtime"], ["sleep-wind-down", "/cfg/remind", "save_settings", "bedtime"], ["alcohol-free-days", "/settings/remind", "settings_save", "checkin"]])("%s: the reminder is off until it is switched on, and then set (APPS1-15)", async (id, path, run, note) => {
  const set: unknown[] = [], a = open(id, undefined, (op, x) => void (op === "notify" && x.id && set.push(x.id)));
  expect([a.v(path), file(id).utopia.settings.find((s: Row) => s.path === path).default]).toEqual([false, false]);
  await a.set({ [path]: true });
  await a.act(run);
  expect(set).toContain(note);
});

describe("Calendar sync", () => {
  const ID = "planner-event-calendar", soon = "2026-12-20";
  const g = (id: string, uid = id) => ({ id, iCalUID: uid, summary: id, start: { date: soon }, end: { date: "2026-12-21" }, updated: "2026-12-01T00:00:00Z", status: "confirmed" });
  /** A calendar at Google or a CalDAV server: `held` is what it has, by gid or file; `answer` the status its DELETE gives. */
  function server(held: string[], answer = 204) {
    const calls: string[] = [];
    const native = async (op: string, x: Row) => {
      if (op !== "connector") return undefined;
      const [c, o] = String(x.use).split("."), id = String(x.gid ?? x.file ?? "");
      calls.push(`${o} ${id}`.trim());
      if (o === "list") return held.map((h) => g(h, h === "g-new" ? NEW.uid : h));
      if (o === "pull") return ["BEGIN:VCALENDAR", ...held.flatMap((h) => ["BEGIN:VEVENT", `UID:${h}`, `SUMMARY:${h}`, "DTSTART;VALUE=DATE:20261220", "LAST-MODIFIED:20261201T000000Z", "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");
      if (o === "add") { NEW.uid = String((x.event as Row).iCalUID); held.push("g-new"); return { id: "g-new" }; }
      if (o !== "remove") return undefined;
      const def = (file(ID).utopia.connectors as Connector[]).find((k) => k.id === c)!;
      const r = await callConnector({ ...def, base: "https://cal.test" } as Connector, "remove", x, { token: "t" } as never, (async () => new Response(null, { status: answer })) as never);
      if (answer === 204) held.splice(held.indexOf(id.replace(/\.ics$/, "")), 1);
      return r;
    };
    return { calls, native, held };
  }
  const NEW = { uid: "" };
  const titles = (a: ReturnType<typeof open>) => a.rows("events").map((e) => e.title);
  const del = async (a: ReturnType<typeof open>, title: string) => { await a.act("edit", a.rows("events").find((e) => e.title === title)!); await a.act("remove"); };
  beforeEach(() => day("2026-12-10"));

  it.each([["sync_google", "remove trip"], ["sync_caldav", "remove trip.ics"]])("%s: a deleted event is gone at that sync, and one brought back with Undo stays on both sides (APPS1-3, APPS1-11)", async (sync, removed) => {
    const s = server(["trip", "gym"]), a = open(ID, { events: [] }, s.native);
    await a.act(sync);
    expect(titles(a)).toEqual(["trip", "gym"]);
    const before = a.rt.data;
    await del(a, "gym");
    a.rt.data = withRemoved(a.rt.data, before, a.rt.data);
    await del(a, "trip");
    await a.act(sync);
    expect(titles(a)).toEqual(["gym"]);
    expect(s.calls.filter((c) => c.startsWith("remove"))).toEqual([removed]);
    await a.act(sync);
    expect(titles(a)).toEqual(["gym"]);
  });
  it("an event made here, sent and then deleted is deleted at Google too (NET-6)", async () => {
    const s = server([]), a = open(ID, { events: [{ id: "e1", title: "Tea", date: soon, updated: new Date().toISOString() }] }, s.native);
    await a.act("sync_google");
    await del(a, "Tea");
    await a.act("sync_google");
    expect(s.calls).toContain("remove g-new");
    expect([titles(a), s.held]).toEqual([[], []]);
  });
  it("Google's list is read to its last page, and one too long to read fails instead of looking like deletions", async () => {
    const def = (file(ID).utopia.connectors as Connector[]).find((k) => k.id === "gcal")!;
    const list = (pages: number) => callConnector({ ...def, base: "https://cal.test" }, "list", { from: "2026-01-01T00:00:00Z" }, { token: "t" } as never, (async (u: string | URL) => { const n = Number(new URL(String(u)).searchParams.get("pageToken") ?? 1); return Response.json({ items: [{ id: `e${n}` }], ...(n < pages && { nextPageToken: String(n + 1) }) }); }) as never);
    expect(await list(7)).toHaveLength(7);
    await expect(list(51)).rejects.toThrow("nothing was changed");
  });
  it.each([["sync_google", 410, "gone_g", { gid: "x" }, "add"], ["sync_caldav", 404, "gone_c", { uid: "x" }, "put mine@utopia.ics"]])("%s goes on when the other side has already lost the event (%i), and keeps the deletion when the server fails (NET-7)", async (sync, status, gone, item, sent) => {
    for (const answer of [status, 500]) {
      const s = server([], answer), a = open(ID, { events: [{ id: "mine", title: "Mine", date: soon, updated: new Date().toISOString() }], ui: { [gone]: [item] } }, s.native);
      await a.act(sync);
      expect(a.v(`/ui/${gone}`)).toEqual(answer === 500 ? [item] : []);
      if (answer !== 500) expect(s.calls).toContain(sent);
    }
  });
});
