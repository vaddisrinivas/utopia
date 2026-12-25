// Dates, months and repeats (2.8.8): each block is something a person saw go wrong. Run in three zones (New York, Kolkata,
// Lord Howe: west, half hour, half-hour daylight saving), across daylight-saving changes and year ends. All data is made up.
import { compile } from "../scripts/lib/catalog";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import { AppRuntime } from "@utopia/runtime/runtime";
import { utopiaFunctions as U } from "@utopia/runtime/functions";
import * as Cal from "@utopia/blocks/calendar";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo/fetch", () => ({ fetch: globalThis.fetch }));
vi.mock("expo-router", () => ({ router: { push: () => {} } }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
vi.setConfig({ testTimeout: 90_000 });

// nothing here draws a screen: leave the shell's renderer and system apps unloaded (the setup hook's 10 s is short on a busy Mac)
vi.mock("../src/shell/host", () => ({}));
vi.mock("../src/shell/sys/lazyApp", async (orig) => ({ ...(await orig<object>()), loadAllSysApps: async () => undefined }));
type Row = Record<string, unknown>;
const ZONES = ["America/New_York", "Asia/Kolkata", "Australia/Lord_Howe"];
const zone = process.env.TZ;
const inZone = (tz: string) => { process.env.TZ = tz; };
const call = (name: string, args: Row) => U[name].run(args, undefined as never) as never;
function open(id: string, data?: Row) {
  const sent: { op: string; args: Row }[] = [];
  const rt = new AppRuntime(compile(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))), data as never, { toast: () => {}, native: async (op, args) => { sent.push({ op, args: args as Row }); return undefined; } });
  const act = (name: string, context: Row = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
  const set = (path: string, to: unknown) => rt.run([{ set: path, to } as never], {});
  const v = <T = Row[]>(p: string) => p.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Row)?.[k], rt.data) as T;
  return { rt, act, set, v, sent };
}
afterEach(() => { vi.useRealTimers(); store.clear(); });
afterAll(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });

describe.each(ZONES)("E1 saving a repeating event keeps its past (%s)", (tz) => {
  const series = { id: "s1", title: "Sync", date: "2026-12-01", time: "10:00", mins: 30, rule: "FREQ=WEEKLY", tz: "", kind: "0", lead: "none", lead2: "none" };
  const event = (a: ReturnType<typeof open>) => a.v("events").find((e) => e.id === "s1")!;
  it("an imported series edited at a later date still starts where it did", async () => {
    inZone(tz);
    const a = open("planner-event-calendar");
    await a.set("/events", [series]);
    await a.act("edit", { id: "s1", occ: "2027-01-05" });
    await a.set("/draft/title", "Weekly sync");
    await a.act("save");
    expect(event(a)).toMatchObject({ title: "Weekly sync", date: "2026-12-01" });
  });
  it("a new date in the series editor moves the series by that much, for imported and in-app repeats", async () => {
    inZone(tz);
    for (const s of [series, { ...series, rule: "", repeat: "week" }]) {
      const a = open("planner-event-calendar");
      await a.set("/events", [s]);
      await a.act("edit", { id: "s1", occ: "2027-01-05" });
      await a.set("/draft/date", "2027-01-06");
      await a.act("save");
      expect(event(a).date).toBe("2026-12-02");
    }
  });
});

describe.each(ZONES)("E7 editing a repeating expense does not bring posted months back (%s)", (tz) => {
  it("keeps the next date when only the note changes", async () => {
    inZone(tz);
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-05-10T12:00:00") });
    const a = open("split-bills");
    await a.set("/ui/g", "Flat 12");
    await a.act("new");
    await a.set("/draft/what", "Rent"); await a.set("/draft/amount", 100); await a.set("/draft/payer", ["Me"]);
    await a.set("/draft/date", "2027-01-05"); await a.set("/draft/repeat", ["monthly"]);
    await a.act("save");
    const rent = () => a.v("expenses").find((e) => e.what === "Rent" && e.repeat === "monthly")!;
    await a.rt.run([{ patch: "/expenses", id: rent().id, with: { next: "2027-05-05" } } as never], {}); // posted up to April
    await a.act("edit", { id: rent().id });
    await a.set("/draft/note", "paid by transfer");
    await a.act("save");
    expect(rent().next).toBe("2027-05-05");
    await a.act("edit", { id: rent().id });
    await a.set("/draft/date", "2027-01-20"); // a new day of the month counts from the next unposted one
    await a.act("save");
    expect(rent().next).toBe("2027-05-20");
  });
});

const EVERY_MONTH = [["chore-wheel", "chores", "date"], ["advent-tasks", "activities", "day"], ["focus-deep-sessions", "sessions", "date"], ["goal-small-wins", "wins", "date"], ["moving-checklist", "tasks", "when"], ["stretch-routine", "stretches", "date"]] as const;
describe.each(ZONES)("E12 a monthly repeat on the 31st stays on the month's end (%s)", (tz) => {
  it.each(EVERY_MONTH)("%s: January, February, March, April", async (id, list, key) => {
    inZone(tz);
    const a = open(id);
    await a.set(`/${list}`, [{ id: "r1", [key]: "2027-01-31", repeat: "Monthly", done: true, name: "Rent", activity: "Rent", topic: "Rent", win: "Rent", task: "Rent" }]);
    let row = "r1";
    for (let i = 0; i < 3; i++) {
      await a.act("after_toggle", { id: row, v: false });
      row = String(a.v(list).find((r) => r.id !== "r1" && !a.v(list).some((o) => String(o[key]) > String(r[key])))!.id);
    }
    expect(a.v(list).map((r) => r[key]).sort()).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });
  it("split-bills: posting rent month after month stays on the month's end, also for a series already drifted to the 28th", async () => {
    inZone(tz);
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-31T12:00:00") });
    const a = open("split-bills");
    await a.set("/ui/g", "Flat 12");
    await a.act("new");
    await a.set("/draft/what", "Rent"); await a.set("/draft/amount", 100); await a.set("/draft/payer", ["Me"]);
    await a.set("/draft/date", "2026-12-31"); await a.set("/draft/repeat", ["monthly"]);
    await a.act("save");
    const rent = () => a.v("expenses").find((e) => e.what === "Rent" && e.repeat === "monthly")!;
    const nexts = [rent().next];
    for (const today of ["2027-01-31", "2027-02-28", "2027-03-31"]) {
      vi.setSystemTime(new Date(`${today}T12:00:00`));
      await a.set("/ui/today", today); // the clock moved: have the screen work out what is due again
      await a.act("post_due");
      nexts.push(rent().next);
    }
    expect(nexts).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
    await a.rt.run([{ patch: "/expenses", id: rent().id, with: { next: "2027-04-28" } } as never], {});
    vi.setSystemTime(new Date("2027-04-28T12:00:00"));
    await a.set("/ui/today", "2027-04-28");
    await a.act("post_due");
    expect(rent().next).toBe("2027-05-31"); // not a second April
  });
  it("my-day: a monthly task ticked twice goes 31 Jan, 28 Feb, 31 Mar", async () => {
    inZone(tz);
    const a = open("my-day");
    await a.set("/tasks", [{ id: "t1", title: "Rent", due: "2027-01-31", repeat: "month", done: false, remind: false }]);
    const due = () => a.v("tasks").find((t) => t.id === "t1")!.due;
    await a.act("toggle", { id: "t1" });
    expect(due()).toBe("2027-02-28");
    await a.act("toggle", { id: "t1" });
    expect(due()).toBe("2027-03-31");
  });
});

describe("E11 budget months are the person's own months", () => {
  // [zone, the instant, the month it is there]
  it.each([["Asia/Kolkata", "2026-12-31T19:00:00Z", "2027-01"], ["America/New_York", "2027-01-01T02:00:00Z", "2026-12"], ["Australia/Lord_Howe", "2027-03-31T14:00:00Z", "2027-04"]])("%s at %s is %s", (tz, now, month) => {
    inZone(tz);
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
    const spent = [{ cat: "Food", amount: 40, date: `${month}-01` }];
    expect((call("rollover", { list: [{ cat: "Food", limit: 100 }], spent }) as Row[])[0]).toMatchObject({ spent: 40, available: 60 });
    expect((call("targets", { list: [{ name: "Car", goal: 100, by: month }] }) as Row[])[0].monthly).toBe(100);
  });
});

describe("E2 a repeating event written in UTC shows on the right days", () => {
  const ics = (start: string, rule: string, more = "") => `BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:u\nDTSTART:${start}\nDTEND:${start.slice(0, 9)}${String(+start.slice(9, 11) + 1).padStart(2, "0")}0000Z\nRRULE:${rule}\n${more}SUMMARY:Call\nEND:VEVENT\nEND:VCALENDAR`;
  const days = (text: string, tz: string, from: string, to: string) => Cal.occurrences(Cal.readIcs(text, tz), from, to, tz).map((o) => `${o.date} ${o.time}`);
  it("Monday evening UTC is Tuesday morning in India, every week, over the year end", () => {
    inZone("Asia/Kolkata");
    expect(days(ics("20261221T200000Z", "FREQ=WEEKLY;BYDAY=MO;COUNT=3"), "Asia/Kolkata", "2026-12-01", "2027-01-31")).toEqual(["2026-12-22 01:30", "2026-12-29 01:30", "2027-01-05 01:30"]);
  });
  it("Monday early UTC is Sunday evening in New York, before and after the clocks change", () => {
    inZone("America/New_York");
    expect(days(ics("20270308T013000Z", "FREQ=WEEKLY;BYDAY=MO;COUNT=2", "EXDATE:20270322T013000Z\n"), "America/New_York", "2027-03-01", "2027-03-31")).toEqual(["2027-03-07 20:30", "2027-03-14 21:30"]);
  });
  it("monthly by day number crosses the month end on Lord Howe", () => {
    inZone("Australia/Lord_Howe");
    expect(days(ics("20261231T200000Z", "FREQ=MONTHLY;BYMONTHDAY=31;COUNT=2"), "Australia/Lord_Howe", "2026-12-01", "2027-02-28")).toEqual(["2027-01-01 07:00", "2027-02-01 07:00"]);
  });
  it("a series whose day does not change, or that names no days, stays in the person's own zone", () => {
    inZone("Asia/Kolkata");
    expect(Cal.readIcs(ics("20261221T200000Z", "FREQ=DAILY"), "Asia/Kolkata")[0]).toMatchObject({ date: "2026-12-22", time: "01:30", tz: "Asia/Kolkata" });
    expect(Cal.readIcs(ics("20261221T100000Z", "FREQ=WEEKLY;BYDAY=MO"), "Asia/Kolkata")[0]).toMatchObject({ date: "2026-12-21", time: "15:30", tz: "Asia/Kolkata" });
  });
});

describe.each(ZONES)("E3 Outlook's zone names are real zones (%s)", (tz) => {
  const ics = (zoneName: string, start: string, extra = "") => `BEGIN:VCALENDAR\nVERSION:2.0\n${extra}BEGIN:VEVENT\nUID:o\nDTSTART;TZID="${zoneName}":${start}\nDTEND;TZID="${zoneName}":${start.slice(0, 9)}235900\nSUMMARY:Invite\nEND:VEVENT\nEND:VCALENDAR`;
  const utc = (text: string) => { const e = Cal.readIcs(text, tz)[0]; return new Date(Cal.instant(String(e.date), String(e.time), String(e.tz))).toISOString().slice(0, 16); };
  it("by name, in winter and summer", () => {
    inZone(tz);
    expect(utc(ics("India Standard Time", "20261231T100000"))).toBe("2026-12-31T04:30");
    expect(utc(ics("Eastern Standard Time", "20261231T100000"))).toBe("2026-12-31T15:00");
    expect(utc(ics("Eastern Standard Time", "20270701T100000"))).toBe("2027-07-01T14:00");
    expect(utc(ics("W. Europe Standard Time", "20270701T100000"))).toBe("2027-07-01T08:00");
  });
  it("a name of its own is read from the file's VTIMEZONE", () => {
    inZone(tz);
    const vtz = "BEGIN:VTIMEZONE\nTZID:Customized Time Zone\nBEGIN:STANDARD\nDTSTART:16010101T000000\nTZOFFSETFROM:+0545\nTZOFFSETTO:+0545\nEND:STANDARD\nEND:VTIMEZONE\n";
    expect(utc(ics("Customized Time Zone", "20261231T100000", vtz))).toBe("2026-12-31T04:15");
  });
});

describe.each(ZONES)("E6 importing the phone calendar keeps one copy of a repeating event (%s)", (tz) => {
  it("one row per showing becomes one series, and a second import adds nothing", () => {
    inZone(tz);
    const rows = ["2026-12-21", "2026-12-28", "2027-01-04"].map((d) => ({ id: "7", title: "Weekly", start: `${d}T10:00:00.000Z`, end: `${d}T11:00:00.000Z`, rule: "FREQ=WEEKLY", updated: "" }));
    const got = Cal.fromDevice(rows, tz);
    const one = Cal.mergeSync([], got, "device", "", "", true);
    expect(one.events).toHaveLength(1);
    expect(one.events[0].date).toBe("2026-12-21");
    expect(Cal.mergeSync(one.events, got, "device", "2026-12-21T00:00:00Z", "", true).events).toHaveLength(1);
    expect(Cal.mergeSync([], [...got, ...got], "device", "", "", true).events).toHaveLength(1);
    const moved = [{ uid: "m", date: "2027-01-04", time: "10:00" }, { uid: "m", date: "2027-01-11", time: "10:00" }]; // two single showings, no series
    expect(Cal.mergeSync([], moved, "ics", "", "", true).events).toHaveLength(2);
  });
});

describe.each(ZONES)("E16 untick and tick again adds the next one once (%s)", (tz) => {
  it.each(EVERY_MONTH)("%s", async (id, list, key) => {
    inZone(tz);
    const a = open(id);
    await a.set(`/${list}`, [{ id: "r1", [key]: "2026-12-30", repeat: "Weekly", done: true, name: "Bins", activity: "Bins", topic: "Bins", win: "Bins", task: "Bins" }]);
    await a.act("after_toggle", { id: "r1", v: false });
    await a.act("after_toggle", { id: "r1", v: false });
    expect(a.v(list).map((r) => r[key]).sort()).toEqual(["2026-12-30", "2027-01-06"]);
  });
});

describe.each(ZONES)("E8 a published all-day date stays that date (%s)", (tz) => {
  it("is a DATE, and ends the day after its last", async () => {
    inZone(tz);
    const { toIcs } = await import("@utopia/sync/feed");
    const p = { title: "Days", type: "event", updated: 0, fields: { title: "text", date: "date", end: "date" }, formats: { ics: true }, items: [{ id: "1", title: "Holiday", date: "2026-12-31" }, { id: "2", title: "Trip", date: "2026-12-31", end: "2027-01-02" }] };
    const text = toIcs(p as never, "https://x.test/c.ics");
    expect(text).toContain("DTSTART;VALUE=DATE:20261231\r\nSUMMARY:Holiday");
    expect(text).toContain("DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270103");
  });
});

describe.each(ZONES)("E13 a dragged day block takes its reminder along (%s)", (tz) => {
  it("is scheduled again at the new time", async () => {
    inZone(tz);
    const a = open("planner-day-blocks");
    await a.set("/blocks", [{ id: "b1", title: "Gym", day: "2026-12-31", start: "07:00", mins: 60, lead: "600", repeat: "", done: false }]);
    await a.set("/ui/drop", { id: "b1", occ: "2026-12-31", date: "2027-01-02", time: "18:00" });
    await a.act("moved");
    const n = a.sent.find((s) => s.op === "notify")!;
    expect(n.args.id).toBe("ev-b1");
    expect(new Date(String(n.args.at)).getTime()).toBe(new Date("2027-01-02T17:50").getTime());
  });
});

describe.each(ZONES)("E14 add to calendar on the web keeps what was entered (%s)", (tz) => {
  it("keeps the repeat, the whole day, the place and a two-line note", async () => {
    inZone(tz);
    await import("@utopia/native/calendarContacts");
    const { natives } = await import("@utopia/native/registry");
    let href = "";
    vi.stubGlobal("document", { createElement: () => ({ set href(v: string) { href = v; }, click: () => {} }) });
    await natives.get("addEvent")!.run!({ a: { title: "Bins", at: "2026-12-31T09:00", allDay: true, rule: "FREQ=WEEKLY", place: "Yard", notes: "blue\nthen green" }, web: true } as never);
    vi.unstubAllGlobals();
    const [e] = Cal.readIcs(decodeURIComponent(href.slice(href.indexOf(",") + 1)), tz);
    expect(e).toMatchObject({ title: "Bins", date: "2026-12-31", time: "", rule: "FREQ=WEEKLY", place: "Yard", notes: "blue\nthen green" });
  });
});

describe.each(ZONES)("E15 a week's holiday from the phone covers the week (%s)", (tz) => {
  it("iOS style (local midnight to the last second) and Android style (UTC midnights)", () => {
    inZone(tz);
    const ios = { id: "h", title: "Holiday", allDay: true, start: new Date(2026, 11, 28).toISOString(), end: new Date(2027, 0, 3, 23, 59, 59).toISOString() };
    const android = { id: "a", title: "Holiday", allDay: true, start: "2026-12-28T00:00:00.000Z", end: "2027-01-04T00:00:00.000Z" };
    for (const x of [ios, android]) expect(Cal.fromDevice([x], tz)[0]).toMatchObject({ date: "2026-12-28", end: "2027-01-03", time: "" });
    const day = { id: "d", title: "Day", allDay: true, start: new Date(2027, 2, 14).toISOString(), end: new Date(2027, 2, 14, 23, 59, 59).toISOString() };
    expect(Cal.fromDevice([day], tz)[0]).toMatchObject({ date: "2027-03-14" });
    expect(Cal.fromDevice([day], tz)[0].end).toBeUndefined();
  });
});

describe.each(ZONES)("E10 an item the assistant adds is dated like any other (%s)", (tz) => {
  it("has a text timestamp", async () => {
    inZone(tz);
    const { library } = await import("@utopia/device/device");
    const { editList } = await import("@utopia/ai/agent");
    library.install(compile(JSON.parse(readFileSync("apps/book-notes.utopia.json", "utf8"))) as never);
    expect(editList({ app: "book-notes", list: "notes", add: { text: "x" } }).ok).toBe(true);
    expect((library.data("book-notes")!.notes as Row[]).at(-1)!.at).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
  });
});

describe("E9 day charts count a note on the person's own day", () => {
  it.each([["Asia/Kolkata", "2026-12-31T20:30:00Z", "1/1"], ["America/New_York", "2027-01-01T02:00:00Z", "12/31"], ["Australia/Lord_Howe", "2027-04-03T14:00:00Z", "4/4"]])("%s, %s counts on %s", (tz, at, label) => {
    inZone(tz);
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(at) });
    const rows = call("daily", { list: [{ at }, { at: Date.parse(at) }, { at: `${new Date(at).getFullYear()}-${String(new Date(at).getMonth() + 1).padStart(2, "0")}-${String(new Date(at).getDate()).padStart(2, "0")}` }], date: "at", days: 3 }) as Row[];
    expect(rows.at(-1)).toEqual({ label, value: 3 });
  });
});

describe.each(ZONES)("E18 a repeat's end date from the phone does not slip a day (%s)", (tz) => {
  it("reads back the date it was written with", async () => {
    inZone(tz);
    vi.resetModules();
    const until = new Date("2026-12-31T23:59:59").toISOString();
    vi.doMock("expo-calendar/legacy", () => ({ Frequency: {}, EntityTypes: { EVENT: "event" }, requestCalendarPermissionsAsync: async () => ({ status: "granted" }), getCalendarsAsync: async () => [{ id: "c" }], getEventsAsync: async () => [{ id: "1", title: "x", startDate: "2026-12-01T12:00:00Z", endDate: "2026-12-01T13:00:00Z", recurrenceRule: { frequency: "weekly", endDate: until } }] }));
    await import("@utopia/native/calendarContacts");
    const { natives } = await import("@utopia/native/registry");
    const got = (await natives.get("events")!.run!({ a: {}, web: false } as never)) as Row[];
    expect(got[0].rule).toBe("FREQ=WEEKLY;UNTIL=20261231");
  });
});

describe.each(ZONES)("E6 a repeat's days survive Android's calendar, which expo-calendar reads and writes without them (%s)", (tz) => {
  it("Monday, Wednesday and Friday come back, and go out again with the same last day", async () => {
    inZone(tz);
    vi.resetModules();
    const end = new Date("2026-12-31T23:59:59").toISOString().replace(/[-:]|\.\d+/g, ""), insertEvent = vi.fn((_e: { rule: string }) => true);
    vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined, requireNativeView: () => () => null, requireOptionalNativeModule: (n: string) => (n === "UtopiaVoice" ? { eventRules: (ids: string[]) => ({ [ids[0]!]: `FREQ=WEEKLY;INTERVAL=2;UNTIL=${end};BYDAY=MO,WE,FR` }), insertEvent } : null) }));
    const none = { recurrenceRule: undefined }, twoWeekly = { recurrenceRule: { frequency: "weekly", interval: 2 } }, at = { title: "Standup", startDate: "2026-12-28T14:00:00Z", endDate: "2026-12-28T14:30:00Z" };
    vi.doMock("expo-calendar/legacy", () => ({ Frequency: {}, EntityTypes: { EVENT: "event" }, requestCalendarPermissionsAsync: async () => ({ status: "granted" }), getCalendarsAsync: async () => [{ id: "c" }], getEventsAsync: async () => [{ id: "7", ...at, ...twoWeekly }, { id: "8", ...at, ...none }], createEventInCalendarAsync: async () => ({ action: "done" }) }));
    await import("@utopia/native/calendarContacts");
    const { natives } = await import("@utopia/native/registry");
    const got = (await natives.get("events")!.run!({ a: {}, web: false } as never)) as Row[], rule = "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;UNTIL=20261231";
    expect(got.map((e) => e.rule)).toEqual([rule, ""]);
    await natives.get("addEvent")!.run!({ a: { title: "Standup", at: "2026-12-28T09:00", rule }, web: false } as never);
    expect(insertEvent.mock.calls[0]![0].rule).toBe(`FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;UNTIL=${end}`);
  });
});

describe("E20 one AI request counts once, however often it is retried", () => {
  it("two 429s then an answer use one of the day's requests", async () => {
    vi.resetModules();
    process.env.EXPO_PUBLIC_UTOPIA_BUILD = JSON.stringify({ v: 1, name: "t", features: {}, limits: { aiPerDay: 1 }, controls: {} });
    let n = 0;
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(++n < 3 ? { error: { message: "busy" } } : { choices: [{ message: { content: "ok" } }] }), { status: n < 3 ? 429 : 200 }));
    vi.useFakeTimers();
    const { client } = await import("@utopia/ai/ai");
    const reply = client("k", "m", "https://x.test/v1")!.reply([{ role: "user", content: "hi" }], "low");
    reply.catch(() => {});
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(reply).resolves.toBe("ok");
    delete process.env.EXPO_PUBLIC_UTOPIA_BUILD;
    vi.unstubAllGlobals();
  });
});

describe("E19 the assistant does not say Removed for an item that is not there", () => {
  it("refuses an unknown id", async () => {
    const { library } = await import("@utopia/device/device");
    const { editList } = await import("@utopia/ai/agent");
    library.install(compile(JSON.parse(readFileSync("apps/book-notes.utopia.json", "utf8"))) as never);
    expect(editList({ app: "book-notes", list: "notes", remove: "no-such" })).toMatchObject({ ok: false });
  });
});

describe.each(ZONES)("B13 addDays answers in the person's own days (%s)", (tz) => {
  it("reads a clock time as local, crosses a year end and a clock change, and still refuses no date", () => {
    inZone(tz);
    expect(call("addDays", { date: "2026-12-31T01:00", days: 0 })).toBe("2026-12-31");
    expect(call("addDays", { date: "2026-12-31T23:30", days: 1 })).toBe("2027-01-01");
    expect(call("addDays", { date: "2027-03-13", days: 2 })).toBe("2027-03-15");
    expect(() => call("addDays", { date: "nonsense", days: 1 })).toThrow(RangeError); // as before: an error, not a made-up day
    expect(() => call("addDays", { date: "", days: 1 })).toThrow(RangeError);
  });
});

describe.each(ZONES)("imported repeats keep their last showing and their length (%s)", (tz) => {
  const ics = (body: string) => `BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:x\n${body}\nSUMMARY:x\nEND:VEVENT\nEND:VCALENDAR`;
  it("an UNTIL written as an instant counts in the event's own zone", () => {
    inZone(tz);
    const e = Cal.readIcs(ics('DTSTART;TZID=Asia/Kolkata:20261230T013000\nRRULE:FREQ=DAILY;UNTIL=20261231T200000Z'), tz);
    expect(Cal.occurrences(e, "2026-12-01", "2027-02-01", "Asia/Kolkata").map((o) => o.date)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });
  it("an all-day event given by DURATION covers all its days", () => {
    inZone(tz);
    expect(Cal.readIcs(ics("DTSTART;VALUE=DATE:20261230\nDURATION:P3D"), tz)[0]).toMatchObject({ date: "2026-12-30", end: "2027-01-01" });
  });
  it("the Mac's UNTIL in seconds still repeats", () => {
    inZone(tz);
    const until = Math.floor(Date.parse("2027-01-13T12:00:00Z") / 1000);
    expect(Cal.ruleDates(Cal.parseRule(`FREQ=WEEKLY;UNTIL=${until}`)!, "2026-12-30", "2027-03-01")).toEqual(["2026-12-30", "2027-01-06", "2027-01-13"]);
  });
});

describe.each(ZONES)("a missing date does not stop the save or the tick (%s)", (tz) => {
  it.each(EVERY_MONTH)("%s: a repeating row with no date still gets its next one", async (id, list, key) => {
    inZone(tz);
    const a = open(id);
    await a.set(`/${list}`, [{ id: "r1", [key]: "", repeat: "Weekly", done: true, name: "Bins", activity: "Bins", topic: "Bins", win: "Bins", task: "Bins" }]);
    await a.act("after_toggle", { id: "r1", v: false });
    expect(a.rt.failures.filter((x) => !x.startsWith("computed "))).toEqual([]); // the tick itself; a date column may still be loading
    expect(a.v(list)).toHaveLength(2);
  });
  it("an edit to an expense that does not repeat, and to a series with no end date, is saved", async () => {
    inZone(tz);
    const a = open("split-bills");
    await a.set("/ui/g", "Flat 12");
    await a.act("new");
    await a.set("/draft/what", "Taxi"); await a.set("/draft/amount", 10); await a.set("/draft/payer", ["Me"]);
    await a.act("save");
    await a.act("edit", { id: a.v("expenses").find((e) => e.what === "Taxi")!.id });
    await a.set("/draft/what", "Cab");
    await a.act("save");
    expect(a.v("expenses").some((e) => e.what === "Cab")).toBe(true);
    const c = open("planner-event-calendar");
    await c.set("/events", [{ id: "s1", title: "Sync", date: "2026-12-01", end: "", time: "10:00", mins: 30, repeat: "week", tz: "", kind: "0", lead: "none", lead2: "none" }]);
    await c.act("edit", { id: "s1", occ: "2026-12-08" });
    await c.set("/draft/title", "Weekly");
    await c.act("save");
    expect(c.v("events").find((e) => e.id === "s1")).toMatchObject({ title: "Weekly", date: "2026-12-01" });
  });
});
