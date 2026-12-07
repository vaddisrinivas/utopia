import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ start: vi.fn(() => true), stop: vi.fn(() => true), face: true, pass: true, os: { OS: "ios" } }));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => ({ start: m.start, stop: m.stop }) }));
vi.mock("react-native", () => ({ Platform: m.os }));
vi.mock("expo-local-authentication", () => ({
  hasHardwareAsync: async () => m.face,
  isEnrolledAsync: async () => m.face,
  authenticateAsync: async () => ({ success: m.pass }),
}));

const store = new Map<string, string>();
globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as Storage;
const { canUseFace, lockTo, lockedApp, repin, unlock } = await import("../src/utopia/lock");

describe("lock to one app", () => {
  beforeEach(() => (store.clear(), vi.clearAllMocks(), (m.face = true), (m.pass = true), (m.os.OS = "ios")));

  it("locks with a PIN of 4+ digits, pins the screen, and keeps no plain PIN", () => {
    expect(() => lockTo("audio-loop", "12")).toThrow(/4 to 12 digits/);
    expect(() => lockTo("audio-loop", "12ab")).toThrow(/digits/);
    expect(lockedApp()).toBeNull();
    lockTo("audio-loop", "2468");
    expect(lockedApp()).toBe("audio-loop");
    expect(m.start).toHaveBeenCalledTimes(1);
    expect(store.get("utopia:lock")).not.toContain("2468");
  });

  it("a wrong PIN keeps it locked; the right PIN unlocks and unpins", async () => {
    lockTo("audio-loop", "2468");
    expect(await unlock("1111")).toBe(false);
    expect(lockedApp()).toBe("audio-loop");
    expect(m.stop).not.toHaveBeenCalled();
    expect(await unlock("2468")).toBe(true);
    expect(lockedApp()).toBeNull();
    expect(m.stop).toHaveBeenCalledTimes(1);
  });

  it("Face ID / passcode unlocks; a failed or missing one doesn't", async () => {
    lockTo("notes", "2468");
    m.pass = false;
    expect(await unlock()).toBe(false);
    m.face = false;
    m.pass = true;
    expect(await canUseFace()).toBe(false);
    expect(await unlock()).toBe(false); // nothing set up: only the PIN works
    m.face = true;
    expect(await unlock()).toBe(true);
    expect(lockedApp()).toBeNull();
  });

  it("no Face ID on the web; re-pins on launch only while locked", async () => {
    m.os.OS = "web";
    expect(await canUseFace()).toBe(false);
    repin();
    expect(m.start).not.toHaveBeenCalled();
    lockTo("notes", "2468");
    repin();
    expect(m.start).toHaveBeenCalledTimes(2);
    expect(await unlock()).toBe(false); // web: only the PIN
    expect(await unlock("2468")).toBe(true);
    expect(await unlock()).toBe(true); // not locked: nothing to do
  });
});
