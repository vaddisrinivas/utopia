// The background run: reminders that can't be planned don't stop the backup that is due.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { onWake } from "@utopia/util/wake";

const autoBackup = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" } }));
const order = vi.hoisted(() => [] as string[]);
const runSchedules = vi.hoisted(() => vi.fn(async (): Promise<void> => undefined));
vi.mock("@utopia/runner/flows", () => ({ runSchedules, checkToEnd: async () => void order.push("workflows") }));
vi.mock("@utopia/sync/storage", async (orig) => ({ ...(await orig<typeof import("@utopia/sync/storage")>()), openStorage: async () => undefined }));
vi.mock("@utopia/device/modes", () => ({ catchUpFocus: async () => undefined }));
vi.mock("@utopia/device/backups", () => ({ autoBackup }));
vi.mock("@utopia/net/log", () => ({ log: () => undefined }));
const { backgroundRun } = await import("@utopia/runner/background");

describe("a background run", () => {
  it("still backs up when a reminder can't be planned", async () => {
    onWake(async () => { throw new Error("the system refused a notification"); });
    await backgroundRun(1);
    expect(autoBackup).toHaveBeenCalled();
  });
  it.each([["over data newer than the code", "utopia:floor", "99"], ["before the question about an earlier install's keys is answered", "utopia:before", "1"]])("%s it runs nothing: nothing goes out", async (_, key, value) => {
    vi.stubGlobal("localStorage", { getItem: (k: string) => (k === key ? value : null), setItem: () => undefined, removeItem: () => undefined });
    autoBackup.mockClear(); runSchedules.mockClear(); order.length = 0;
    try { expect(await backgroundRun(1)).toBe(true); } finally { vi.unstubAllGlobals(); }
    expect([autoBackup.mock.calls.length, runSchedules.mock.calls.length, order]).toEqual([0, 0, []]);
  });
  it("nor does a place being reached", () => expect(readFileSync("packages/runner/geofence.ts", "utf8")).toMatch(/heldBy\(\) \|\| shut\(\) \|\| unanswered\(\)\) return;\s+enqueue/));
  it("leaves no timer behind once its parts are done: a runner started for one pass would stay up until the last one rang", async () => {
    vi.useFakeTimers();
    try { await backgroundRun(1); expect(vi.getTimerCount()).toBe(0); } finally { vi.useRealTimers(); }
  });
  it("reminders, the backup, then the rest: a schedule that never returns holds up no workflow, all within 30 seconds", async () => {
    vi.useFakeTimers();
    onWake(async () => void order.push("reminders"));
    autoBackup.mockImplementation(async () => void order.push("backup"));
    runSchedules.mockImplementation(() => (order.push("schedules"), new Promise(() => undefined)));
    order.length = 0;
    const run = backgroundRun(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(order).toEqual(["reminders", "backup", "schedules", "workflows"]);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    vi.useRealTimers();
    expect(await run).toBe(false);
  });
});
