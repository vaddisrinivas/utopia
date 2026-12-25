// @no-shell
// What an app holds (a link, a port, a player) is let go when its screen closes, when it is removed, and when it loses the permission.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GRACE, hold, onScreen, release } from "@utopia/util/held";
import { emitRemoved } from "@utopia/util/removed";
import { perms } from "@utopia/runtime/perms";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) } });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => (release("a"), release("b"), vi.useRealTimers()));

describe("held hardware", () => {
  it("is freed once, a short while after the app's last screen closes, unless it is reopened first", () => {
    const free = vi.fn(), other = vi.fn();
    const one = onScreen("a"), two = onScreen("a");
    hold("a", "x", "bluetooth", free);
    hold("b", "x", "bluetooth", other);
    one();
    vi.advanceTimersByTime(GRACE);
    expect(free).not.toHaveBeenCalled();
    two();
    vi.advanceTimersByTime(GRACE - 1);
    const again = onScreen("a");
    vi.advanceTimersByTime(GRACE);
    expect(free).not.toHaveBeenCalled();
    again();
    vi.advanceTimersByTime(GRACE);
    release("a");
    expect(free).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
  });

  it("is freed when the app is removed", () => {
    const free = vi.fn();
    hold("a", "x", "serial", free);
    emitRemoved("a");
    expect(free).toHaveBeenCalled();
  });

  it("is freed when that permission is switched off, and only that one", () => {
    const ble = vi.fn(), mic = vi.fn();
    hold("a", "ble", "bluetooth", ble);
    hold("a", "rec", "microphone", mic);
    perms.allow("a", "bluetooth", false);
    expect([ble.mock.calls.length, mic.mock.calls.length]).toEqual([1, 0]);
  });

  it("dropping what was held keeps it from being freed", () => {
    const free = vi.fn();
    hold("a", "x", null, free)();
    release("a");
    expect(free).not.toHaveBeenCalled();
  });
});
