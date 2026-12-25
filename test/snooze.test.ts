// A snooze that can't be set never takes the reminder with it: it is shown again at once, with its buttons, and stands in the inbox.
import { beforeEach, expect, it, vi } from "vitest";

type Req = { identifier?: string; content: { title: string; body: string; categoryIdentifier?: string; data?: object }; trigger: unknown };
const n = vi.hoisted(() => ({ granted: true, broken: false, full: false, set: [] as Req[], press: (_: unknown): void => {} }));
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, AppState: { currentState: "background", addEventListener: () => ({ remove() {} }) }, Alert: {}, Linking: {} }));
vi.mock("expo-notifications", () => ({
  DEFAULT_ACTION_IDENTIFIER: "tap", SchedulableTriggerInputTypes: { DATE: "date" }, setNotificationHandler: () => {}, setNotificationCategoryAsync: async () => null,
  requestPermissionsAsync: async () => ({ granted: n.granted }), getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => {}, dismissNotificationAsync: async () => {},
  scheduleNotificationAsync: async (r: Req) => { if (n.broken && (r.trigger || r.content.title !== "Pills")) throw new Error("the system refused"); n.set.push(r); }, getLastNotificationResponseAsync: async () => null,
  addNotificationReceivedListener: () => ({ remove() {} }), addNotificationResponseReceivedListener: (f: (r: unknown) => void) => ((n.press = f), { remove() {} }), getExactAlarmPermissionsAsync: async () => ({ granted: true }),
}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { if (n.full && k === "utopia:reminders") throw new Error("QuotaExceededError"); store.set(k, v); }, removeItem: (k: string) => void store.delete(k) } });
const { reminders, startButtons, startReminders, tell } = await import("@utopia/native/reminders");
const { events } = await import("@utopia/net/log");

const notes: { title: string; body: string }[] = [];
let times = 0;
const snooze = () => n.press({ actionIdentifier: "snooze", notification: { date: ++times, request: { identifier: `os${times}`, content: { title: "Pills", body: "The blue one", data: { app: "health", remind: { app: "health", id: "pills", title: "Pills", body: "The blue one" } } } } } });
const again = () => n.set.filter((r) => r.trigger === null).map((r) => [r.content.title, r.content.body, r.content.categoryIdentifier]);
beforeEach(() => { store.clear(); notes.length = n.set.length = 0; Object.assign(n, { granted: true, broken: false, full: false }); startReminders((x) => void notes.push(x)); startButtons(() => {}, () => {}); });

it("a snooze that works comes back in 10 minutes and says nothing now", async () => {
  snooze();
  await vi.waitFor(() => expect(n.set.filter((r) => r.trigger)).toHaveLength(1));
  expect(reminders().map((r) => r.id)).toEqual(["pills~snooze"]); expect(again()).toEqual([]); expect(notes).toEqual([]);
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
