// Sync durability: go back to a time. The preview shows what would change, restoring is an undoable save that syncs, a snapshot is kept before it and before a data migration, and conflicts stay.
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";
import { fresh } from "./env";
import { parsePackage } from "../../packages/runtime/package";

const { library } = await import("../../packages/device/device");
const crdt = await import("../../packages/sync/crdt");
const { changesTo, moments, pointAt, restoreAll } = await import("../../packages/device/restore");
const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
beforeEach(() => { fresh(); library.install(app("habits")); });

const item = fc.record({ id: fc.string({ minLength: 1, maxLength: 4 }), name: fc.string({ maxLength: 8 }) });
const state = fc.record({ habits: fc.uniqueArray(item, { selector: (x) => x.id, maxLength: 5 }), note: fc.string({ maxLength: 8 }) });

describe("restore to a time", () => {
  it("restore then undo returns the exact state, and the preview matches what changed", () => {
    fc.assert(fc.property(state, state, (a, b) => {
      fresh(); library.install(app("habits"));
      library.save("habits", a);
      const t = Date.now();
      library.keep("habits", "test"); // (History holds the version before each change)
      library.save("habits", b);
      const before = library.data("habits");
      const point = { ...pointAt(t), at: t };
      const preview = changesTo(point);
      expect(preview.length > 0).toBe(JSON.stringify(a) !== JSON.stringify(b));
      restoreAll(point);
      expect(library.data("habits")).toEqual(a);
      if (JSON.stringify(a) === JSON.stringify(b)) return; // nothing changed: nothing to put back
      const kept = library.history("habits").find((k) => k.why === "Before a restore")!;
      library.restore("habits", kept.at);
      expect(library.data("habits")).toEqual(before);
    }), { numRuns: 40 });
  });
  it("restore keeps every open conflict", () => {
    library.save("habits", { note: "one" });
    library.keepBoth(crdt.differ({ data: { habits: { note: "one" } } }, { data: { habits: { note: "other" } } }));
    const held = library.conflicts().map((c) => c.id).sort();
    expect(held.length).toBeGreaterThan(0);
    const t = Date.now();
    library.keep("habits", "x");
    library.save("habits", { note: "two" });
    restoreAll(pointAt(t));
    expect(library.data("habits")).toEqual({ note: "one" });
    expect(library.conflicts().map((c) => c.id).sort()).toEqual(held);
  });
  it("a snapshot is kept before a data migration and before a restore", () => {
    library.save("habits", { habits: [], $version: 0 });
    library.save("habits", { habits: [], $version: 1 }); // a migration moved the version
    expect(library.history("habits").some((k) => k.why === "Before a data update")).toBe(true);
    library.save("habits", { habits: [{ id: "z", name: "Z" }], $version: 1 });
    const t = moments()[0];
    restoreAll(pointAt(t));
    expect(library.history("habits").some((k) => k.why === "Before a restore")).toBe(true);
  });
});
