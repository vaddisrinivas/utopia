// Reminders: replace by id, every repeat kind, cancel, the 64 the OS holds, Android's exact-alarm notice, and the web's catch-up after the tab was closed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lint, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check } from "./support/v1";

type Req = { identifier: string; content: { title: string; body: string }; trigger: Record<string, unknown> };
const os = vi.hoisted(() => ({ OS: "ios" }));
const n = vi.hoisted(() => ({ pending: new Map<string, Req>(), received: [] as (() => void)[], exact: { granted: true }, perm: { granted: true }, alert: vi.fn(), openExact: vi.fn(async () => ({ granted: true })) }));
const app = vi.hoisted(() => ({ active: (_: string) => {} }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: os, AppState: { addEventListener: (_: string, f: (s: string) => void) => ((app.active = f), { remove() {} }) }, Alert: { alert: n.alert }, Linking: { openSettings: vi.fn() } })) }));
vi.mock("expo-notifications", () => ({
  setNotificationHandler: () => {},
  SchedulableTriggerInputTypes: { DATE: "date", DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" },
  requestPermissionsAsync: vi.fn(async () => n.perm),
  getAllScheduledNotificationsAsync: async () => [...n.pending.values()],
  setNotificationCategoryAsync: async (id: string, buttons: { buttonTitle: string }[]) => void sets.set(id, buttons.map((b) => b.buttonTitle)),
  cancelScheduledNotificationAsync: async (id: string) => void n.pending.delete(id),
  scheduleNotificationAsync: async (r: Req) => (n.pending.set(r.identifier, r), r.identifier),
  addNotificationReceivedListener: (f: () => void) => (n.received.push(f), { remove() {} }),
  getExactAlarmPermissionsAsync: async () => n.exact,
  requestExactAlarmPermissionsAsync: n.openExact,
}));
const store = new Map<string, string>(), sets = new Map<string, string[]>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });

const R = () => import("@utopia/native/reminders");
const at = (day: number, h = 9, m = 0, month = 0) => new Date(2030, month, day, h, m).getTime(); // January 2030: the 7th is a Monday
const notes: [string, string, number][] = [], full: Record<string, unknown>[] = [];
let stop: (() => void) | undefined;
async function start() {
  const r = await R();
  stop = r.startReminders((x, t) => (notes.push([x.app, x.title, t]), full.push(x)));
  await r.plan();
  return r;
}
/** What the OS holds, soonest first. */
const held = () => [...n.pending.values()].map((p) => p.trigger).sort((x, y) => Number(x.date ?? 0) - Number(y.date ?? 0));

beforeEach(() => {
  vi.useFakeTimers({ now: at(7, 8) });
  [store, n.pending].forEach((m) => m.clear());
  notes.length = full.length = n.received.length = 0;
  Object.assign(n, { exact: { granted: true }, perm: { granted: true } });
  n.alert.mockClear();
  os.OS = "ios";
});
afterEach(() => (stop?.(), vi.useRealTimers()));

describe("reminders on a phone", () => {
  it("an app's old call still sets one reminder at its time, and a past time says so", async () => {
    const { remind, reminders } = await start();
    const id = await remind({ title: "Water", at: "2030-01-08" }, "plants");
    expect(reminders()).toMatchObject([{ id, app: "plants", title: "Water", at: at(8) }]);
    expect(held()).toEqual([{ type: "date", date: at(8) }]);
    expect(await remind({ title: "Old", at: "2020-01-01" }, "plants")).toBe("past");
    expect(reminders()).toHaveLength(1);
  });

  it("the same id replaces; cancel removes only that app's", async () => {
    const { remind, reminders } = await start();
    expect(await remind({ id: "pill", title: "Pill", at: "2030-01-08T09:00" }, "meds")).toBe("pill");
    await remind({ id: "pill", title: "Pill", at: "2030-01-09T09:00" }, "meds");
    await remind({ id: "pill", title: "Pill", at: "2030-01-10T09:00" }, "vet");
    expect(reminders().map((r) => [r.app, r.at])).toEqual([["meds", at(9)], ["vet", at(10)]]);
    expect(held()).toEqual([{ type: "date", date: at(9) }, { type: "date", date: at(10) }]);
    expect(await remind({ cancel: "pill" }, "meds")).toBe("pill");
    for (const id of ["a", "b", "c"]) await remind({ id, title: id, inSeconds: 600 }, "meds");
    await remind({ cancel: ["a", "c"] }, "meds");
    expect(reminders().filter((r) => r.app === "meds").map((r) => r.id)).toEqual(["b"]);
    await remind({ cancel: "b" }, "meds");
    expect(reminders().map((r) => r.app)).toEqual(["vet"]);
    expect(held()).toEqual([{ type: "date", date: at(10) }]);
    await remind({ id: "pill", at: "2020-01-01" }, "vet"); // moved into the past: replaced by nothing
    expect([reminders(), held()]).toEqual([[], []]);
  });

  it("removing an app ends its reminders", async () => {
    const { remind, reminders, forgetReminders, plan } = await start();
    await remind({ id: "a", title: "A", at: "2030-01-08", repeat: "day" }, "gone");
    await remind({ id: "a", title: "B", at: "2030-01-08" }, "kept");
    forgetReminders("gone");
    await plan();
    expect(reminders().map((r) => r.app)).toEqual(["kept"]);
    expect(held()).toEqual([{ type: "date", date: at(8) }]);
  });

  it("each repeat is one repeating trigger once it has begun", async () => {
    const { remind } = await start();
    const one = async (a: Record<string, unknown>) => {
      n.pending.clear();
      store.clear();
      await remind({ title: "R", ...a }, "x");
      return held();
    };
    expect(await one({ at: "2030-01-07T09:00", repeat: "day" })).toEqual([{ type: "daily", hour: 9, minute: 0 }]);
    expect(await one({ at: "2030-01-10T18:30", repeat: "week" })).toEqual([{ type: "weekly", weekday: 5, hour: 18, minute: 30 }]); // Thursday
    expect(await one({ at: "2030-01-15T07:05", repeat: "month" })).toEqual([{ type: "monthly", day: 15, hour: 7, minute: 5 }]);
    expect(await one({ at: "2030-03-01", repeat: "year" })).toEqual([{ type: "yearly", month: 2, day: 1, hour: 9, minute: 0 }]);
    expect(await one({ at: "2030-01-07T20:00", repeat: ["mon", "Thursday"] })).toEqual([{ type: "weekly", weekday: 2, hour: 20, minute: 0 }, { type: "weekly", weekday: 5, hour: 20, minute: 0 }]);
    expect(await one({ at: "2020-06-01T10:00", repeat: "day" })).toEqual([{ type: "daily", hour: 10, minute: 0 }]); // started long ago: the next one
    expect(await one({ at: "2030-01-08T09:00", repeat: "hourly" })).toEqual([{ type: "date", date: at(8) }]); // unknown: once
  });

  it("a repeat that starts later, or on the 31st, is handed over date by date", async () => {
    const { remind } = await start();
    await remind({ title: "Run", at: "2030-01-20T07:00", repeat: "day" }, "x"); // a daily trigger would ring from tomorrow
    expect(held().slice(0, 3)).toEqual([at(20, 7), at(21, 7), at(22, 7)].map((date) => ({ type: "date", date })));
    expect(n.pending.size).toBe(64);
    n.pending.clear();
    store.clear();
    await remind({ title: "Rent", at: "2030-01-31", repeat: "month" }, "x");
    expect(held().slice(0, 4).map((t) => new Date(t.date as number).toDateString())).toEqual(["Thu Jan 31 2030", "Thu Feb 28 2030", "Sun Mar 31 2030", "Tue Apr 30 2030"]);
  });

  it("whatever comes due lands in the inbox at its own time, and repeats move on", async () => {
    const { remind, reminders, plan } = await start();
    await remind({ id: "w", title: "Water", at: "2030-01-07T09:00", repeat: "day" }, "plants");
    await remind({ title: "Dentist", at: "2030-01-08T15:00" }, "health");
    vi.setSystemTime(at(7, 9, 1));
    n.received.forEach((f) => f()); // shown while Utopia was open
    expect(notes).toEqual([["plants", "Water", at(7)]]);
    vi.setSystemTime(at(10, 12)); // three days later Utopia comes back
    app.active("active");
    await plan();
    expect(notes).toEqual([["plants", "Water", at(7)], ["plants", "Water", at(8)], ["plants", "Water", at(9)], ["plants", "Water", at(10)], ["health", "Dentist", at(8, 15)]]);
    expect(reminders()).toMatchObject([{ id: "w", at: at(11) }]);
    expect(held()).toEqual([{ type: "daily", hour: 9, minute: 0 }]);
  });

  it("holds only the soonest 64 and tops up when Utopia opens", async () => {
    const { remind, plan, reminders } = await start();
    const now = Date.now();
    for (let i = 1; i <= 100; i++) await remind({ id: `t${i}`, title: `T${i}`, inSeconds: 3600 * i, urgency: "urgent" }, "tasks"); // urgent: the day's limit (attention.ts) is not what this test is about
    expect(reminders()).toHaveLength(100);
    expect(n.pending.size).toBe(64);
    expect(held().at(-1)).toEqual({ type: "date", date: now + 64 * 36e5 });
    vi.setSystemTime(now + 10.5 * 36e5);
    app.active("active");
    await plan();
    expect(notes).toHaveLength(10);
    expect(n.pending.size).toBe(64);
    expect(held()[0]).toEqual({ type: "date", date: now + 11 * 36e5 });
    expect(held().at(-1)).toEqual({ type: "date", date: now + 74 * 36e5 });
  });

  it("the day's limit: normal ones past it, and low ones, wait in the inbox with one digest naming them; urgent ones all come", async () => {
    const { remind, plan, reminders } = await start();
    for (let i = 0; i < 10; i++) await remind({ id: `n${i}`, title: `N${i}`, at: "2030-01-08T" + String(10 + i).padStart(2, "0") + ":00" }, "tasks");
    await remind({ id: "l", title: "Low", at: "2030-01-08T09:00", urgency: "low" }, "tips");
    await remind({ id: "u", title: "Urgent", at: "2030-01-08T23:00", urgency: "urgent" }, "meds");
    await plan();
    const titles = [...n.pending.values()].map((p) => p.content.title);
    expect(titles.filter((x) => /^N\d$/.test(x))).toHaveLength(8);
    expect(titles).toContain("Urgent");
    expect(titles).not.toContain("Low");
    const digest = [...n.pending.values()].filter((p) => p.identifier.startsWith("utopia:digest:"));
    expect(digest).toHaveLength(1);
    expect(digest[0].content.body).toContain("3 quieter reminders today: tips, tasks ×2");
    expect(reminders()).toHaveLength(12); // all still listed; what comes due lands in the inbox either way
  });

  it("a deleted row of a database in Notes takes its reminder along; a button's reminder and the other rows' stay", async () => {
    const { remind, reminders, settle } = await start(), pages = (...rows: string[]) => ({ pages: [{ id: "n1", children: [{ id: "b1", child_database: { database: { rows: rows.map((id) => ({ id })) } } }] }] });
    for (const id of ["b1:row-1:Due", "b1:row-2:Due", "b1:button"]) await remind({ id, title: id, at: "2030-01-07T09:00" }, "notes");
    expect(settle("notes", pages("row-1", "row-2"))).toEqual([]);
    expect(settle("notes", { $locked: "sealed" })).toEqual([]);
    expect(settle("notes", pages("row-2"))).toEqual(["b1:row-1:Due"]);
    expect(reminders().map((r) => r.id).sort()).toEqual(["b1:button", "b1:row-2:Due"]);
  });
  it("Undo brings a deleted item's reminder back, not one its app took away or that is past", async () => {
    const { remind, reminders, settle } = await start(), rows = (...ids: string[]) => ({ pages: [{ id: "n1", children: ids.map((id) => ({ id })) }], todos: ids.map((id) => ({ id })) }), left = () => reminders().map((r) => r.id).sort();
    for (const id of ["b1:row-1:Due", "b1:row-2:Due"]) await remind({ id, title: id, at: "2030-01-07T09:00" }, "notes");
    await remind({ id: "r1", title: "Call", at: "2030-01-08T09:00", item: { list: "todos", id: "7" } }, "todo");
    settle("notes", rows()); settle("todo", rows()); expect(left()).toEqual([]);
    for (const none of [{}, { $locked: "sealed" }]) { settle("notes", none); settle("todo", none); expect(left()).toEqual([]); } // reset or locked: nothing there says that it is back
    await remind({ cancel: "b1:row-2:Due" }, "notes");
    settle("notes", rows("row-1", "row-2")); settle("todo", rows("7")); expect(left()).toEqual(["b1:row-1:Due", "r1"]);
    settle("notes", rows()); vi.setSystemTime(at(7, 10)); settle("notes", rows("row-1")); expect(left()).toEqual(["r1"]);
  });
  it("a save writes Notes' pages out once, however many rows have a reminder", async () => {
    const { remind, settle } = await start(); let n = 0;
    for (let i = 0; i < 5; i++) await remind({ id: `b1:row-${i}:Due`, title: "x", at: "2030-01-07T09:00" }, "notes");
    settle("notes", { pages: [{ id: "n1", toJSON: () => (n++, { rows: [0, 1, 2, 3, 4].map((i) => `row-${i}`) }) }] });
    expect(n).toBe(1);
  });
  it("a reminder's notice says where it came from, expires, and goes when its item is done or deleted", async () => {
    const { remind, reminders, settle, due } = await start();
    await remind({ id: "r1", title: "Call", at: "2030-01-07T09:00", item: { list: "todos", id: "7" } }, "todo");
    await remind({ id: "r2", title: "Keep", at: "2030-01-08T09:00", item: { list: "todos", id: "8" } }, "todo");
    vi.setSystemTime(at(7, 9, 5));
    due();
    expect(notes).toEqual([["todo", "Call", at(7)]]);
    const dropped: string[] = [];
    expect(settle("todo", { todos: [{ id: "7", done: false }, { id: "8", done: false }] }, (k) => dropped.push(k))).toEqual([]); // nothing finished
    expect(settle("other", { todos: [] }, (k) => dropped.push(k))).toEqual([]); // another app's data
    expect(settle("todo", { todos: [{ id: "7", done: true }] }, (k) => dropped.push(k))).toEqual(["r2"]); // item 8 is gone
    expect(dropped).toEqual(["todo/r2"]);
    expect(reminders()).toEqual([]);
    expect(full[0]).toMatchObject({ key: "todo/r1", src: { kind: "reminder", id: "r1", due: at(7) }, expires: at(7) + 3 * 864e5 });
  });

  it("Android: once exact alarms are switched on, what the OS holds late is set again", async () => {
    os.OS = "android";
    n.exact = { granted: false };
    const { remind, plan } = await start();
    await remind({ title: "Pill", at: "2030-01-08" }, "meds");
    await vi.waitFor(() => expect(n.alert).toHaveBeenCalled());
    const first = [...n.pending.values()][0];
    await plan();
    expect([...n.pending.values()][0]).toBe(first);
    n.exact = { granted: true };
    await plan();
    expect(n.pending.size).toBe(1);
    expect([...n.pending.values()][0]).not.toBe(first);
  });

  it("Android: asks for notifications at the first one; without exact alarms says so once, with the switch a tap away", async () => {
    os.OS = "android";
    const { remind, reminders } = await start();
    n.perm = { granted: false };
    await expect(remind({ title: "A", inSeconds: 60 }, "x")).rejects.toThrow(/turned off/);
    expect(reminders()).toEqual([]);
    n.perm = { granted: true };
    n.exact = { granted: false };
    await remind({ title: "A", inSeconds: 60 }, "x");
    await vi.waitFor(() => expect(n.alert).toHaveBeenCalledTimes(1));
    expect(n.pending.size).toBe(1); // scheduled anyway
    const [, , buttons] = n.alert.mock.calls[0] as [string, string, { text: string; onPress?: () => void }[]];
    buttons.find((b) => b.text === "Open settings")!.onPress!();
    expect(n.openExact).toHaveBeenCalled();
    await remind({ title: "B", inSeconds: 60 }, "x");
    await Promise.resolve();
    expect(n.alert).toHaveBeenCalledTimes(1);
  });
});

describe("reminders on the web", () => {
  const shown: [string, Record<string, unknown>][] = [];
  beforeEach(() => {
    os.OS = "web";
    shown.length = 0;
    const reg = { showNotification: async (t: string, o: Record<string, unknown>) => void shown.push([t, o]) };
    vi.stubGlobal("Notification", Object.assign(() => { throw new TypeError("Illegal constructor"); }, { permission: "granted", requestPermission: vi.fn() })); // as on Android Chrome
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => reg } });
  });
  afterEach(() => void vi.unstubAllGlobals());

  it("shows a repeat through the service worker while the tab is open; cancel stops it", async () => {
    const { remind } = await start();
    await remind({ id: "s", title: "Stretch", body: "Stand up", inSeconds: 60, repeat: "day" }, "fit");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(shown).toEqual([["Stretch", expect.objectContaining({ body: "Stand up", tag: "fit/s" })]]);
    expect(notes).toEqual([["fit", "Stretch", at(7, 8, 1)]]);
    await vi.advanceTimersByTimeAsync(864e5);
    expect(shown).toHaveLength(2);
    await remind({ cancel: "s" }, "fit");
    await vi.advanceTimersByTimeAsync(3 * 864e5);
    expect(shown).toHaveLength(2);
    expect(n.pending.size).toBe(0); // never the phone scheduler
  });

  it("a reminder due while the tab was closed is in the inbox, with its time, when it opens again", async () => {
    const { remind, reminders } = await start();
    await remind({ id: "c", title: "Call the bank", inSeconds: 60 }, "money");
    await remind({ id: "d", title: "Daily", at: "2030-01-07T09:00", repeat: "day" }, "habits");
    stop!(); // the tab closes
    vi.setSystemTime(at(9, 10));
    await start();
    expect(notes).toEqual([["money", "Call the bank", at(7, 8, 1)], ["habits", "Daily", at(7)], ["habits", "Daily", at(8)], ["habits", "Daily", at(9)]]);
    expect(shown).toEqual([]); // missed: the inbox only
    expect(reminders()).toMatchObject([{ id: "d", at: at(10) }]);
    await vi.advanceTimersByTimeAsync(at(10) - Date.now());
    expect(shown.map(([t]) => t)).toEqual(["Daily"]);
  });
});

describe("reminders in the Mac app", () => {
  /** window.utopiaMac over a fake notification centre (desktop/mac/bridge.swift's notify): ids → what was set. */
  const center = new Map<string, Record<string, unknown>>(), asked: boolean[] = [], shown: string[] = [], alert = vi.fn();
  let ops = ["notify", "ping", "print"], allowed = true;
  beforeEach(() => {
    os.OS = "web";
    [center, asked, shown].forEach((x) => (x instanceof Map ? x.clear() : (x.length = 0)));
    [ops, allowed] = [["notify", "ping", "print"], true];
    alert.mockClear();
    vi.resetModules(); // desktop() pings once per load
    const call = async (op: string, a: Record<string, unknown> = {}) => {
      if (op === "ping") return { version: "1.0.0", ops };
      if (!ops.includes(op)) throw new Error(`${op} isn't in this Mac app yet`);
      if (a.ask) return asked.push(allowed), allowed;
      if (a.pending) return [...center.keys()];
      if (a.cancel) return center.delete(String(a.cancel)), a.cancel;
      return center.set(String(a.id), a), a.id;
    };
    vi.stubGlobal("utopiaMac", { call });
    vi.stubGlobal("alert", alert); // WKWebView has no Notification: the older app's path
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => ({ showNotification: async (t: string) => void shown.push(t) }) } });
  });
  afterEach(() => (vi.unstubAllGlobals(), vi.resetModules()));

  it("sets, replaces and cancels by id in the Mac's notification centre, so they come with the window closed", async () => {
    const { remind, reminders } = await start();
    await remind({ id: "w", title: "Water", body: "Plants", at: "2030-01-07T09:00", repeat: "day" }, "plants");
    expect([...center.values()]).toEqual([{ id: expect.stringMatching(/^utopia:\w+:day$/), title: "Water", body: "Plants", trigger: { type: "daily", hour: 9, minute: 0 } }]);
    await remind({ id: "w", title: "Water", at: "2030-01-08T10:00" }, "plants");
    expect([...center.values()].map((x) => x.trigger)).toEqual([{ type: "date", date: at(8, 10) }]);
    await remind({ id: "d", title: "Pill", at: "2030-01-07T09:00", repeat: ["mon", "thu"] }, "meds");
    await remind({ cancel: "w" }, "plants");
    expect([...center.values()].map((x) => x.trigger)).toEqual([{ type: "weekly", weekday: 2, hour: 9, minute: 0 }, { type: "weekly", weekday: 5, hour: 9, minute: 0 }]);
    expect([reminders().map((r) => r.id), asked]).toEqual([["d"], [true, true, true]]);
  });

  it("asks at the first reminder; turned off says so and keeps nothing", async () => {
    allowed = false;
    const { remind, reminders } = await start();
    expect(asked).toEqual([]); // not at launch
    await expect(remind({ title: "A", inSeconds: 60 }, "x")).rejects.toThrow(/turned off/);
    expect([reminders(), center.size]).toEqual([[], 0]);
  });

  it("with the window open it lands in the inbox at its time, and only the Mac shows it", async () => {
    const { remind } = await start();
    await remind({ title: "Stretch", inSeconds: 60 }, "fit");
    expect(center.size).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(notes).toEqual([["fit", "Stretch", at(7, 8, 1)]]);
    expect([alert.mock.calls, shown, center.size]).toEqual([[], [], 0]);
  });

  it("reminders saved before are handed over when the app opens", async () => {
    store.set("utopia:reminders", JSON.stringify([{ app: "x", id: "a", title: "A", body: "", start: at(8), at: at(8), v: "old" }]));
    await start();
    expect([...center.keys()]).toEqual([`utopia:old:${at(8)}`]);
  });

  it("an older Mac app without notify: a timer, and no blocking alert (the inbox holds it)", async () => {
    ops = ["ping"];
    const { remind } = await start();
    await remind({ title: "Stretch", inSeconds: 60 }, "fit");
    await vi.advanceTimersByTimeAsync(60_000);
    expect([alert.mock.calls, center.size]).toEqual([[], 0]);
  });
});

describe("the file format", () => {
  const make = (repeat: unknown) => ({
    name: "N", description: "",
    utopia: { v: 1, id: "n", permissions: ["notify"], actions: { remind: [{ native: "notify", args: { title: "T", at: "2030-01-01", repeat } }] } },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: {}, components: [{ id: "root", component: "Button", child: "t", action: { event: { name: "remind" } } }, { id: "t", component: "Text", text: "Go" }] } }],
  }) as unknown as UtopiaPackage;
  it("an unknown repeat is a warning, never an install error", () => {
    expect(lint(make("hourly")).filter((w) => w.includes("repeat"))).toEqual([`action remind op 0: notify repeat "hourly" isn't known, so it fires once; use day, week, month, year or weekdays like ["mon","thu"]`]);
    expect(check(make("hourly"))).toEqual([]);
    for (const ok of ["day", "week", "month", "year", ["mon", "thu"], "${/draft/every}", undefined]) expect(lint(make(ok)).filter((w) => w.includes("repeat"))).toEqual([]);
    expect(lint(make(["mon", "funday"])).some((w) => w.includes("repeat"))).toBe(true);
  });
});

it("the buttons on a notification, and what is said of exact alarms, follow the language, also when it changes later", async () => {
  const { hook } = await import("@utopia/util/say"), was = hook.w, { category } = await R();
  await category({});
  expect(sets.get("utopia.remind")).toEqual(["Done", "Snooze 10 min", "Log", "Reply"]);
  hook.w = (s, v = {}) => `de:${was(s, v)}`;
  try {
    await category({});
    expect(sets.get("utopia.remind")).toEqual(["de:Done", "de:Snooze 10 min", "de:Log", "de:Reply"]);
    os.OS = "android"; n.exact = { granted: false };
    const { remind } = await start();
    await remind({ title: "Water", at: "2030-01-08" }, "plants");
    await vi.waitFor(() => expect(n.alert).toHaveBeenCalled());
    expect(n.alert.mock.calls[0][0]).toBe("de:Reminders may come late");
  } finally { hook.w = was; }
});
