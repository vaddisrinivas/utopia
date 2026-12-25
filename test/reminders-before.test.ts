// "Remind me a day before", monthly and yearly (ADR 0127): `before` seconds ahead of an event that repeats, scheduled as dated times.
process.env.TZ = "America/Chicago";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Req = { identifier: string; trigger: { type: string; date?: number } };
const n = vi.hoisted(() => ({ pending: new Map<string, unknown>() }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "ios" }, AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, AppState: { addEventListener: () => ({ remove() {} }) } }));
vi.mock("expo-notifications", () => ({
  setNotificationHandler: () => {},
  SchedulableTriggerInputTypes: { DATE: "date", DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" },
  requestPermissionsAsync: async () => ({ granted: true }),
  getAllScheduledNotificationsAsync: async () => [...n.pending.values()],
  cancelScheduledNotificationAsync: async (id: string) => void n.pending.delete(id),
  scheduleNotificationAsync: async (r: Req) => (n.pending.set(r.identifier, r), r.identifier),
  addNotificationReceivedListener: () => ({ remove() {} }),
  getExactAlarmPermissionsAsync: async () => ({ granted: true }),
}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
const { remind, plan } = await import("@utopia/native/reminders");

const DAY = 86400, when = (y: number, m: number, d: number, h = 9) => new Date(y, m - 1, d, h).getTime();
const held = () => [...n.pending.values()].map((p) => (p as Req).trigger).sort((a, b) => a.date! - b.date!);
const dates = (k: number) => held().slice(0, k).map((t) => new Date(t.date!).toLocaleString("sv").slice(0, 16));
/** The event's next time and how long ahead, as the calendar app sends them: `at` is already the early time. */
const set = (event: number, repeat: string, before = DAY) => remind({ id: "e", title: "Rent", at: new Date(event - before * 1000).toISOString(), before, repeat }, "cal");

beforeEach(() => (store.clear(), n.pending.clear(), vi.useFakeTimers({ now: when(2030, 1, 10) })));

describe("a lead on a repeating event", () => {
  it("rings the day before each 1st: the month's last day, across the clock change", async () => {
    await set(when(2030, 2, 1), "month");
    expect(held().every((t) => t.type === "date")).toBe(true);
    expect(dates(4)).toEqual(["2030-01-31 09:00", "2030-02-28 09:00", "2030-03-31 09:00", "2030-04-30 09:00"]);
  });
  it("set in June (E17): July's comes on the 30th of June, August's on the 31st of July", async () => {
    vi.setSystemTime(when(2030, 6, 10));
    await set(when(2030, 7, 1), "month");
    expect(dates(2)).toEqual(["2030-06-30 09:00", "2030-07-31 09:00"]);
  });
  it("an event on the day the clocks change keeps its clock time in later months", async () => {
    vi.setSystemTime(when(2030, 3, 1));
    await set(when(2030, 3, 10), "month");
    expect(dates(3).slice(1)).toEqual(["2030-04-09 09:00", "2030-05-09 09:00"]);
  });
  it("a later month still rings when the app is not opened before it", async () => {
    await set(when(2030, 2, 1), "month");
    vi.setSystemTime(when(2030, 6, 10));
    expect(held().some((t) => t.date === when(2030, 6, 30))).toBe(true); // already with the OS since January
    n.pending.clear();
    await plan(); // the background wake refills from the stored reminder alone
    expect(dates(2)).toEqual(["2030-06-30 09:00", "2030-07-31 09:00"]);
  });
  it.each([29, 30, 31])("the %ith keeps to the month's length", async (d) => {
    await set(when(2030, 1, d), "month");
    expect(dates(3)).toEqual([`2030-01-${d - 1} 09:00`, `2030-02-27 09:00`, `2030-03-${d - 1} 09:00`]);
  });
  it("yearly, a week before 1 March, leap year or not", async () => {
    await set(when(2031, 3, 1), "year", 7 * DAY);
    expect(dates(2)).toEqual(["2031-02-22 09:00", "2032-02-23 09:00"]);
  });
  it("without `before` nothing changes", async () => {
    await remind({ id: "e", title: "Rent", at: new Date(when(2030, 1, 20)).toISOString(), repeat: "month" }, "cal");
    expect(held()[0].type).toBe("monthly");
  });
});
