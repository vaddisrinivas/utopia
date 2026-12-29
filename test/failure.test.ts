// An error says what to do: no connection, a refused AI key, a busy service; anything else is its own first line without an address.
import { describe, expect, it, vi } from "vitest";

vi.doMock("expo-localization", () => ({ getLocales: () => [] }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem() {}, removeItem() {} } });
const failureMod = await import("@utopia/util/failure");
const say = await import("@utopia/util/say");
const { howToFix } = failureMod;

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

describe("in the person's language", () => {
  it("an error of Utopia's own keeps its translation, and a refused permission names what to allow", () => {
    const { w } = say.hook;
    say.hook.w = (t, v = {}) => w(({ "{name} is locked: unlock it first": "{name} ist gesperrt", "Allow this for Utopia in your device or browser settings: {what}.": "Erlaube Utopia: {what}.", camera: "Kamera" } as Record<string, string>)[t] ?? t, v);
    try {
      expect(howToFix(new say.UserError("{name} is locked: unlock it first", { name: "Notes" }))).toBe("Notes ist gesperrt");
      expect(howToFix(say.notAllowed("camera"))).toBe("Erlaube Utopia: Kamera.");
    } finally { say.hook.w = w; }
  });
});

describe("developer text never reaches a person (APPFIX3)", () => {
  const { plain } = await_plain();
  it.each(["nav.go is not declared in this app's capabilities", "No capability diagnostics.save", "Stopped halfway: sys.x is only for Utopia's own apps", "chat.y is not an op"])("%s becomes one plain sentence", (m) => {
    for (const out of [plain(m), howToFix(new Error(m))]) {
      expect(out).toBe("This app can't do that here.");
      expect(out).not.toMatch(/nav\.go|diagnostics|capabilit|declared|\bop\b/i);
    }
  });
  it("ordinary text passes through", () => expect(plain("Saved")).toBe("Saved"));
});
function await_plain() { return say; }
