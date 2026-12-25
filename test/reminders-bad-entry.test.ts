// One reminder that cannot be read must never cost the others (ADR 0133).
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, AppState: { addEventListener: () => ({ remove() {} }) }, Alert: { alert: vi.fn() }, Linking: { openSettings: vi.fn() } }));
vi.mock("expo-notifications", () => ({
  setNotificationHandler: () => {},
  SchedulableTriggerInputTypes: { DATE: "date", DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" },
  requestPermissionsAsync: async () => ({ granted: true }),
  getAllScheduledNotificationsAsync: async () => [],
  cancelScheduledNotificationAsync: async () => {},
  scheduleNotificationAsync: async () => "",
  addNotificationReceivedListener: () => ({ remove() {} }),
  getExactAlarmPermissionsAsync: async () => ({ granted: true }),
  requestExactAlarmPermissionsAsync: async () => ({ granted: true }),
}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });

const R = () => import("@utopia/native/reminders");
const start = new Date("2030-01-08T09:00").getTime();
const good = (id: string) => ({ app: "meds", id, title: id, body: "", repeat: "day", start, at: start, v: id, wall: { start: "2030-01-08T09:00:00.000", next: "2030-01-08T09:00:00.000", in: "x" } });
const kept = () => JSON.parse(store.get("utopia:reminders")!) as Record<string, unknown>[];
beforeEach(() => (store.clear(), vi.useFakeTimers({ now: new Date("2030-01-07T08:00") })));

describe("one bad entry among three good ones", () => {
  it.each([
    ["a zone nobody knows", { wall: { ...good("bad").wall, zone: "Asia/Calcuta" } }],
    ["a damaged wall start", { wall: { ...good("bad").wall, start: "soon" } }],
    ["a damaged wall next", { wall: { start: "2030-01-08T09:00:00.000", in: "x" } }],
    ["a damaged wall", { wall: {} }],
    ["an `at` that is no number", { at: "later" }],
    ["no wall and an `at` that is no number", { at: "later", wall: undefined }],
  ])("%s: all four stay through a save", async (_, damage) => {
    const bad = { ...good("bad"), ...damage };
    store.set("utopia:reminders", JSON.stringify([good("a"), bad, good("b"), good("c")]));
    const { remind, reminders } = await R();
    expect(reminders().map((r) => r.id)).toEqual(["a", "bad", "b", "c"]);
    await remind({ id: "new", title: "New", at: "2030-01-09T09:00" }, "meds");
    expect(kept().map((r) => r.id)).toEqual(["a", "bad", "b", "c", "new"]);
    // an entry that cannot be converted is written back exactly as it was
    if ("wall" in damage) expect(kept()[1]).toEqual(bad);
    else expect(kept()[1].at).toBe(start);
  });

  it("an unknown zone is refused in plain words and nothing changes", async () => {
    store.set("utopia:reminders", JSON.stringify([good("a")]));
    const { remind } = await R();
    await expect(remind({ id: "z", title: "Z", at: "2030-01-08T09:00", repeat: "day", zone: "Asia/Calcuta" }, "meds")).rejects.toThrow('"Asia/Calcuta" is not a time zone');
    expect(kept().map((r) => r.id)).toEqual(["a"]);
  });
});

it("a 2.8.7 reminder rescheduled in 2.8.8 gets its wall time", async () => {
  store.set("utopia:reminders", JSON.stringify([{ app: "meds", id: "pill", title: "Pill", body: "", repeat: "day", start, at: start, v: "old" }]));
  const { remind } = await R();
  await remind({ id: "pill", title: "Pill", at: "2030-01-08T10:00", repeat: "day" }, "meds");
  const [r] = kept() as { start: number; at: number; repeat: "day"; wall: unknown }[];
  expect(r.wall).toMatchObject({ start: "2030-01-08T10:00:00.000", next: "2030-01-08T10:00:00.000" });
  const ten = new Date("2030-01-08T10:00").getTime();
  expect(r.at).toBe(ten);
});
