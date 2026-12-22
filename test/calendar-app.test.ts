// The flagship Calendar app (apps/planner-event-calendar.utopia.json), driven through its own actions: quick add in plain words,
// saving and repeating events, coloured calendars, the .ics file, old Event Calendar data carried into this version, and Day Blocks
// brought in from the app it replaces. All data is made up.
import { compile } from "../scripts/lib/catalog";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import { runJs } from "@utopia/tools/chef-g-p-jsrun";
import { lint, type UtopiaPackage } from "@utopia/runtime/package";
import { parseV1 as parsePackage } from "./support/v1";
import { registerTools } from "@utopia/runtime/toolhost";
import { AppRuntime } from "@utopia/runtime/runtime";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
vi.setConfig({ testTimeout: 90_000 }); // an action that edits many events recomputes the whole app after each step
registerTools({ apps: () => [], group: () => undefined, run: () => null, js: (code, globals, busy, limit) => runJs(code, { globals, busy, ...limit }) });

type Row = Record<string, unknown>;
const ID = "planner-event-calendar";
const load = (id: string) => compile(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const t0 = new Date(), today = ymd(t0), soon = ymd(new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + 2));
let shared: Row[], toasts: string[];

function open(host: Record<string, unknown> = {}, data?: Row) {
  const sent: Row[] = [];
  const rt = new AppRuntime(load(ID), data as never, {
    toast: (m) => toasts.push(m),
    linked: () => ({ "planner-day-blocks": { blocks: shared } }) as never,
    native: async (op, args) => { sent.push({ op, args }); return undefined; },
    ...host,
  });
  const act = (name: string, context: Row = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
  const set = (path: string, to: unknown) => rt.run([{ set: path, to } as never], {});
  const v = (p: string) => p.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Row)?.[k], rt.data);
  return { rt, act, set, v, sent };
}

beforeEach(() => {
  store.clear();
  toasts = [];
  shared = [];
});

describe("Calendar", () => {
  it("is a clean data-only file, and the app it grew from keeps its id and its shared list", () => {
    const pkg = load(ID);
    expect(pkg.utopia.id).toBe("planner-event-calendar");
    expect(pkg.utopia.shares).toContain("events");
    expect(pkg.utopia.permissions).not.toContain("ai"); // quick add reads the sentence itself, no AI
    expect(lint(pkg, (id) => (id === "planner-day-blocks" ? load(id) : undefined))).toEqual([]);
  });

  it("opens with real sample data: colours, repeats, a task, an invite", () => {
    const a = open();
    const events = a.v("events") as Row[];
    expect(events.length).toBeGreaterThan(10);
    expect((a.v("calendars") as Row[]).map((c) => c.name)).toEqual(["Personal", "Work", "Family", "Health", "Social", "Focus"]);
    expect(events.some((e) => e.task) && events.some((e) => e.invite) && events.some((e) => e.repeat)).toBe(true);
    expect((a.v("view/upcoming") as Row[]).some((o) => o.title === "Team stand-up")).toBe(true); // the weekday repeat reaches this week
    expect(a.v("view/invN")).toBe(1);
    expect(a.v("view/invTab")).toBe("Invites (1)");
  });

  describe("quick add reads a sentence", () => {
    const quick = async (sentence: string, host = {}) => {
      const a = open(host);
      await a.set("/ui/qa", sentence);
      await a.act("quick_add");
      expect(a.rt.failures).toEqual([]);
      return a;
    };

    it("finds the title, day, time, length and place, then opens the form to check", async () => {
      const a = await quick("Lunch with Sam Friday 1pm at Bistro for 90 min");
      expect(a.rt.current).toBe("event");
      expect(a.v("draft")).toMatchObject({ title: "Lunch with Sam", time: "13:00", mins: 90, place: "Bistro", repeat: [""] });
      const day = new Date(`${a.v("draft/date")}T12:00`);
      expect(day.getDay()).toBe(5);
      expect(+day).toBeGreaterThanOrEqual(+new Date(`${today}T12:00`));
      expect(+day - +new Date(`${today}T12:00`)).toBeLessThan(7 * 864e5);
    });

    it("reads repeats, a calendar tag and 'tomorrow'", async () => {
      const a = await quick("Standup every weekday 9:30 for 15m #work");
      expect(a.v("draft")).toMatchObject({ title: "Standup", time: "09:30", mins: 15, repeat: ["week"], raw: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", kind: ["1"] });
      const b = await quick("Dentist tomorrow at 3");
      expect(b.v("draft")).toMatchObject({ title: "Dentist", time: "15:00", date: ymd(new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + 1)) });
    });

    it("a sentence with no time is an all-day event on the day you are looking at, and saving it lists it", async () => {
      const a = await quick("Pay rent monthly");
      expect(a.v("draft")).toMatchObject({ title: "Pay rent", time: "", repeat: ["month"], date: today, lead: ["none"] });
      const before = (a.v("events") as Row[]).length;
      await a.act("save");
      expect(a.rt.current).toBe("home");
      expect((a.v("events") as Row[]).length).toBe(before + 1);
      expect((a.v("events") as Row[]).at(-1)).toMatchObject({ title: "Pay rent", repeat: "month", kind: "0" });
    });

    it("asks for a sentence when there is none", async () => {
      const a = open();
      await a.act("quick_add");
      expect(toasts.at(-1)).toMatch(/^Type what and when/);
      expect(a.rt.current).toBe("home");
    });
  });

  it("makes, edits and deletes an event, with its reminders", async () => {
    const a = open();
    await a.act("new");
    expect(a.rt.current).toBe("event");
    expect(a.v("draft")).toMatchObject({ date: today, mins: 60, kind: ["0"], lead: ["3600"] }); // the settings.* defaults
    await a.act("save");
    expect(toasts.at(-1)).toBe("Give it a title");
    await a.set("/draft/title", "Pottery");
    await a.set("/draft/date", soon); // a date ahead, so its reminder is due whatever time the test runs
    await a.set("/draft/time", "14:00");
    await a.set("/draft/kind", ["4"]);
    await a.act("save");
    const made = (a.v("events") as Row[]).find((e) => e.title === "Pottery")!;
    expect(made).toMatchObject({ date: soon, time: "14:00", kind: "4", lead: "3600" });
    expect(a.sent.some((s) => s.op === "notify" && (s.args as Row)?.id === `ev-${made.id}`)).toBe(true);
    await a.set("/ui/day", soon);
    expect((a.v("view/day") as Row[]).map((o) => o.title)).toContain("Pottery");
    await a.act("edit", { id: made.id });
    expect(a.v("draft/title")).toBe("Pottery");
    await a.set("/draft/title", "Pottery class");
    await a.act("save");
    expect((a.v("events") as Row[]).find((e) => e.id === made.id)?.title).toBe("Pottery class");
    await a.act("edit", { id: made.id });
    await a.act("duplicate");
    expect((a.v("events") as Row[]).some((e) => e.title === "Pottery class (copy)")).toBe(true);
    await a.act("edit", { id: made.id });
    await a.act("remove");
    expect((a.v("events") as Row[]).some((e) => e.id === made.id)).toBe(false);
    expect(toasts.at(-1)).toBe("Event deleted");
    expect(a.rt.failures).toEqual([]);
  });

  it("skips one date of a repeating event and moves another", async () => {
    const a = open();
    const yoga = (a.v("events") as Row[]).find((e) => e.title === "Yoga class")!;
    const dates = () => (a.v("view/upcoming") as Row[]).filter((o) => o.title === "Yoga class").map((o) => o.date as string);
    const first = dates()[0];
    await a.act("edit", { id: yoga.id, occ: first });
    await a.act("skip_one");
    expect(dates()).not.toContain(first);
    expect(dates().length).toBeGreaterThan(3);
    const second = dates()[0];
    await a.act("edit", { id: yoga.id, occ: second });
    await a.set("/draft/time", "07:00");
    await a.act("save_one");
    expect((a.v("view/upcoming") as Row[]).find((o) => o.title === "Yoga class" && o.date === second)?.time).toBe("07:00");
    expect(a.rt.failures).toEqual([]);
  });

  it("dragging a block in the grid moves that date", async () => {
    const a = open();
    const lunch = (a.v("events") as Row[]).find((e) => e.title === "Team lunch")!;
    await a.set("/ui/drop", { id: lunch.id, occ: lunch.date, date: lunch.date, time: "13:15", mins: 90 });
    await a.act("moved");
    expect((a.v("events") as Row[]).find((e) => e.id === lunch.id)).toMatchObject({ date: lunch.date, time: "13:15", mins: 90 });
    expect(a.rt.failures).toEqual([]);
  });

  it("keeps calendars with a colour each: add, rename, remove (its events move to the first), no more than eight", async () => {
    const a = open();
    await a.act("new_cal");
    await a.act("save_cal");
    expect(toasts.at(-1)).toBe("Give the calendar a name");
    await a.set("/ui/cal/name", "Kids");
    await a.act("save_cal");
    const kids = (a.v("calendars") as Row[]).find((c) => c.name === "Kids")!;
    expect(kids).toMatchObject({ id: "6", value: "6", label: "🔷 Kids" });
    await a.act("edit_cal", { id: "6", name: "Kids" });
    await a.set("/ui/cal/name", "Children");
    await a.act("save_cal");
    expect((a.v("calendars") as Row[]).find((c) => c.id === "6")?.label).toBe("🔷 Children");
    await a.act("new_cal");
    await a.set("/ui/cal/name", "Garden");
    await a.act("save_cal");
    await a.act("new_cal");
    await a.set("/ui/cal/name", "Ninth");
    await a.act("save_cal");
    expect(toasts.at(-1)).toMatch(/^Eight calendars is the most/);
    expect(a.v("calendars") as Row[]).toHaveLength(8);
    await a.act("new");
    await a.set("/draft/title", "School run");
    await a.set("/draft/kind", ["6"]);
    await a.act("save");
    await a.act("del_cal", { id: "0" });
    expect(toasts.at(-1)).toMatch(/^The first calendar stays/);
    await a.act("del_cal", { id: "6" });
    expect((a.v("calendars") as Row[]).some((c) => c.id === "6")).toBe(false);
    expect((a.v("events") as Row[]).find((e) => e.title === "School run")?.kind).toBe("0");
    expect(a.rt.failures).toEqual([]);
  });

  it("filters by calendar: none chosen shows all", async () => {
    const a = open();
    const all = (a.v("view/upcoming") as Row[]).length;
    await a.set("/ui/f", ["1"]);
    const work = a.v("view/upcoming") as Row[];
    expect(work.length).toBeGreaterThan(0);
    expect(work.length).toBeLessThan(all);
    expect(work.every((o) => o.kind === "1")).toBe(true);
    await a.act("all_kinds");
    expect((a.v("view/upcoming") as Row[]).length).toBe(all);
  });

  it("exports every event as an .ics file", async () => {
    const a = open();
    await a.act("ics_out");
    const file = a.sent.find((s) => s.op === "shareFile")!.args as Row;
    expect(file).toMatchObject({ name: "calendar.ics", mime: "text/calendar" });
    expect(String(file.text)).toContain("BEGIN:VCALENDAR");
    expect(String(file.text)).toContain("SUMMARY:Dentist");
  });

  it("plans a day: free time, tasks and a focus block", async () => {
    const a = open();
    expect(a.v("view/planFree")).toEqual(expect.any(Array));
    await a.act("new_focus");
    expect(a.rt.current).toBe("event");
    expect(a.v("draft")).toMatchObject({ title: "Focus block", kind: ["5"], task: true, date: today });
    await a.act("save");
    expect((a.v("view/dayTasks") as Row[]).map((o) => o.title)).toContain("Focus block");
    expect(a.v("view/s/tasksDay")).toBeGreaterThan(0);
  });
});

describe("what it replaces", () => {
  /** The Event Calendar a person had before: no calendars list, no settings, kinds were words, the email and second zone lived in `ui`. */
  const OLD: Row = {
    events: [
      { id: "o1", title: "Dentist", date: "2026-12-09", time: "10:00", mins: 45, kind: "Health", place: "Clinic", repeat: "", lead: "3600", task: false, done: false, notes: "Bring the letter." },
      { id: "o2", title: "Team lunch", date: "2026-12-11", time: "12:30", mins: 90, kind: "Work", place: "", repeat: "", lead: "3600", task: false, done: false, notes: "" },
      { id: "o3", title: "Gym", date: "2026-12-12", time: "07:00", mins: 60, kind: "Fitness", place: "", repeat: "week", lead: "none", task: false, done: false, notes: "" },
    ],
    draft: {}, ui: { me: "me@example.com", tz2: "Europe/London", f: [], q: "", day: "" }, view: {},
  };

  it("old Event Calendar data opens in Calendar: every event kept, colours mapped, email and zone carried to settings", () => {
    library.install(parsePackage({ ...load(ID), utopia: { ...load(ID).utopia, dataVersion: undefined, migrations: undefined } })); // the version before: no data version
    library.save(ID, OLD as never);
    library.install(load(ID));
    const rt = new AppRuntime(library.get(ID)!, library.data(ID), { toast: (m) => toasts.push(m), save: (d) => library.save(ID, d) });
    const events = rt.data.events as Row[];
    expect(events.map((e) => [e.id, e.title, e.kind, e.notes])).toEqual([["o1", "Dentist", "3", "Bring the letter."], ["o2", "Team lunch", "1", ""], ["o3", "Gym", "0", ""]]);
    expect(rt.data.settings).toMatchObject({ me: "me@example.com", zone2: "Europe/London", defaultMins: 60 });
    expect((rt.data.calendars as Row[]).length).toBe(6);
    expect(rt.data.$version).toBe(1);
    expect(rt.failures).toEqual([]);
    expect(library.history(ID).some((k) => k.why === "Before a data update")).toBe(true); // the old copy is kept in History
  });

  it("Day Blocks are brought in on one tap, once, with their times, tasks and notes", async () => {
    shared = (load("planner-day-blocks").messages[0] as unknown as { createSurface: { dataModel: { blocks: Row[] } } }).createSurface.dataModel.blocks;
    const a = open();
    const before = (a.v("events") as Row[]).length;
    expect(a.v("view/blocksN")).toBe(shared.length);
    expect(a.v("view/blocksOffer")).toHaveLength(1);
    await a.act("bring_blocks");
    expect(a.rt.failures).toEqual([]);
    const events = a.v("events") as Row[];
    expect(events.length).toBe(before + shared.length);
    const report = events.find((e) => e.title === "Write report")!;
    expect(report).toMatchObject({ id: "blk-s1", date: "2026-12-07", time: "09:00", mins: 120, kind: "5", task: true, done: true }); // Focus -> the Focus calendar
    expect(events.find((e) => e.title === "Team sync")).toMatchObject({ kind: "1", repeat: "day", place: "Room 2" }); // Meeting -> Work
    expect(a.v("view/blocksOffer")).toHaveLength(0);
    await a.set("/ui/blocksDone", false);
    await a.act("bring_blocks");
    expect((a.v("events") as Row[]).length).toBe(before + shared.length); // nothing twice
  });
});
