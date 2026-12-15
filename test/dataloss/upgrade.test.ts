// Scenario 5 (docs/maintainer/data-loss-tests.md): data written by earlier builds opens in this one with nothing lost, and a migration that fails or is cut off leaves the data as it was.
// Fixtures here are written the way each earlier build wrote them (sync tags ut2/ut3/ut4; content with no conflict table). N2's golden corpus, once it lands, belongs beside these.
import { describe, expect, it } from "vitest";
import { disk, fresh, restart, torn } from "./env";
import * as crdt from "../../packages/sync/crdt";
import { open, openFor, seal, space, space2 } from "../../packages/sync/sync";
import { CATALOG_ID, type Op } from "../../packages/runtime/package";
import { parseV1 as parsePackage } from "../support/v1";

const { library } = await import("../../packages/device/device");
const SNAP = { order: ["n"], apps: { n: { name: "Notes" } }, data: { n: { title: "T", items: [{ id: 1, t: "a" }] } } };

describe("older data opens in this build", () => {
  it("blobs sealed by each earlier build open: ut1 (no tag), ut2 (snapshot), ut3 (v1 key content), ut4 (v2 key content)", () => {
    const v1 = space("upgrade-code"), v2 = space2("upgrade-code");
    expect(open(v1.key, seal(v1.key, SNAP))).toEqual(SNAP);
    expect(open(v1.key, seal(v1.key, SNAP, v1.id, 5), v1.id, 5)).toEqual(SNAP);
    const c3 = { v: 2, crdt: crdt.seed(SNAP).getMergeableContent() };
    expect(openFor({ ...v2 }, seal(v1.key, c3, v1.id, 7, true), 7)).toEqual(c3);
    expect(openFor(v2, seal(v2.key, c3, v2.id, 9, "v2"), 9)).toEqual(c3);
  });
  it("an old snapshot (no crdt) fills in a store and never overwrites or deletes", () => {
    const s = crdt.seed(SNAP);
    crdt.edit(s, SNAP, { ...SNAP, data: { n: { title: "newer", items: [] } } }, () => Date.now());
    crdt.take(s, JSON.parse(JSON.stringify({ ...SNAP, data: { n: { title: "old build's", items: [{ id: 1, t: "a" }, { id: 2, t: "only there" }] } } })));
    expect(crdt.snapshot(s)).toMatchObject({ data: { n: { title: "newer", items: [{ id: 2, t: "only there" }] } } });
  });
  it("content of the format before conflict rows (v 2: no `k` or `d` table) merges, and an edit in it is kept as a conflict", () => {
    const A = crdt.seed(SNAP), B = crdt.seed(SNAP);
    crdt.edit(A, SNAP, { ...SNAP, data: { n: { ...SNAP.data.n, title: "A" } } }, () => 1_700_000_000_000);
    crdt.edit(B, SNAP, { ...SNAP, data: { n: { ...SNAP.data.n, title: "B" } } }, () => 1_700_000_001_000);
    const old = { v: 2, crdt: B.getMergeableContent() };
    expect(Object.keys((old.crdt as any)[0][0])).toEqual(["j"]);
    crdt.take(A, JSON.parse(JSON.stringify(old)));
    expect(crdt.open(A).map((c) => [c.other, c.keep])).toEqual([["A", "B"]]);
  });
  it("the list of overwritten edits an older build kept on one device moves into the store as open conflicts", () => {
    fresh();
    disk.store.set("utopia:conflicts", JSON.stringify([{ app: "n", path: "n/title", other: "old text", at: 5 }]));
    library.nearTake({ crdt: crdt.load().getMergeableContent() });
    expect(library.conflicts().map((c) => c.other)).toEqual(["old text"]);
    expect(disk.store.has("utopia:conflicts")).toBe(false);
  });
  it("content from a newer build is refused, not merged wrong", () => {
    expect(() => crdt.take(crdt.load(), { v: 99, crdt: {} })).toThrow(crdt.Newer);
  });
});

describe("a migration that fails, or is cut off, leaves the data as it was", () => {
  const pkg = (dv: number, migrations: Record<string, Op[]>) => parsePackage({
    name: "Groceries", description: "x", utopia: { v: 1, id: "groceries", dataVersion: dv, migrations },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "G" }] } }],
  });
  const old = { items: [{ id: "a", title: "Milk" }] }, renamed = { items: [{ id: "a", name: "Milk" }], $version: 1 };
  const rename: Op[] = [{ each: { "@path": "/items" }, do: [{ set: "/items/${/$event/index}/name", to: { "@path": "/$event/item/title" } }, { remove: "/items/${/$event/index}/title" }] }];
  const setup = () => { fresh(); library.install({ ...pkg(0, {}), utopia: { ...pkg(0, {}).utopia, dataVersion: undefined } } as never); library.save("groceries", old); library.install(pkg(1, { 1: rename })); };
  it("power cut at every write of the migrated save: old or new data, History holds the old", async () => {
    const { AppRuntime } = await import("../../packages/runtime/runtime");
    const run = () => new AppRuntime(library.get("groceries")!, library.data("groceries"), { save: (d) => library.save("groceries", d) });
    setup(); disk.writes = 0; run();
    const n = disk.writes;
    expect(n).toBeGreaterThan(0);
    for (let k = 1; k <= n; k++) {
      setup();
      Object.assign(disk, { writes: 0, failAt: k, mode: "dead" });
      try { run(); } catch { /* cut */ }
      restart();
      expect(torn()).toEqual([]);
      const d = library.data("groceries"), h = library.history("groceries");
      expect([JSON.stringify(old), JSON.stringify(renamed)]).toContain(JSON.stringify(d));
      if (JSON.stringify(d) === JSON.stringify(renamed)) expect(h.some((x) => JSON.stringify(x.data) === JSON.stringify(old))).toBe(true);
    }
  });
});
