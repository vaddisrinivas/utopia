// @no-shell
// When the "Safari may delete your data" note shows, and the one ask for persistent storage.
import { afterEach, describe, expect, it, vi } from "vitest";
import { isSafari, keepStorage, resetKeep, showKeepNote, storageState, type Env } from "@utopia/sync/persist";

const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const MAC_SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const IOS_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1";
const env = (o: Partial<Env> = {}): Env => ({ web: true, ua: SAFARI, standalone: false, persistent: false, dismissed: false, ...o });

describe("the Safari storage note", () => {
  it("shows in a Safari tab", () => {
    expect(showKeepNote(env())).toBe(true);
    expect(showKeepNote(env({ ua: MAC_SAFARI }))).toBe(true);
  });
  it("not as a Home Screen app", () => expect(showKeepNote(env({ standalone: true }))).toBe(false));
  it("not in Chrome, on Mac or iPhone", () => {
    expect(showKeepNote(env({ ua: CHROME }))).toBe(false);
    expect(isSafari(IOS_CHROME)).toBe(false);
  });
  it("stays dismissed", () => expect(showKeepNote(env({ dismissed: true }))).toBe(false));
  it("not when storage is already persistent", () => expect(showKeepNote(env({ persistent: true }))).toBe(false));
  it("not in a phone's native app", () => expect(showKeepNote(env({ web: false }))).toBe(false));
});

describe("asking the browser to keep storage", () => {
  afterEach(() => (resetKeep(), vi.unstubAllGlobals()));
  it("asks once however many saves", async () => {
    const persist = vi.fn(async () => true);
    vi.stubGlobal("navigator", { storage: { persist } });
    resetKeep();
    expect(await Promise.all([keepStorage(), keepStorage()])).toEqual([true, true]);
    await keepStorage();
    expect(persist).toHaveBeenCalledTimes(1);
  });
  it("reports persistence and space used", async () => {
    vi.stubGlobal("navigator", { storage: { persisted: async () => false, estimate: async () => ({ usage: 5e6, quota: 2e9 }) } });
    expect(await storageState()).toEqual({ persistent: false, used: 5e6, quota: 2e9 });
  });
});
