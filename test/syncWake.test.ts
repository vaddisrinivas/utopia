// A device takes in other devices' changes when it comes back to the front, when the network returns, and now and then: never overlapping, never crowded.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = { config: null as unknown, folder: 0, rounds: 0, fail: false, hold: null as Promise<void> | null };
let appChange: ((s: string) => void) | undefined;
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ AppState: { currentState: "active", addEventListener: (_: string, f: (s: string) => void) => ((appChange = f), { remove: () => (appChange = undefined) }) } })) }));
vi.mock("@utopia/device/device", () => ({ library: { syncConfig: () => state.config, folderAt: () => state.folder, sync: async () => { state.rounds++; await state.hold; if (state.fail) throw new Error("offline"); return true; } } }));
const { wake, startSyncWake, reset } = await import("@utopia/sync/syncWake");

beforeEach(() => { Object.assign(state, { config: { relay: "r", code: "c" }, folder: 0, rounds: 0, fail: false, hold: null }); reset(); });
afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals()));

describe("syncWake", () => {
  it("does nothing while sync is off", async () => {
    state.config = null;
    expect(await wake(1e6)).toBe(false);
    expect(state.rounds).toBe(0);
  });
  it("syncs once when on, and not again within 5 seconds", async () => {
    expect(await wake(1e6)).toBe(true);
    expect(await wake(1e6 + 4_000)).toBe(false);
    expect(await wake(1e6 + 5_000)).toBe(true);
    expect(state.rounds).toBe(2);
  });
  it("a clock set back doesn't stop the wake-ups until it has caught up", async () => {
    expect(await wake(9e8)).toBe(true);
    expect(await wake(1e6)).toBe(true);
    expect(await wake(1e6 + 4_000)).toBe(false);
  });
  it("a folder alone counts as sync being on", async () => {
    state.config = null; state.folder = 1;
    expect(await wake(1e6)).toBe(true);
  });
  it("never overlaps a round that is still running", async () => {
    let done!: () => void;
    state.hold = new Promise<void>((r) => (done = r));
    const first = wake(1e6);
    expect(await wake(1e6 + 60_000)).toBe(false);
    done();
    await first;
    expect(state.rounds).toBe(1);
  });
  it("a failed round is quiet and the next wake still goes", async () => {
    state.fail = true;
    await expect(wake(1e6)).resolves.toBe(true);
    state.fail = false;
    await expect(wake(1e6 + 6_000)).resolves.toBe(true);
    expect(state.rounds).toBe(2);
  });
  it("wakes when the app returns to the front, when the network returns and every minute; stops when told", async () => {
    vi.useFakeTimers({ now: 5e6 });
    const heard: Record<string, () => void> = {};
    vi.stubGlobal("addEventListener", (e: string, f: () => void) => void (heard[e] = f));
    vi.stubGlobal("removeEventListener", (e: string) => void delete heard[e]);
    const stop = startSyncWake();
    appChange!("background");
    await vi.advanceTimersByTimeAsync(0);
    expect(state.rounds).toBe(0); // leaving is not a wake
    appChange!("active");
    await vi.advanceTimersByTimeAsync(0);
    expect(state.rounds).toBe(1);
    await vi.advanceTimersByTimeAsync(6_000);
    heard.online();
    await vi.advanceTimersByTimeAsync(0);
    expect(state.rounds).toBe(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state.rounds).toBe(3);
    stop();
    expect(appChange).toBeUndefined();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(state.rounds).toBe(3);
    expect(heard.online).toBeUndefined();
  });
});
