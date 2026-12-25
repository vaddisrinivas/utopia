// One app that today's rules refuse must not take the others down with it: backups, restores, restore of items, sync.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { ls, mem } from "./backupWorld";

const { library } = await import("@utopia/device/device");
const { backupText, parseBackup } = await import("@utopia/device/backup");
const { autoBackup, backupTo, due, listBackups, plan, setPlan, timedName } = await import("@utopia/device/backups");
const { authed, dropboxStore, oneDriveStore } = await import("@utopia/sync/clouds");

const { restoreBackup, restoreApp } = await import("@utopia/device/backup");
const { restoreAll } = await import("@utopia/device/restore");
const { keygen, sign } = await import("@utopia/spec/sign");

const at = (d: number) => new Date(2026, 11, d, 9);
const habits = () => parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
/** An app an older Utopia let in: today's check refuses it (an unknown component). */
const old = () => { const p = JSON.parse(JSON.stringify(habits())); p.name = "Old Thing"; p.utopia.id = "old-thing"; p.messages[0].createSurface.components.push({ id: "zz", component: "NoSuchThing" }); return p; };
const rows = { habits: [{ id: "a", name: "Secret plan" }] }, mine = { habits: [{ id: "o", name: "Kept words" }] };
const aside = () => [...ls].filter(([k]) => k.startsWith("utopia:bad:backup:old-thing")).map(([, v]) => JSON.parse(v));
const wipe = () => { library.ids().forEach(library.remove); ls.clear(); };

beforeEach(() => {
  ls.clear();
  library.ids().forEach(library.remove);
  library.install(habits());
  library.save("habits", rows);
  library.install(old());
  library.grant("old-thing");
  library.save("old-thing", mine);
});

it("the fixture is one today's check refuses", () => expect(() => parsePackage(old())).toThrow());

it("a backup is still made with it inside, and old ones are trimmed", async () => {
  const s = mem();
  await backupTo(s, backupText(), 1, at(7));
  await backupTo(s, backupText(), 1, at(8));
  expect(s.trash).toHaveLength(1);
  expect([...s.f.values()][0]).toContain("Kept words");
});

it("restoring brings back everything else, sets that app aside unopened and says so", () => {
  const b = parseBackup(backupText());
  wipe();
  restoreBackup(b, "replace");
  expect(library.ids()).toEqual(["habits"]);
  expect(library.data("habits")).toEqual(rows);
  expect(library.granted("old-thing")).toBe(false);
  expect(aside()).toEqual([expect.objectContaining({ data: mine, pkg: expect.objectContaining({ name: "Old Thing" }) })]);
  expect(library.inbox().map((n) => n.title).join()).toMatch(/Old Thing/);
});

it("Replace leaves the copy of it that is already here alone", () => {
  const b = parseBackup(backupText());
  library.save("old-thing", { habits: [{ id: "n", name: "Newer" }] });
  restoreBackup(b, "replace");
  expect(library.ids()).toContain("old-thing");
  expect(library.data("old-thing")).toEqual({ habits: [{ id: "n", name: "Newer" }] });
});

it("putting items back (Time travel) works for the others and keeps it aside", () => {
  const b = parseBackup(backupText());
  wipe();
  expect(restoreAll(b)).toBe(1);
  expect(library.data("habits")).toEqual(rows);
  expect(aside()).toHaveLength(1);
  expect(() => restoreApp(b, "old-thing")).toThrow(/Old Thing/);
});

it("a changed signature or a wrong id still refuses the whole file", () => {
  const b = JSON.parse(backupText());
  const signed = sign(b.apps["old-thing"], keygen().secret);
  expect(() => parseBackup(JSON.stringify({ ...b, apps: { ...b.apps, "old-thing": { ...signed, name: "Changed" } } }))).toThrow(/changed after it was signed/);
  expect(() => parseBackup(JSON.stringify({ ...b, apps: { ...b.apps, other: b.apps["old-thing"] } }))).toThrow();
});

it("a sync with such an app takes in the others", () => {
  const snap = library.snapshot();
  wipe();
  library.apply(snap);
  expect(library.ids()).toEqual(["habits"]);
  expect(library.data("habits")).toEqual(rows);
});
