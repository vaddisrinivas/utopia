import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ start: vi.fn(() => true), stop: vi.fn(() => true), face: true, pass: true, os: { OS: "ios" } }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined, requireNativeView: () => () => null, ...(({ requireOptionalNativeModule: () => ({ start: m.start, stop: m.stop }) })) }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: m.os })) }));
vi.mock("expo-local-authentication", () => ({
  hasHardwareAsync: async () => m.face,
  isEnrolledAsync: async () => m.face,
  authenticateAsync: async () => ({ success: m.pass }),
}));

const store = new Map<string, string>();
globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as Storage;
const { canUseFace, hasCode, lockTo, lockedApp, pass, relock, repin, settingsOpen, showAll } = await import("@utopia/device/lock");

describe("one app only", () => {
  beforeEach(() => (store.clear(), relock(), vi.clearAllMocks(), (m.face = true), (m.pass = true), (m.os.OS = "ios")));

  it("with no exit code it shows one app, leaves Settings open, and doesn't pin the screen", async () => {
    lockTo("audio-loop");
    expect(lockedApp()).toBe("audio-loop");
    expect(hasCode()).toBe(false);
    expect(settingsOpen()).toBe(true);
    expect(await pass()).toBe(true);
    repin();
    expect(m.start).not.toHaveBeenCalled();
    showAll();
    expect(lockedApp()).toBeNull();
  });

  it("an exit code is 4+ digits, pins the screen, and is never kept in the clear", () => {
    expect(() => lockTo("audio-loop", "12")).toThrow(/4 to 12 digits/);
    expect(() => lockTo("audio-loop", "12ab")).toThrow(/digits/);
    expect(lockedApp()).toBeNull();
    lockTo("audio-loop", "2468");
    expect(lockedApp()).toBe("audio-loop");
    expect(settingsOpen()).toBe(false);
    expect(m.start).toHaveBeenCalledTimes(1);
    expect(store.get("utopia:lock")).not.toContain("2468");
  });

  it("a wrong code keeps Settings shut; the right one opens it until you're back in the app", async () => {
    lockTo("audio-loop", "2468");
    expect(await pass("1111")).toBe(false);
    expect(settingsOpen()).toBe(false);
    expect(await pass("2468")).toBe(true);
    expect(settingsOpen()).toBe(true);
    expect(lockedApp()).toBe("audio-loop"); // still the one app: only Settings opened
    expect(m.stop).not.toHaveBeenCalled();
    relock();
    expect(settingsOpen()).toBe(false);
  });

  it("switching the app keeps the exit code; showing all apps drops it and unpins", async () => {
    lockTo("audio-loop", "2468");
    lockTo("notes");
    expect(lockedApp()).toBe("notes");
    expect(await pass("2468")).toBe(true);
    showAll();
    expect(lockedApp()).toBeNull();
    expect(settingsOpen()).toBe(true);
    expect(m.stop).toHaveBeenCalledTimes(1);
    lockTo("notes");
    expect(hasCode()).toBe(false);
  });

  it("Face ID / passcode passes; a failed or missing one doesn't", async () => {
    lockTo("notes", "2468");
    m.pass = false;
    expect(await pass()).toBe(false);
    m.face = false;
    m.pass = true;
    expect(await canUseFace()).toBe(false);
    expect(await pass()).toBe(false); // nothing set up: only the code works
    m.face = true;
    expect(await pass()).toBe(true);
    expect(settingsOpen()).toBe(true);
  });

  it("no Face ID on the web; re-pins on launch only with an exit code", async () => {
    m.os.OS = "web";
    expect(await canUseFace()).toBe(false);
    repin();
    expect(m.start).not.toHaveBeenCalled();
    lockTo("notes", "2468");
    repin();
    expect(m.start).toHaveBeenCalledTimes(2);
    expect(await pass()).toBe(false); // web: only the code
    expect(await pass("2468")).toBe(true);
  });

  it("new codes are salted PBKDF2: same code, different entry; wrong codes fail", async () => {
    lockTo("notes", "2468");
    const a = JSON.parse(store.get("utopia:lock")!).pin;
    expect(a).toMatchObject({ alg: "pbkdf2-sha256", i: expect.any(Number) });
    expect(a.s).toHaveLength(32); // 16 bytes
    lockTo("notes", "2468");
    const b = JSON.parse(store.get("utopia:lock")!).pin;
    expect(b.s).not.toBe(a.s);
    expect(b.h).not.toBe(a.h);
    expect(await pass("2468")).toBe(true);
    relock();
    expect(await pass("2469")).toBe(false);
    expect(await pass("")).toBe(false);
    expect(settingsOpen()).toBe(false);
  });

  it("an old unsalted code still unlocks, and is rewritten salted; a wrong one changes nothing", async () => {
    const old = bytesToHex(sha256(utf8ToBytes("utopia-lock:2468")));
    store.set("utopia:lock", JSON.stringify({ app: "notes", pin: old }));
    expect(hasCode()).toBe(true);
    expect(await pass("1111")).toBe(false);
    expect(JSON.parse(store.get("utopia:lock")!).pin).toBe(old);
    expect(await pass("2468")).toBe(true);
    const l = JSON.parse(store.get("utopia:lock")!);
    expect(l.app).toBe("notes");
    expect(l.pin).toMatchObject({ alg: "pbkdf2-sha256" });
    expect(store.get("utopia:lock")).not.toContain(old);
    relock();
    expect(await pass("2468")).toBe(true); // the new form works
    expect(JSON.parse(store.get("utopia:lock")!).pin).toEqual(l.pin); // not rewritten again
  });

  it("an entry from a scheme this build doesn't know never unlocks", async () => {
    store.set("utopia:lock", JSON.stringify({ app: "notes", pin: { alg: "future", i: 1, s: "00", h: "00" } }));
    expect(await pass("2468")).toBe(false);
  });
});
