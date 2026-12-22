// The local slot (BACKUP1/OBS1): backups default to weekly, and with no folder or account an automatic run keeps one verified copy on this device.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import type { Store } from "@utopia/sync/folder";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
const secrets = new Map<string, string>();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void secrets.set(n, v) }));
let folder: Store | null = null;
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folder }));

const ls = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k), clear: () => ls.clear() } });
const { library } = await import("@utopia/device/device");
const { backupText, parseBackup } = await import("@utopia/device/backup");
const { autoBackup, due, dueSlot, plan, readSlot, setPlan, SLOT_MAX, writeSlot } = await import("@utopia/device/backups");
const HOUR = 3_600_000;

beforeEach(() => {
  ls.clear();
  secrets.clear();
  library.ids().forEach(library.remove);
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", { habits: [{ id: "a", name: "Secret plan" }] });
});

describe("default-on backup to this device", () => {
  it("a fresh profile plans a weekly backup to this device", () => {
    expect(plan()).toMatchObject({ to: "file", every: "week" });
  });
  it("dueSlot follows the schedule for this device only; due stays false for a file", () => {
    const now = Date.now(), p = plan();
    expect(due(p, now)).toBe(false);
    expect(dueSlot(p, now)).toBe(true);
    expect(dueSlot({ ...p, every: "off" }, now)).toBe(false);
    expect(dueSlot({ ...p, to: "folder" }, now)).toBe(false);
    expect(dueSlot({ ...p, last: { at: now - 3 * 24 * HOUR, to: "x" } }, now)).toBe(false);
    expect(dueSlot({ ...p, last: { at: now - 7 * 24 * HOUR, to: "x" } }, now)).toBe(true);
  });
  it("an automatic run keeps one verified copy that opens, records when, and waits for the next period", async () => {
    const now = Date.now();
    expect(await autoBackup(now)).toBe(true);
    expect(parseBackup(readSlot()!).apps.habits).toBeTruthy();
    expect(plan().last).toMatchObject({ to: "this device", verified: true });
    expect(await autoBackup(now + HOUR)).toBe(false);
  });
  it("turned off, or an empty library, writes nothing", async () => {
    setPlan({ every: "off" });
    expect(await autoBackup()).toBe(false);
    setPlan({ every: "week" });
    library.ids().forEach(library.remove);
    expect(await autoBackup()).toBe(false);
    expect(readSlot()).toBeNull();
  });
  it("a copy over the cap is refused with a pointer to a folder or account, and the old copy stays", () => {
    writeSlot(backupText(false));
    const old = readSlot();
    expect(() => writeSlot("x".repeat(SLOT_MAX + 1))).toThrow(/folder or account/);
    expect(readSlot()).toBe(old);
  });
});
