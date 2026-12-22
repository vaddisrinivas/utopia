import { describe, expect, it, vi } from "vitest";
import { sleep, timeout } from "@utopia/util/time";
import { clamp, clamp01 } from "@utopia/util/math";

describe("util time", () => {
  it("sleep resolves after the delay", async () => {
    vi.useFakeTimers();
    let done = false;
    const p = sleep(50).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(49);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(done).toBe(true);
    vi.useRealTimers();
  });
  it("timeout passes a fast promise and rejects a slow one with the message", async () => {
    await expect(timeout(Promise.resolve(7), 50, "late")).resolves.toBe(7);
    await expect(timeout(new Promise(() => {}), 5, "late")).rejects.toThrow("late");
  });
});

describe("util math", () => {
  it("clamp limits both ends and keeps inside values", () => {
    expect([clamp(5, 0, 3), clamp(-2, 0, 3), clamp(2, 0, 3), clamp(-9, -1, 1)]).toEqual([3, 0, 2, -1]);
  });
  it("clamp01 limits to 0..1", () => expect([clamp01(-1), clamp01(0.4), clamp01(2)]).toEqual([0, 0.4, 1]));
});
