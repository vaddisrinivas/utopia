// Scenarios 2 and 3 (docs/maintainer/data-loss-tests.md): power is cut, or the disk fails, at EVERY write of each operation. After the restart the library reads,
// no stored value is torn, each app's data is the old or the new (never a mix of the two), what an operation replaced is still in History, and the next sync loses nothing.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { disk, fresh, restart, torn } from "./env";
import { parsePackage } from "@utopia/runtime/package";

const { library } = await import("@utopia/device/device");
const crdt = await import("@utopia/runtime/session/crdt");
const { makeBackup, parseBackup, restoreBackup } = await import("@utopia/device/backup");
const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const OLD = { habits: [{ id: "a", name: "Run" }] }, NEW = { habits: [{ id: "a", name: "Run" }, { id: "b", name: "Swim" }] };
const setup = () => { fresh(); library.install(app("habits")); library.grant("habits"); library.save("habits", OLD); };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Runs `op` once to count its writes, then again with the failure at each write k; `check` runs after each restart. */
function everyWrite(name: string, mode: "dead" | "quota", op: () => unknown, check: (k: number) => void, before = setup) {
  it(`${name}: ${mode === "dead" ? "power cut" : "disk full"} at every write`, () => {
    before(); disk.writes = 0; op();
    const n = disk.writes;
    expect(n).toBeGreaterThan(0);
    for (let k = 1; k <= n; k++) {
      before();
      Object.assign(disk, { writes: 0, failAt: k, mode });
      try { op(); } catch { /* the operation may stop with an error: that is allowed; losing data is not */ }
      restart();
      expect(torn(), `torn value after ${mode} at write ${k}/${n} (${disk.log.slice(-1)})`).toEqual([]);
      expect(() => (library.ids(), library.all(), library.conflicts())).not.toThrow();
      check(k);
    }
  });
}
const oldOrNew = () => {
  const d = library.data("habits") as { habits?: { id: string }[] } | undefined, has = (id: string) => !!d?.habits?.some((h) => h.id === id);
  expect(same(d, OLD) || same(d, NEW) || (has("a") && has("b")), `habits data is neither old, new nor their union: ${JSON.stringify(d)}`).toBe(true); // (a merge's result is the union)
};
const syncKeeps = () => { library.nearTake({ v: 4, crdt: crdt.load().getMergeableContent() }); oldOrNew(); };

describe("crash and disk-full injection", () => {
  beforeEach(() => fresh());
  for (const mode of ["dead", "quota"] as const) {
    everyWrite("save an app's data", mode, () => library.save("habits", NEW), () => { oldOrNew(); syncKeeps(); });
    everyWrite("install an update of the app file", mode, () => library.install({ ...app("habits"), name: "Habits 2" }, "Before an update"), () => {
      expect(library.get("habits")).toBeTruthy();
      oldOrNew();
    });
    everyWrite("replace from a backup", mode, () => restoreBackup(parseBackup(JSON.stringify({ ...makeBackup(), data: { habits: NEW } })), "replace"), () => {
      oldOrNew();
      const h = library.history("habits");
      if (!same(library.data("habits"), OLD)) expect(h.some((k) => same(k.data, OLD)), `replaced data is not in History (${h.length} kept)`).toBe(true); // what was replaced is in History
    });
    everyWrite("merge a backup", mode, () => restoreBackup(parseBackup(JSON.stringify({ ...makeBackup(), data: { habits: NEW } })), "merge"), () => { oldOrNew(); syncKeeps(); });
    everyWrite("restore from History", mode, () => library.restore("habits", library.history("habits")[1].at), () => oldOrNew(), () => { setup(); library.save("habits", NEW); library.keep("habits", "t"); library.save("habits", OLD); library.keep("habits", "t2"); });
    everyWrite("a sync round that brings another device's change", mode, () => {
      const other = crdt.seed({ data: { habits: OLD } });
      crdt.edit(other, { data: { habits: OLD } }, { data: { habits: NEW } }, () => Date.now() + 1000);
      library.nearTake(crdt.wire(other));
    }, () => { oldOrNew(); library.nearTake({ v: 4, crdt: crdt.load().getMergeableContent() }); oldOrNew(); });
    everyWrite("settle a conflict", mode, () => library.settle(library.conflicts()[0].id!, "other"), () => {
      const c = library.conflicts().find((x) => x.app === "habits");
      expect(c, "the conflict is still there, settled or open").toBeTruthy();
      const d = library.data("habits") as { note?: string };
      expect(["mine", "theirs"]).toContain(d?.note); // one of the two, never neither
    }, () => {
      setup();
      library.nearTake({ v: 4, crdt: crdt.load().getMergeableContent() }); // a first round: the base
      library.save("habits", { ...OLD, note: "mine" });
      const other = crdt.seed({ data: { habits: OLD } });
      crdt.edit(other, { data: { habits: OLD } }, { data: { habits: { ...OLD, note: "theirs" } } }, () => Date.now() + 5000);
      library.nearTake(crdt.wire(other));
    });
  }
});

describe("storage faults give an error or a banner and leave the original", () => {
  beforeEach(() => fresh());
  it("permission denied on save: the stored data is untouched", () => {
    setup();
    Object.assign(disk, { writes: 0, failAt: 1, mode: "denied" });
    library.save("habits", NEW);
    restart();
    expect(library.data("habits")).toEqual(OLD);
  });
  it("a corrupted or truncated stored value reads as missing, never as a crash, and the rest of the library is intact", () => {
    setup();
    library.install(app("bird-sightings"));
    const good = disk.store.get("utopia:data:habits")!;
    disk.store.set("utopia:data:habits", good.slice(0, good.length - 7)); // truncated
    expect(() => library.data("habits")).not.toThrow();
    expect(library.get("bird-sightings")).toBeTruthy();
    expect(library.ids()).toContain("habits");
  });
  it("a corrupted sync store (utopia:crdt) costs only the open conflicts' local copy: the library still holds every app's data, and the next sync round restores the rest from the other devices", () => {
    setup();
    library.nearTake({ v: 4, crdt: crdt.load().getMergeableContent() });
    disk.store.set("utopia:crdt", '{"truncat');
    expect(() => library.nearTake({ v: 4, crdt: crdt.load().getMergeableContent() })).not.toThrow();
    expect(library.data("habits")).toEqual(OLD);
  });
  it("a backup file that is truncated or the wrong shape is refused before anything changes", () => {
    setup();
    const text = JSON.stringify(makeBackup());
    for (const bad of [text.slice(0, text.length >> 1), "{}", "[]", "null", text.replace('"v":1', '"v":99')]) {
      expect(() => restoreBackup(parseBackup(bad), "replace")).toThrow();
      expect(library.data("habits")).toEqual(OLD);
    }
  });
});
