// Recently removed keeps an app for the 30 days it promises: however many there are, whatever the clock says, and it says so when there is no room.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { ls, secrets } from "./backupWorld";

vi.doMock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
const { library, setAside } = await import("@utopia/device/device");
const { isLocked, relock, unlock } = await import("@utopia/sync/applock");
const { parsePackage } = await import("@utopia/runtime/package");
const { runDue } = await import("@utopia/runner/schedule");

const phone = async () => void ((await import("react-native")).Platform.OS = "ios"); // one that can check it is you
const NOW = new Date(2026, 11, 23, 12).getTime(), DAY = 864e5, file = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));
const put = (id: string, name = id) => { library.install(parsePackage({ ...file, name: id, utopia: { ...file.utopia, id } })); library.save(id, { habits: [{ id: "a", name }] }); };
const ids = () => library.trash().map((t) => t.id), back = (id: string) => library.untrash(library.trash().find((t) => t.id === id)!.at);
const on = (from: number, days: number) => { for (let i = 0; i < days; i++) { vi.setSystemTime(from + i * DAY); library.daySeen(); } };
let full = false;
const setItem = localStorage.setItem.bind(localStorage);
localStorage.setItem = (k: string, v: string) => { if (full && k === "utopia:trash") throw new Error("QuotaExceededError"); setItem(k, v); };
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: NOW }); full = false; ls.clear(); secrets.clear(); library.daySeen(); });
afterEach(async () => { vi.useRealTimers(); (await import("react-native")).Platform.OS = "web"; });

describe("more than five", () => {
  it("six removed one after another: all come back with data, History and lock", async () => {
    const six = ["a1", "a2", "a3", "a4", "a5", "a6"];
    for (const id of six) { put(id); library.keep(id, "t"); library.save(id, { habits: [{ id: "a", name: `${id} now` }] }); }
    await phone(); await library.setLock("a1", true); relock();
    const sealed = ls.get("utopia:data:a1");
    for (const id of six) { vi.setSystemTime(Date.now() + 1000); library.remove(id); }
    expect(ids().sort()).toEqual(six);
    for (const id of six) back(id);
    expect(ids()).toEqual([]);
    for (const id of six.slice(1)) { expect(library.data(id)).toEqual({ habits: [{ id: "a", name: `${id} now` }] }); expect(library.history(id)).toHaveLength(1); }
    expect(ls.get("utopia:data:a1")).toBe(sealed); expect(isLocked("a1")).toBe(true);
    await unlock("a1", "a1"); expect(library.data("a1")).toEqual({ habits: [{ id: "a", name: "a1 now" }] }); expect(library.history("a1")).toHaveLength(1);
  });
  it("no room for one more: it says what to do, and nothing is removed or dropped", () => {
    put("a1"); put("a2"); library.remove("a1"); full = true;
    expect(() => library.remove("a2")).toThrow(/No room to keep a copy of a2, so it wasn't removed.*Recently removed apps/);
    expect(library.data("a2")).toEqual({ habits: [{ id: "a", name: "a2" }] }); expect(ids()).toEqual(["a1"]);
    full = false; library.emptyTrash(); library.remove("a2"); expect(ids()).toEqual(["a2"]);
  });
  it("no room while setting an app aside, or while taking that back: nothing is removed", () => {
    const habits = (id: string) => ({ habits: [{ id: "a", name: id }] });
    put("a1"); full = true;
    expect(() => setAside("a1")).toThrow(/it wasn't removed/);
    expect(library.data("a1")).toEqual(habits("a1")); expect(library.ids()).toContain("a1-2");
    full = false; put("a2"); const undo = setAside("a2"); full = true;
    expect(undo).toThrow();
    expect(library.data("a2-2")).toEqual(habits("a2")); expect(ids()).toContain("a2"); // the copy stays, and yours is still in Recently removed
  });
});

describe("a wrong clock", () => {
  /** `a1` is removed, the clock jumps, another app is removed, a day is counted, the clock is right again. */
  const jump = (by: number) => { put("a1"); put("a2"); library.remove("a1"); vi.setSystemTime(NOW + by); library.remove("a2"); library.daySeen(); vi.setSystemTime(NOW + 6e4); library.daySeen(); };
  it("31 days, a year ahead, a year back for a moment: both are still there", () => { for (const by of [31 * DAY, 366 * DAY, -366 * DAY]) { ls.clear(); vi.setSystemTime(NOW); library.daySeen(); jump(by); expect(ids().sort()).toEqual(["a1", "a2"]); } });
  it("a start of Utopia while the clock is wrong", async () => { put("a1"); library.remove("a1"); vi.setSystemTime(NOW + 400 * DAY); await runDue(); expect(ids()).toEqual(["a1"]); vi.setSystemTime(NOW + 6e4); await runDue(); expect(ids()).toEqual(["a1"]); });
  it("a device that starts in 1970 each time until it is online keeps them too", () => { put("a1"); library.remove("a1"); for (let i = 0; i < 40; i++) { vi.setSystemTime(i); library.daySeen(); vi.setSystemTime(NOW + i * 6e4); library.daySeen(); } expect(ids()).toEqual(["a1"]); });
  it("a wrong date at each start, 40 times in one day, another one each time: still there, also under the last wrong one", () => {
    put("a1"); library.remove("a1");
    for (let i = 1; i <= 40; i++) { vi.setSystemTime(NOW + (400 + i * 3) * DAY); library.daySeen(); expect(ids(), `start ${i}`).toEqual(["a1"]); vi.setSystemTime(NOW + i * 6e4); library.daySeen(); }
    expect(ids()).toEqual(["a1"]);
  });
  it("removed under a date ahead, one still goes after 30 days on", () => { vi.setSystemTime(NOW + 366 * DAY); put("a1"); library.remove("a1"); on(NOW, 31); expect(ids()).toEqual(["a1"]); on(NOW + 31 * DAY, 1); expect(ids()).toEqual([]); });
  it("the next removal after one dated ahead has today's date", () => { put("a1"); put("a2"); vi.setSystemTime(NOW + 366 * DAY); library.remove("a1"); vi.setSystemTime(NOW); library.remove("a2"); expect(library.trash()[0].at).toBe(NOW); });
  it("two removed in one moment can each be put back", () => { put("a1"); put("a2"); library.remove("a1"); library.remove("a2"); back("a1"); expect(ids()).toEqual(["a2"]); expect(library.data("a1")).toBeTruthy(); });
});

describe("a clock that is right", () => {
  it("30 days on: there on day 30, gone on day 31, with its parked key", async () => {
    await phone(); put("a1"); await library.setLock("a1", true); library.remove("a1");
    const parked = () => [...secrets].filter(([k, v]) => k.startsWith("lock.trash.") && v).length; expect(parked()).toBe(1);
    on(NOW + DAY, 29); expect(ids()).toEqual(["a1"]);
    on(NOW + 30 * DAY, 2); expect(ids()).toEqual([]); expect(parked()).toBe(0);
  });
  it("a device off for a month keeps them until it was on for 30 days", () => { put("a1"); library.remove("a1"); on(NOW + 60 * DAY, 29); expect(ids()).toEqual(["a1"]); on(NOW + 89 * DAY, 3); expect(ids()).toEqual([]); });
  it("one removed under 2.8.7, without a count, gets its 30 days from the first day counted", () => {
    put("a1"); library.remove("a1");
    ls.set("utopia:trash", JSON.stringify(JSON.parse(ls.get("utopia:trash")!).map(({ n: _, ...t }: { n: number }) => t))); ls.delete("utopia:days");
    on(NOW + DAY, 29); expect(ids()).toEqual(["a1"]); on(NOW + 30 * DAY, 3); expect(ids()).toEqual([]);
  });
});
