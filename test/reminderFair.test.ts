// One repeating reminder can't take all 64 places the OS keeps, and a background run tops them up.
// @isolate
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

const held = new Map<string, unknown>(), store = new Map<string, string>();
vi.stubGlobal("localStorage", { get length() { return store.size; }, key: (i: number) => [...store.keys()][i] ?? null, getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
vi.mock("@utopia/util/store", async (orig) => ({ ...(await orig<object>()), ls: () => ({ getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }) }));
vi.mock("expo-notifications", () => ({ SchedulableTriggerInputTypes: { DATE: "date", DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" },
  getAllScheduledNotificationsAsync: async () => [...held.keys()].map((identifier) => ({ identifier })), cancelScheduledNotificationAsync: async (i: string) => void held.delete(i),
  scheduleNotificationAsync: async (n: { identifier: string }) => void held.set(n.identifier, n), setNotificationCategoryAsync: async () => undefined, setNotificationHandler: () => undefined, addNotificationReceivedListener: () => ({ remove() {} }) }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" } }));

await import("@utopia/device/device"); // the library the background run reads
const { plan } = await import("@utopia/native/reminders");
const { keygen, sign } = await import("@utopia/spec/sign"), { dropRules, takeRules } = await import("@utopia/net/manage");
const { AppState } = await import("react-native");
const { startReminders } = await import("@utopia/native/reminders");
const DAY = 864e5, at = (d: number) => Date.now() + d * DAY;
const r = (id: string, start: number, repeat?: string) => ({ app: id, id, title: id, body: "", start, at: start, v: id, urgency: "urgent", ...(repeat && { repeat }) });

describe("the OS's 64 places", () => {
  beforeEach(() => void (held.clear(), store.clear()));
  it("gives every reminder its next time before any gets a second", async () => {
    store.set("utopia:reminders", JSON.stringify([r("pills", at(3), "day"), r("passport", at(80))]));
    await plan();
    expect(held.size).toBe(64);
    expect([...held.keys()].filter((i) => i.includes(":passport:"))).toHaveLength(1);
  });
  it("a yearly one with a lead takes no place that another reminder's next time needs (ADR 0127)", async () => {
    const others = Array.from({ length: 63 }, (_, i) => r(`o${i}`, at(100 + i)));
    store.set("utopia:reminders", JSON.stringify([{ ...r("birthday", at(40), "year"), before: 7 * 86400 }, ...others]));
    await plan();
    const ids = [...held.keys()];
    expect(ids.filter((i) => i.includes(":birthday:"))).toHaveLength(1);
    expect(others.filter((o) => !ids.some((i) => i.includes(`:${o.v}:`)))).toEqual([]);
  });
  it("is topped up by a background run", async () => {
    store.set("utopia:reminders", JSON.stringify([r("pills", at(3), "day")]));
    const { backgroundRun } = await import("@utopia/runner/background");
    expect(await backgroundRun()).toBe(true);
    expect(held.size).toBe(64);
  });
});
it("the phone holds no reminder of an app this device's manager closed, and gets them back (ADR 0172)", async () => {
  held.clear(); store.clear();
  store.set("utopia:reminders", JSON.stringify([r("diary", at(3)), r("notes", at(4))]));
  const listens = vi.spyOn(AppState, "addEventListener").mockReturnValue({ remove() {} } as never), stop = startReminders(() => undefined), boss = keygen(), has = () => ["diary", "notes"].filter((v) => [...held.keys()].some((i) => i.includes(`:${v}:`)));
  await plan();
  expect(has()).toEqual(["diary", "notes"]);
  expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: [], by: "Asha", to: "me", n: 1, group: "g", name: "G", limits: { scope: "all" as const, apps: ["notes"] } }, boss.secret), boss.key, "me")).toBe("");
  await vi.waitFor(() => expect(has()).toEqual(["notes"]));
  dropRules("shop");
  await vi.waitFor(() => expect(has()).toEqual(["diary", "notes"]));
  stop(); listens.mockRestore();
});
