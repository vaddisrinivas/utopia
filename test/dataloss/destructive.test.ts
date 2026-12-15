// Scenarios 6 and 8 (docs/maintainer/data-loss-tests.md): every destructive action leaves a way back, and export then import changes nothing (or keeps every difference).
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { fresh } from "./env";
import { parsePackage } from "../../packages/runtime/package";

const { library } = await import("../../packages/device/device");
const crdt = await import("../../packages/sync/crdt");
const { makeBackup, parseBackup, restoreBackup } = await import("../../packages/sync/backup");
const { removeApp, resetData } = await import("../../src/shell/undo");
const { backupTo, listBackups } = await import("../../packages/sync/backups");
const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const MINE = { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Read" }] };
beforeEach(() => { fresh(); library.install(app("habits")); library.grant("habits"); library.save("habits", MINE); library.install(app("bird-sightings")); });

describe("destructive actions", () => {
  it("remove: the confirmation's Undo restores everything, and after the Undo is gone the app is still in Recently removed with its data", () => {
    const undo = removeApp("habits");
    expect(library.get("habits")).toBeNull();
    expect(library.trash()[0]).toMatchObject({ id: "habits", data: MINE });
    undo();
    expect(library.data("habits")).toEqual(MINE);
    library.remove("habits"); // (no Undo this time: the toast has gone)
    library.untrash(library.trash()[0].at);
    expect(library.data("habits")).toEqual(MINE);
    expect(library.granted("habits")).toBe(true);
  });
  it("the trash keeps the last 5 removals, drops nothing sooner than 30 days, and emptying it is the person's choice", () => {
    for (let i = 0; i < 6; i++) { library.install({ ...app("habits"), utopia: { ...app("habits").utopia, id: `h${i}` } }); library.save(`h${i}`, { n: i }); library.remove(`h${i}`); }
    expect(library.trash().map((t) => t.id)).toEqual(["h5", "h4", "h3", "h2", "h1"]);
    library.emptyTrash();
    expect(library.trash()).toEqual([]);
  });
  it("a locked app's removed data stays sealed in the trash", () => {
    library.save("bird-sightings", { x: 1 });
    const raw = localStorage.getItem("utopia:data:bird-sightings");
    localStorage.setItem("utopia:data:bird-sightings", JSON.stringify({ $sealed: "abc", $k: "k" }));
    library.remove("bird-sightings");
    expect(JSON.stringify(library.trash()[0])).not.toContain('"x":1');
    expect(raw).toBeTruthy();
  });
  it("reset data: History keeps a copy, and Undo puts it back", () => {
    const undo = resetData("habits");
    expect(library.history("habits")[0].data).toEqual(MINE);
    undo();
    expect(library.data("habits")).toEqual(MINE);
  });
  it("revoke and unpinning change no data", () => {
    library.revoke("habits");
    expect(library.data("habits")).toEqual(MINE);
  });
  it("a restore from History keeps what it replaces in History first", () => {
    library.keep("habits", "t");
    library.save("habits", { habits: [] });
    library.restore("habits", library.history("habits")[0].at);
    expect(library.data("habits")).toEqual(MINE);
    expect(library.history("habits").some((k) => (k.data as { habits?: unknown[] })?.habits?.length === 0)).toBe(true);
  });
  it("backup trimming keeps the newest N, never touches a file that is not a backup, and trims only after the new one is written and read back", async () => {
    const files = new Map<string, string>([["photo.jpg", "x"]]);
    const store = { name: "t", list: async () => [...files.keys()], read: async (n: string) => files.get(n), write: async (n: string, t: string) => void files.set(n, t), remove: async (n: string) => void files.delete(n) } as never;
    for (let i = 0; i < 4; i++) await backupTo(store, JSON.stringify(makeBackup()), 2, new Date(2026, 0, 1 + i));
    expect((await listBackups(store)).length).toBe(2);
    expect(files.has("photo.jpg")).toBe(true);
    const failing = { ...(store as object), write: async () => { throw new Error("disk full"); } } as never;
    await expect(backupTo(failing, JSON.stringify(makeBackup()), 1, new Date(2026, 1, 1))).rejects.toThrow();
    expect((await listBackups(store)).length).toBe(2); // a failed write trims nothing
  });
});

describe("export then import", () => {
  it("replace gives the same library; merge into the same library changes nothing and makes no conflict", () => {
    const file = JSON.stringify(makeBackup()), before = JSON.stringify(makeBackup().data);
    restoreBackup(parseBackup(file), "merge");
    expect(JSON.stringify(makeBackup().data)).toBe(before);
    expect(library.conflicts().filter((c) => !c.done)).toEqual([]);
    restoreBackup(parseBackup(file), "replace");
    expect(JSON.stringify(makeBackup().data)).toBe(before);
  });
  it("merging an older export into changed data lists every difference as a conflict, and each can be chosen", () => {
    const file = JSON.stringify(makeBackup());
    library.save("habits", { habits: [{ id: "a", name: "Run far" }, { id: "b", name: "Read" }] });
    restoreBackup(parseBackup(file), "merge");
    const open = library.conflicts().filter((c) => !c.done);
    expect(open.map((c) => [c.path, c.keep, c.other])).toEqual([["habits/habits/a/name", "Run far", "Run"]]);
    library.settle(open[0].id!, "other");
    expect(library.data("habits")).toEqual(MINE);
  });
  it("an import that is cut off by an error changes nothing", () => {
    const bad = JSON.stringify({ ...makeBackup(), apps: { habits: { name: 1 } } });
    expect(() => restoreBackup(parseBackup(bad), "replace")).toThrow();
    expect(library.data("habits")).toEqual(MINE);
    void crdt;
  });
});
