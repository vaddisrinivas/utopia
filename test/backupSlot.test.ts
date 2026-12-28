// The local slot (BACKUP1/OBS1): backups default to weekly, and with no folder or account an automatic run keeps one verified copy on this device.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { ls, secrets } from "./backupWorld";

const { Platform } = await import("react-native"); // the stand-in of backupWorld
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
  it("a run that finds one going waits for it: a background run that ended before it would cut it off", async () => {
    void autoBackup();
    expect(await autoBackup()).toBe(false);
    expect(parseBackup(readSlot()!).apps.habits).toBeTruthy();
  });
  it("turned off, or an empty library, writes nothing", async () => {
    setPlan({ every: "off" });
    expect(await autoBackup()).toBe(false);
    setPlan({ every: "week" });
    library.ids().forEach(library.remove);
    expect(await autoBackup()).toBe(false);
    expect(readSlot()).toBeNull();
  });
  it("a copy over the cap is refused with a pointer to a folder or account, and the old copy stays", async () => {
    await writeSlot(backupText(false));
    const old = readSlot();
    await expect(writeSlot("x".repeat(SLOT_MAX + 1))).rejects.toThrow(/folder or account/);
    expect(readSlot()).toBe(old);
  });
});

it("a phone has room for the copy a browser refuses: the packages of a dozen apps alone pass that", async () => {
  const web = Platform.OS;
  Platform.OS = "android";
  try {
    library.save("habits", { habits: [{ id: "a", name: "x".repeat(SLOT_MAX) }] });
    await writeSlot(backupText(false));
    expect(parseBackup(readSlot()!).data.habits).toBeTruthy();
    await expect(writeSlot("x".repeat(20_000_001))).rejects.toThrow(/folder or account/);
  } finally { Platform.OS = web; }
});

describe("the slot copy is compact (B2)", () => {
  const big = () => ({ habits: Array.from({ length: 16_000 }, (_, i) => ({ id: `h${i}`, name: `n${i}`, done: false, streak: 1 })) });
  const notes = () => library.inbox().filter((n) => n.app === "utopia");
  it("a set that was too big when indented fits and restores to identical data", async () => {
    library.save("habits", big());
    expect(JSON.stringify(JSON.parse(backupText()), null, 1).length).toBeGreaterThan(SLOT_MAX);
    expect(await autoBackup()).toBe(true);
    expect(parseBackup(readSlot()!).data.habits).toEqual(big());
  });
  it("an exported file stays indented, and an indented old slot still restores", () => {
    expect(backupText()).toContain('\n "apps"');
    ls.set("utopia:backupSlot", backupText());
    expect(parseBackup(readSlot()!).apps.habits).toBeTruthy();
  });
  it("a sealed slot is compact and still opens", async () => {
    setPlan({ seal: true });
    expect(await autoBackup()).toBe(true);
    expect(readSlot()).not.toContain("\n");
    expect(parseBackup(readSlot()!).data.habits).toBeTruthy();
  });
  it("a refused copy keeps the old one and says so in the inbox once, not on every run", async () => {
    const now = Date.now();
    expect(await autoBackup(now)).toBe(true);
    const old = readSlot();
    library.save("habits", { habits: [{ id: "a", name: "x".repeat(SLOT_MAX) }] });
    const later = now + 8 * 24 * HOUR;
    expect(await autoBackup(later)).toBe(false);
    expect(await autoBackup(later + 2 * HOUR)).toBe(false);
    expect(readSlot()).toBe(old);
    expect(notes().filter((n) => n.title === "Backup")).toHaveLength(1);
  });
});
