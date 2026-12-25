// A repeating reminder follows the clock on the wall wherever the device is (ADR 0133), unless the app ties it to a zone.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

type Req = { identifier: string; trigger: Record<string, unknown> };
const n = vi.hoisted(() => ({ pending: new Map<string, Req>(), added: 0 }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, AppState: { addEventListener: () => ({ remove() {} }) }, Alert: { alert: vi.fn() }, Linking: { openSettings: vi.fn() } }));
vi.mock("expo-notifications", () => ({
  setNotificationHandler: () => {},
  SchedulableTriggerInputTypes: { DATE: "date", DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" },
  requestPermissionsAsync: async () => ({ granted: true }),
  getAllScheduledNotificationsAsync: async () => [...n.pending.values()],
  cancelScheduledNotificationAsync: async (id: string) => void n.pending.delete(id),
  scheduleNotificationAsync: async (r: Req) => (n.added++, n.pending.set(r.identifier, r), r.identifier),
  addNotificationReceivedListener: () => ({ remove() {} }),
  getExactAlarmPermissionsAsync: async () => ({ granted: true }),
  requestExactAlarmPermissionsAsync: async () => ({ granted: true }),
}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });

const R = () => import("@utopia/native/reminders");
const home = process.env.TZ;
const zone = (z: string) => void (process.env.TZ = z);
afterAll(() => void (home === undefined ? delete process.env.TZ : (process.env.TZ = home)));
beforeEach(() => (store.clear(), n.pending.clear(), (n.added = 0), vi.useRealTimers()));
const local = (t: number) => { const d = new Date(t), p = (x: number) => String(x).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
/** The next `k` times, as the local clock reads them. */
async function next(k: number, id = "a") {
  const { reminders, after } = await R(), r = reminders().find((x) => x.id === id)!;
  const out: string[] = [];
  for (let t: number | undefined = r.at; t !== undefined && out.length < k; t = after(r, t)) out.push(local(t));
  return out;
}
async function make(from: string, now: string, args: Record<string, unknown>) {
  zone(from);
  vi.useFakeTimers({ now: new Date(now) });
  return (await R()).remind({ id: "a", title: "Pill", ...args }, "meds");
}

const ZONES = ["Asia/Kolkata", "America/Chicago", "Europe/London"];
// each row crosses a daylight-saving change (8 March US, 28 March UK 2027)
const CASES: [string, Record<string, unknown>, string, string[]][] = [
  ["day", { at: "2027-03-06T09:00", repeat: "day" }, "2027-03-06T01:00", ["2027-03-06 09:00", "2027-03-07 09:00", "2027-03-08 09:00"]],
  ["week", { at: "2027-03-06T09:00", repeat: "week" }, "2027-03-06T01:00", ["2027-03-06 09:00", "2027-03-13 09:00", "2027-03-20 09:00", "2027-03-27 09:00", "2027-04-03 09:00"]],
  ["weekdays", { at: "2027-03-26T09:00", repeat: ["mon", "fri"] }, "2027-03-26T01:00", ["2027-03-26 09:00", "2027-03-29 09:00", "2027-04-02 09:00"]],
  ["month from the 31st", { at: "2027-01-31T09:00", repeat: "month" }, "2027-01-30T01:00", ["2027-01-31 09:00", "2027-02-28 09:00", "2027-03-31 09:00", "2027-04-30 09:00"]],
  ["year", { at: "2027-03-15T09:00", repeat: "year" }, "2027-03-01T01:00", ["2027-03-15 09:00", "2028-03-15 09:00"]],
  ["month with before", { at: "2027-02-28T09:00", repeat: "month", before: 86400 }, "2027-02-01T01:00", ["2027-02-28 09:00", "2027-03-31 09:00", "2027-04-30 09:00"]],
];

describe.each(ZONES)("set in %s", (from) => {
  it.each(CASES)("%s keeps its clock time in every zone", async (_, args, now, times) => {
    await make(from, now, args);
    for (const to of ZONES) {
      zone(to);
      vi.setSystemTime(new Date(now));
      expect([to, await next(times.length)]).toEqual([to, times]);
    }
  });
});

describe("after a flight", () => {
  it("the OS is handed the daily trigger again, at the same wall time", async () => {
    await make("Asia/Kolkata", "2027-03-06T10:00", { at: "2027-03-06T09:00", repeat: "day" });
    zone("America/Chicago");
    n.added = 0;
    await (await R()).plan();
    expect([n.added, [...n.pending.values()].map((p) => p.trigger)]).toEqual([1, [{ type: "daily", hour: 9, minute: 0 }]]);
    await (await R()).plan();
    expect(n.added).toBe(1);
  });

  it("a dose whose time has passed where the person landed is due at once", async () => {
    await make("America/Chicago", "2027-03-05T10:00", { at: "2027-03-06T09:00", repeat: "day" });
    zone("Asia/Kolkata");
    vi.setSystemTime(new Date("2027-03-06T12:00"));
    expect((await R()).due().map((r) => local(r.at))).toEqual(["2027-03-06 09:00"]);
    expect(await next(1)).toEqual(["2027-03-07 09:00"]);
  });

  it("a reminder an app ties to a zone stays on that zone's clock", async () => {
    await make("America/Chicago", "2027-03-05T10:00", { at: "2027-03-06T09:00", repeat: "day", zone: "Asia/Kolkata" });
    zone("Europe/London");
    expect(await next(2)).toEqual(["2027-03-06 03:30", "2027-03-07 03:30"]);
    await (await R()).plan();
    expect([...n.pending.values()].every((p) => p.trigger.type === "date")).toBe(true);
    await make("Europe/London", "2027-03-05T10:00", { id: "b", at: "2027-03-06T09:00", zone: "Asia/Kolkata" });
    expect(await next(1, "b")).toEqual(["2027-03-06 03:30"]);
  });

  it("a one-time reminder and a snooze are a moment, and an old reminder is read as before", async () => {
    await make("Asia/Kolkata", "2027-03-06T01:00", { at: "2027-03-06T09:00" });
    await (await R()).remind({ id: "s", title: "Pill", inSeconds: 600 }, "meds");
    zone("Europe/London");
    expect([await next(1), await next(1, "s")]).toEqual([["2027-03-06 03:30"], ["2027-03-05 19:40"]]);
    const start = new Date("2027-03-06T03:30:00Z").getTime();
    store.set("utopia:reminders", JSON.stringify([{ app: "meds", id: "a", title: "Pill", body: "", repeat: "day", start, at: start, v: "old" }]));
    expect(await next(2)).toEqual(["2027-03-06 03:30", "2027-03-07 03:30"]);
  });

  it("the day's limit counts the days of the zone the device is in", async () => {
    zone("Asia/Kolkata");
    for (let i = 0; i < 10; i++) await make("Asia/Kolkata", "2027-03-06T01:00", { id: `a${i}`, at: `2027-03-06T${10 + i}:00`, repeat: "day" });
    zone("America/Chicago");
    await (await R()).plan();
    const times = [...n.pending.values()].filter((p) => p.identifier.startsWith("utopia:digest:"));
    expect(times.length).toBeGreaterThan(0);
  });
});
