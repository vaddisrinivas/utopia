// An error says what to do: no connection, a refused AI key, a busy service; anything else is its own first line without an address.
import { describe, expect, it, vi } from "vitest";

vi.doMock("expo-localization", () => ({ getLocales: () => [] }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem() {}, removeItem() {} } });
const { howToFix } = await import("../src/shell/failure");

describe("howToFix", () => {
  it.each(["Failed to fetch", "Load failed", "TypeError: NetworkError when attempting to fetch resource.", "fetch failed", "The request timed out"])("%s: says to check the connection and that nothing was lost", (m) => {
    expect(howToFix(new TypeError(m))).toMatch(/Check your internet connection.*Nothing was lost/);
  });
  it("a refused AI key points at Settings › AI, only for the assistant", () => {
    expect(howToFix(new Error("401 Incorrect API key provided"), true)).toMatch(/Settings › AI/);
    expect(howToFix(new Error("401 Incorrect API key provided"))).not.toMatch(/Settings/);
  });
  it("chat with no AI says what to do, never the SDK's bare 'An error occurred.' (ADR 0064)", () => {
    for (const m of ["An error occurred.", "No AI"]) expect(howToFix(new Error(m), true)).toBe("This needs an AI helper. Set one up in Settings › AI.");
  });
  it("a busy service says to wait, in the words of its kind", () => {
    expect(howToFix(new Error("429 Too Many Requests"), true)).toMatch(/quota/);
    expect(howToFix(new Error("429 Too Many Requests"))).toMatch(/pause/);
  });
  it("anything else keeps its first line, without a web address", () => {
    expect(howToFix(new Error("This download doesn't match its listing\nstack"))).toBe("This download doesn't match its listing");
    expect(howToFix(new Error("Bad file at https://example.com/x.json now"))).toBe("Bad file at now");
    expect(howToFix(undefined)).toBe("Something went wrong. Try again.");
  });
});
