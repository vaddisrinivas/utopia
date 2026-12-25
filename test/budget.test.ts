// @no-shell
// Call budgets: the sliding window, the daily ask cap (survives a reload), tool-app exemption, and denied calls not counting.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
const { checkBudget, resetBudgets } = await import("@utopia/runtime/budget");
const { perms, checkNative } = await import("@utopia/runtime/perms");

const MIN = 6e4, DAY = 864e5, OVER = "is doing that too often";
beforeEach(() => { store.clear(); resetBudgets(); });

describe("sliding window", () => {
  it("allows the limit, refuses the next, and frees a slot as old calls age out", () => {
    for (let i = 0; i < 10; i++) expect(checkBudget("a", "notify", false, i * 1000)).toBeNull();
    expect(checkBudget("a", "notify", false, 10_000)).toBe(OVER);
    expect(checkBudget("a", "notify", false, MIN)).toBeNull(); // the call at t=0 has aged out
    expect(checkBudget("a", "notify", false, MIN + 500)).toBe(OVER);
  });
  it("is per app and per kind; unlisted kinds are unlimited", () => {
    for (let i = 0; i < 10; i++) checkBudget("a", "notify", false, 0);
    expect(checkBudget("a", "notify", false, 1)).toBe(OVER);
    expect(checkBudget("b", "notify", false, 1)).toBeNull();
    expect(checkBudget("a", "speak", false, 1)).toBeNull();
    for (let i = 0; i < 100; i++) expect(checkBudget("a", "haptic", false, 1)).toBeNull();
  });
  it("fetch 60 and speak 20 a minute", () => {
    for (let i = 0; i < 60; i++) expect(checkBudget("a", "fetch", false, 0)).toBeNull();
    expect(checkBudget("a", "fetch", false, 1)).toBe(OVER);
    for (let i = 0; i < 20; i++) expect(checkBudget("a", "speak", false, 0)).toBeNull();
    expect(checkBudget("a", "speak", false, 1)).toBe(OVER);
  });
  it("a reload (fresh memory) resets the minute window", () => {
    for (let i = 0; i < 10; i++) checkBudget("a", "notify", false, 0);
    resetBudgets();
    expect(checkBudget("a", "notify", false, 1)).toBeNull();
  });
});

describe("daily ask cap", () => {
  it("20 a minute, 200 a day, and it survives a reload", () => {
    let t = 0;
    for (let i = 0; i < 200; i++) { expect(checkBudget("a", "ask", false, t)).toBeNull(); t += 30_000; } // 2 a minute
    resetBudgets(); // reload: minute window gone, daily count stays
    expect(checkBudget("a", "ask", false, t)).toBe(OVER);
    expect(checkBudget("a", "ask", false, DAY + 1)).toBeNull(); // the first has aged out
  });
  it("stores only times, never prompts, under one key", () => {
    checkBudget("a", "ask", false, 5);
    expect([...store.keys()]).toEqual(["utopia:askday"]);
    expect(JSON.parse(store.get("utopia:askday")!)).toEqual({ a: [5] });
  });
  it("20 a minute still applies", () => {
    for (let i = 0; i < 20; i++) expect(checkBudget("a", "ask", false, 0)).toBeNull();
    expect(checkBudget("a", "ask", false, 1)).toBe(OVER);
  });
});

describe("exemption and denial", () => {
  it("exempt apps are never limited or counted", () => {
    for (let i = 0; i < 300; i++) expect(checkBudget("tool-x", "ask", true, 0)).toBeNull();
    expect(store.size).toBe(0);
  });
  it("a denied call is refused before the budget and not counted", () => {
    perms.allow("a", "notify", false);
    const wrapper = (now: number) => checkNative("a", "notify") ?? checkBudget("a", "notify", false, now);
    for (let i = 0; i < 50; i++) expect(wrapper(0)).toMatch(/may not use/);
    perms.allow("a", "notify", true);
    for (let i = 0; i < 10; i++) expect(wrapper(0)).toBeNull();
    expect(wrapper(1)).toBe(OVER);
  });
});
