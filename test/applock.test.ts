// Per-app lock (T6): a locked app's data is sealed wherever it goes, opens only after the device's own check, travels to your other
// devices with its key wrapped by the sync key, merges field by field there, and other apps, flows and search read nothing from it.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Store } from "../src/utopia/folder";
import { parsePackage, type UtopiaPackage } from "../src/utopia/package";

const m = vi.hoisted(() => ({ os: { OS: "web" }, pass: true, level: 2, app: [] as ((s: string) => void)[] }));
vi.mock("react-native", () => ({ Platform: m.os, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: (_: string, f: (s: string) => void) => (m.app.push(f), { remove() {} }) } }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => m.level, authenticateAsync: async () => ({ success: m.pass }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));

/** One device: its storage and its Keychain. Tests switch between two or three. */
type Dev = { store: Map<string, string>; keys: Map<string, string> };
const dev = (): Dev => ({ store: new Map(), keys: new Map() });
let A = dev(), B = dev(), C = dev(), cur = A;
vi.doMock("../packages/native/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur.keys.set(n, v) : cur.keys.delete(n)) }));
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async (n) => n };
vi.doMock("../packages/native/store", () => ({ openFolder: async () => folder }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.store.get(k) ?? null, setItem: (k: string, v: string) => void cur.store.set(k, String(v)), removeItem: (k: string) => void cur.store.delete(k), clear: () => cur.store.clear() } });
globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;

const { library, native } = await import("../src/utopia/device");
const { isLocked, isSealed, isShut, relock, setRelockMin, unlock, unseal } = await import("../src/utopia/applock");
const { makeBackup, parseBackup, restoreBackup } = await import("../src/utopia/backup");
const { find, linkProblems, linked } = await import("../src/utopia/home");
const { startFlows } = await import("../packages/runner/flows");
const { reminders } = await import("../packages/native/reminders");
library.syncSoon = (() => undefined) as never; // rounds run by hand here

const app = (f: string): UtopiaPackage => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const SYNC = JSON.stringify({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" });
const mine = { habits: [{ id: "a", name: "Morning run" }, { id: "b", name: "Read" }] };
const LOCKED = { $locked: true };
/** Another device: what's open here locks first, as it would on that phone. */
const on = (d: Dev) => (relock(), (cur = d));
const stored = () => cur.store.get("utopia:data:habits") ?? "";

beforeEach(() => {
  [A, B, C] = [dev(), dev(), dev()];
  on(A);
  files.clear();
  Object.assign(m, { pass: true, level: 2 });
  m.os.OS = "ios";
  for (const d of [A, B]) d.keys.set("sync", SYNC);
  library.install(app("habits"));
  library.grant("habits");
  library.save("habits", mine);
});
afterEach(() => vi.useRealTimers());

describe("a locked app's data", () => {
  it("is sealed where it's stored, open after locking, shut after relock, open again after the check", async () => {
    await library.setLock("habits", true);
    expect(stored()).not.toContain("Morning run");
    expect(isSealed(JSON.parse(stored()))).toBe(true);
    expect(A.keys.get("lock.habits")).toMatch(/^[0-9a-f]{64}$/); // the Keychain, this device only
    expect(library.data("habits")).toEqual(mine);
    library.save("habits", { habits: [...mine.habits, { id: "c", name: "Stretch" }] });
    expect(stored()).not.toContain("Stretch");
    relock();
    expect(isShut("habits")).toBe(true);
    expect(library.data("habits")).toEqual(LOCKED);
    expect(JSON.stringify(library.snapshot())).not.toMatch(/Morning run|Stretch/);
    expect(await unlock("habits", "Habits")).toBe(true);
    expect((library.data("habits")!.habits as { name: string }[]).map((h) => h.name)).toEqual(["Morning run", "Read", "Stretch"]);
  });

  it("stays sealed when the check fails, and can't be saved over or turned off", async () => {
    await library.setLock("habits", true);
    relock();
    m.pass = false;
    expect(await unlock("habits", "Habits")).toBe(false);
    expect(isShut("habits")).toBe(true);
    expect(library.data("habits")).toEqual(LOCKED);
    expect(() => library.save("habits", { habits: [] })).toThrow("Habits is locked");
    expect(await library.setLock("habits", false)).toBe(false);
    expect(stored()).not.toContain("Morning run");
    expect(isLocked("habits")).toBe(true);
    library.install(app("bird-sightings"));
    m.level = 0; // no passcode on this phone: nothing could open it again
    await expect(library.setLock("bird-sightings", true)).rejects.toThrow(/passcode/);
    expect(isLocked("bird-sightings")).toBe(false);
  });

  it("reaches a second device through a snapshot: the key wrapped by the sync key, kept in that phone's Keychain", async () => {
    await library.setLock("habits", true);
    const snap = library.snapshot();
    expect(snap.locks?.habits.w).toMatch(/^[0-9a-f]+$/);
    expect(JSON.stringify(snap)).not.toContain("Morning run");
    on(B);
    library.apply(snap);
    expect(B.keys.get("lock.habits")).toBe(A.keys.get("lock.habits"));
    expect(library.data("habits")).toEqual(LOCKED);
    expect(await unlock("habits", "Habits")).toBe(true);
    expect(library.data("habits")).toEqual(mine);
    on(C); // another sync code: the wrap doesn't open, the data stays sealed
    C.keys.set("sync", JSON.stringify({ relay: "https://relay.example.test", code: "zzzz-yyyy-xxxx" }));
    library.apply(snap);
    expect(C.keys.has("lock.habits")).toBe(false);
    await expect(unlock("habits", "Habits")).rejects.toThrow("Habits's key isn't on this device");
    expect(library.data("habits")).toEqual(LOCKED);
  });

  it("merges both devices' edits field by field through the folder, lists the clash, and the folder holds only ciphertext", async () => {
    await library.setLock("habits", true);
    await library.syncFolder();
    on(B);
    await library.syncFolder();
    await unlock("habits", "Habits");
    library.save("habits", { habits: [{ id: "c", name: "Stretch" }, { id: "a", name: "Run at dawn" }, mine.habits[1]] });
    await library.syncFolder();
    on(A);
    await unlock("habits", "Habits");
    library.save("habits", { habits: [{ id: "d", name: "Swim" }, { id: "a", name: "Run at six" }, mine.habits[1]] });
    await library.syncFolder();
    const got = library.data("habits")!.habits as { id: string; name: string }[];
    expect(got.map((h) => h.id).sort()).toEqual(["a", "b", "c", "d"]); // both adds
    const clash = library.conflicts().find((c) => c.app === "habits")!;
    expect(clash.path).toBe("habits/habits/a/name");
    expect(isSealed(clash.other)).toBe(true);
    expect([got.find((h) => h.id === "a")!.name, unseal("habits", clash.other)].sort()).toEqual(["Run at dawn", "Run at six"]); // one kept, the other listed
    expect(library.inbox()[0].body).toMatch(/locked, so the other version stays sealed\. Both changed: habits\/habits\/a\/name/);
    expect([...files.values()].join("\n")).not.toMatch(/Morning run|Stretch|Swim|Run at/);
    expect(JSON.parse(files.get("utopia.json")!).locks.habits.w).toBeTruthy();
    on(B);
    await library.syncFolder();
    await unlock("habits", "Habits");
    expect((library.data("habits")!.habits as unknown[]).length).toBe(4);
  });

  it("comes back from a backup: sealed in the file, its key from the wrap and the sync code", async () => {
    await library.setLock("habits", true);
    const text = JSON.stringify(makeBackup());
    expect(text).not.toContain("Morning run");
    library.remove("habits");
    expect(A.keys.has("lock.habits")).toBe(false); // the key goes with the app
    restoreBackup(parseBackup(text), "replace");
    expect(A.keys.get("lock.habits")).toMatch(/^[0-9a-f]{64}$/);
    expect(library.data("habits")).toEqual(LOCKED);
    await unlock("habits", "Habits");
    expect(library.data("habits")).toEqual(mine);
    restoreBackup(parseBackup(text), "merge"); // sealed data merges whole, never mixed with the clear
    expect(isSealed(JSON.parse(stored()))).toBe(true);
    expect(library.data("habits")).toEqual(mine);
  });

  it("turning it off takes the check, decrypts data and History, drops the key and the wrap, everywhere", async () => {
    await library.setLock("habits", true);
    library.keep("habits", "Before a test");
    expect(cur.store.get("utopia:history:habits")).not.toContain("Morning run");
    await library.syncFolder();
    on(B);
    await library.syncFolder();
    expect(isLocked("habits")).toBe(true);
    on(A);
    expect(await library.setLock("habits", false)).toBe(true);
    expect(JSON.parse(stored())).toEqual(mine);
    expect(library.history("habits")[0].data).toEqual(mine);
    expect(A.keys.has("lock.habits")).toBe(false);
    expect(library.snapshot().locks).toBeUndefined();
    await library.syncFolder();
    expect(files.get("habits.data.json")).toContain("Morning run");
    on(B);
    await library.syncFolder();
    expect(isLocked("habits")).toBe(false);
    expect(B.keys.has("lock.habits")).toBe(false);
    expect(library.data("habits")).toEqual(mine);
  });
});

describe("while locked, nothing else reads it", () => {
  it("search, other apps' uses, widgets, flows, the AI context and reminders say locked", async () => {
    const habits = library.get("habits")!, myDay = app("my-day");
    library.install(myDay);
    library.grant("my-day");
    await library.setLock("habits", true);
    expect(find("run", [habits]).hits).toHaveLength(1); // open: as any app
    relock();
    expect(find("run", [habits]).hits).toEqual([]);
    expect(linked(myDay)).toEqual({ habits: { habits: null } });
    expect(linkProblems(myDay)["habits/habits"]).toBe("Habits is locked");
    expect(JSON.stringify(library.data("habits"))).toBe('{"$locked":true}'); // what the AI chat's context gets
    library.install(app("bird-sightings"));
    library.save("workflows", { flows: [{ id: "f1", name: "Bird → habit", on: "bird-sightings/sightings", then: "habits/habits", item: { name: "{species}" } }] } as never);
    library.setFlows("bird-sightings", true);
    library.setFlows("habits", true);
    const stop = startFlows(), before = stored();
    library.save("bird-sightings", { sightings: [{ id: "new-wren", species: "Wren" }] });
    stop();
    expect(stored()).toBe(before);
    expect(library.inbox()[0]).toMatchObject({ title: "Bird → habit failed", body: "Habits is locked" });
    await unlock("habits", "Habits");
    m.os.OS = "web";
    await native("notify", { id: "r1", title: "Morning run", body: "6 am, park", inSeconds: 600 }, "habits");
    expect(reminders().find((r) => r.app === "habits")).toMatchObject({ title: "Habits", body: "Locked: open the app to see it" });
  });
});

describe("relock", () => {
  it("locks again after 5 minutes in the background (a setting), and on coming back after that", async () => {
    vi.useFakeTimers();
    await library.setLock("habits", true);
    const go = (s: string) => m.app.forEach((f) => f(s));
    go("background");
    vi.advanceTimersByTime(4 * 6e4);
    expect(isShut("habits")).toBe(false);
    go("active"); // back within the time: still open, the clock stops
    vi.advanceTimersByTime(10 * 6e4);
    expect(isShut("habits")).toBe(false);
    go("background");
    vi.advanceTimersByTime(5 * 6e4);
    expect(isShut("habits")).toBe(true);
    expect(library.data("habits")).toEqual(LOCKED);
    await unlock("habits", "Habits");
    go("background");
    vi.setSystemTime(Date.now() + 6 * 6e4); // the phone slept: no timer ran
    go("active");
    expect(isShut("habits")).toBe(true);
    setRelockMin(1);
    await unlock("habits", "Habits");
    go("background");
    vi.advanceTimersByTime(61e3);
    expect(isShut("habits")).toBe(true);
    setRelockMin(5);
  });
});
