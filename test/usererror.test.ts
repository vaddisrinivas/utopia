// Errors a person reads carry their English template and values; the shell renders them through w() in the person's language and never masks the real cause.
import { describe, expect, it, vi } from "vitest";
vi.doMock("expo-localization", () => ({ getLocales: () => [] }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem() {}, removeItem() {} } });

describe("UserError and said()", () => {
  it("message is the filled English; template and values stay for translation", async () => {
    const { UserError } = await import("@utopia/util/say");
    const e = new UserError("That address said {status}", { status: 404 });
    expect(e.message).toBe("That address said 404");
    expect(e.template).toBe("That address said {status}");
  });
  it("said() renders a UserError through w() and shows an unknown error's own message, never a stock line", async () => {
    const { said } = await import("../src/shell/strings/localize");
    const { UserError } = await import("@utopia/util/say");
    expect(said(new UserError("That address said {status}", { status: 404 }))).toBe("That address said 404");
    expect(said(new Error("boom\nstack"))).toBe("Couldn't add that: boom");
    expect(said(new Error("boom\nstack"), false)).toBe("boom");
  });
  it("each incident has its own message", async () => {
    const { parseBackup } = await import("@utopia/device/backup");
    const { fromAny } = await import("@utopia/device/device");
    const { UserError } = await import("@utopia/util/say");
    const msg = (f: () => unknown) => { try { f(); } catch (e) { return e instanceof UserError ? e.template : "RAW:" + (e as Error).message; } return "none"; };
    expect(msg(() => parseBackup("nope"))).toBe("That isn't a Utopia backup");
    const real = globalThis.fetch;
    try {
      globalThis.fetch = (async () => new Response("<html>")) as never;
      await expect(fromAny("https://x.test/a")).rejects.toBeInstanceOf(UserError);
      globalThis.fetch = (async () => { throw new TypeError("x"); }) as never;
      await expect(fromAny("https://x.test/a")).rejects.toBeInstanceOf(UserError);
      globalThis.fetch = (async () => new Response("", { status: 503 })) as never;
      await expect(fromAny("https://x.test/a")).rejects.toMatchObject({ values: { status: 503 } });
    } finally { globalThis.fetch = real; }
  });
});
