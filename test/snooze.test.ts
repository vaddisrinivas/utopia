// A snooze that can't be set never takes the reminder with it: it is shown again at once, with its buttons, and stands in the inbox.
import { beforeEach, expect, it, vi } from "vitest";

type Req = { identifier?: string; content: { title: string; body: string; categoryIdentifier?: string; data?: object }; trigger: unknown };
const n = vi.hoisted(() => ({ granted: true, broken: false, full: false, work: false, set: [] as Req[], press: (_: unknown): void => {} }));
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, AppState: { currentState: "background", addEventListener: () => ({ remove() {} }) }, Alert: {}, Linking: {} }));
vi.mock("expo-notifications", () => ({
  DEFAULT_ACTION_IDENTIFIER: "tap", SchedulableTriggerInputTypes: { DATE: "date" }, setNotificationHandler: () => {}, setNotificationCategoryAsync: async () => null,
  requestPermissionsAsync: async () => ({ granted: n.granted }), getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => {}, dismissNotificationAsync: async () => {},
  scheduleNotificationAsync: async (r: Req) => { if (n.broken && (r.trigger || r.content.title !== "Pills")) throw new Error("the system refused"); n.set.push(r); }, getLastNotificationResponseAsync: async () => null,
  addNotificationReceivedListener: () => ({ remove() {} }), addNotificationResponseReceivedListener: (f: (r: unknown) => void) => ((n.press = f), { remove() {} }), getExactAlarmPermissionsAsync: async () => ({ granted: true }),
}));
vi.mock("@utopia/net/manage", async (orig) => ({ ...(await orig<object>()), workOf: (app: string) => n.work && app === "shop" }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { if (n.full && k === "utopia:reminders") throw new Error("QuotaExceededError"); store.set(k, v); }, removeItem: (k: string) => void store.delete(k) } });
const { due, forgetReminders, remind, reminders, settle, startButtons, startReminders, tell } = await import("@utopia/native/reminders");
const { events } = await import("@utopia/net/log");

const notes: { title: string; body: string }[] = [];
let times = 0;
const snooze = () => n.press({ actionIdentifier: "snooze", notification: { date: ++times, request: { identifier: `os${times}`, content: { title: "Pills", body: "The blue one", data: { app: "health", remind: { app: "health", id: "pills", title: "Pills", body: "The blue one" } } } } } });
const again = () => n.set.filter((r) => r.trigger === null).map((r) => [r.content.title, r.content.body, r.content.categoryIdentifier]);
beforeEach(() => { store.clear(); notes.length = n.set.length = 0; Object.assign(n, { granted: true, broken: false, full: false, work: false }); startReminders((x) => void notes.push(x)); startButtons(() => {}, () => {}); });

it("a snooze that works comes back in 10 minutes and says nothing now", async () => {
  snooze();
  await vi.waitFor(() => expect(n.set.filter((r) => r.trigger)).toHaveLength(1));
  expect(reminders().map((r) => r.id)).toEqual(["pills~snooze"]); expect(again()).toEqual([]); expect(notes).toEqual([]);
});
it("a snoozed reminder of a task goes when the task is done, and a locked app's keeps its own words", async () => {
  store.set("utopia:reminders", JSON.stringify([{ app: "health", id: "pills", title: "Real words", body: "Real line", start: Date.now() + 36e5, at: Date.now() + 36e5, v: "1" }]));
  n.press({ actionIdentifier: "snooze", notification: { date: ++times, request: { identifier: `os${times}`, content: { title: "Health", body: "Open it to see", data: { app: "health", remind: { app: "health", id: "pills", title: "Health", body: "Open it to see", item: { list: "tasks", id: "t1" } } } } } } });
  await vi.waitFor(() => expect(reminders().find((r) => r.id === "pills~snooze")).toMatchObject({ title: "Real words", body: "Real line" }));
  expect(settle("health", { tasks: [{ id: "t1", done: true }] })).toEqual(["pills~snooze"]);
});
it("a locked app's one-off keeps its own words through every snooze after it rang, and they go with the app", async () => {
  const now = vi.spyOn(Date, "now"); let t = 1_800_000_000_000; now.mockImplementation(() => t);
  store.set("utopia:locks", JSON.stringify({ health: {} }));
  await remind({ id: "pills", title: "Real words", body: "Real line", inSeconds: 60 }, "health");
  for (let id = "pills", i = 0; i < 3; i++, id += "~snooze") {
    t += 11 * 60e3; expect(due(t).map((r) => r.id)).toEqual([id]); expect(reminders()).toEqual([]); expect(due(t)).toEqual([]);
    n.press({ actionIdentifier: "snooze", notification: { date: ++times, request: { identifier: `os${times}`, content: { title: "health", body: "Open it to see", data: { app: "health", remind: { app: "health", id, title: "health", body: "Open it to see" } } } } } });
    await vi.waitFor(() => expect(reminders()).toMatchObject([{ id: `${id}~snooze`, title: "Real words", body: "Real line" }]));
  }
  t += 11 * 60e3; due(t); expect(store.get("utopia:reminders")).toContain("Real words");
  t += 25 * 3600e3; due(t); expect(store.get("utopia:reminders")).toBeUndefined(); // a day later the words are gone from the device
  await remind({ id: "pills", title: "Real words", body: "Real line", inSeconds: 60 }, "health"); t += 11 * 60e3; due(t);
  forgetReminders("health"); expect(store.get("utopia:reminders")).toBeUndefined();
  now.mockRestore();
});
it("a managed workspace's one-off that has rung: a snooze has its own words and ends with its task, which the OS is never told", async () => {
  n.work = true;
  await remind({ id: "till", title: "Count the till", inSeconds: 60, item: { list: "tasks", id: "t1" } }, "shop");
  await vi.waitFor(() => expect(n.set).toHaveLength(1));
  const data = n.set[0].content.data as { remind: object };
  expect(JSON.stringify(data)).not.toMatch(/till|t1/);
  due(Date.now() + 61_000);
  expect(reminders()).toEqual([]);
  const press = () => n.press({ actionIdentifier: "snooze", notification: { date: ++times, request: { identifier: `os${times}`, content: { title: "Reminder", body: "Open it to see", data } } } });
  press();
  await vi.waitFor(() => expect(reminders()).toMatchObject([{ title: "Count the till", item: { list: "tasks", id: "t1" } }]));
  expect(settle("shop", { tasks: [{ id: "t1", done: true }] })).toHaveLength(1);
  forgetReminders("shop");
  expect(store.get("utopia:reminders")).toBeUndefined();
});
it("a snooze of a row of a table in Notes that was deleted meanwhile sets nothing", async () => {
  const rows = (...ids: string[]) => store.set("utopia:data:notes", JSON.stringify({ pages: [{ id: "p", blocks: ids.map((id) => ({ id })) }] }));
  const press = () => n.press({ actionIdentifier: "snooze", notification: { date: ++times, request: { identifier: `os${times}`, content: { title: "Trip", body: "", data: { app: "notes", remind: { app: "notes", id: "b1:row1:due", title: "Trip", body: "" } } } } } });
  rows("row1"); press();
  await vi.waitFor(() => expect(reminders().map((r) => r.id)).toEqual(["b1:row1:due~snooze"]));
  forgetReminders("notes"); rows("row2"); press();
  await new Promise((r) => setTimeout(r, 50));
  expect(reminders()).toEqual([]);
});
it("the notification says which task it is of", async () => {
  await remind({ id: "pay", title: "Pay", inSeconds: 60, item: { list: "tasks", id: "t1" } }, "health");
  await vi.waitFor(() => expect(n.set.find((r) => r.content.title === "Pay")?.content.data).toMatchObject({ remind: { item: { list: "tasks", id: "t1" } } }));
});
it.each(["notifications are off", "the system refuses it", "the storage is full"])("%s: it is shown again and stands in the inbox", async (why) => {
  Object.assign(n, { granted: why !== "notifications are off", broken: why === "the system refuses it", full: why === "the storage is full" });
  snooze();
  await vi.waitFor(() => expect(again()).toEqual([["Pills", "The blue one", "utopia.remind"]]));
  expect(notes).toMatchObject([{ app: "health", title: "Pills", body: "The blue one" }]);
});
it("a message the system refuses, and reminders it won't take, are in the log", async () => {
  n.broken = true; tell("Sync stopped");
  await vi.waitFor(() => expect(events().map((e) => e.msg)).toEqual(["notification not shown"]));
  store.set("utopia:reminders", JSON.stringify([{ app: "health", id: "pills", title: "Pills", body: "", start: Date.now() + 36e5, at: Date.now() + 36e5, v: "1" }])); startReminders(() => undefined);
  await vi.waitFor(() => expect(events().map((e) => e.msg)).toContain("reminders not set"));
});
