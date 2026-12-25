// @no-shell
// CONTRACT1 (+ OFFLINE1, VER1): one data-driven pass over every app in apps/. Adding an app adds no test code.
// "First open non-empty" needs NOEMPTY1 (lane/NOEMPTY1) merged: before it a fresh start has empty seed lists.
import { catalogV2 } from "../scripts/lib/catalog";
import { validatorV2 } from "@utopia/spec/src/validate";
import { describe, expect, it } from "vitest";
import { check, initialData } from "@utopia/runtime/package";
import { hasSeed, isEmpty, prepare, seedLists, TAGGED } from "@utopia/runtime/demoData";
import { AppRuntime } from "@utopia/runtime/runtime";

const validV2 = validatorV2();
const apps = catalogV2();

describe("contract kit over every app", () => {
  it("covers the whole catalogue", () => expect(apps.length).toBeGreaterThan(900));

  it("check: every app passes the v2 schema and check()", () => {
    const bad = apps.flatMap((p) => [...validV2(p), ...check(p)].map((e) => `${p.utopia.id}: ${e}`));
    expect(bad).toEqual([]);
  });

  it("install keeps rows: saved rows of every seeded app survive prepare() untouched", () => {
    const changed = apps.filter((p) => hasSeed(p)).filter((p) => {
      const k = Object.keys(seedLists(p))[0]!;
      const mine = [{ id: "mine-row", name: "Mine" }];
      const saved = { [k]: mine, [TAGGED]: true } as never;
      return JSON.stringify((prepare(p, saved) as Record<string, unknown>)[k]) !== JSON.stringify(mine);
    }).map((p) => p.utopia.id);
    expect(changed).toEqual([]);
  });

  it("first open is non-empty: every seeded app starts with rows", () => {
    const empty = apps.filter((p) => hasSeed(p) && isEmpty(p, prepare(p, undefined) ?? initialData(p))).map((p) => p.utopia.id);
    expect(empty).toEqual([]);
  });

  it("OFFLINE1: every app builds its runtime from its own data, with no network", () => {
    const g = globalThis as { fetch?: unknown };
    const real = g.fetch;
    g.fetch = () => { throw new TypeError("offline"); };
    try {
      const bad = apps.filter((p) => { try { new AppRuntime(p, prepare(p, undefined) ?? initialData(p)); return false; } catch { return true; } }).map((p) => p.utopia.id);
      expect(bad).toEqual([]);
    } finally { g.fetch = real; }
  });

  it("VER1: every app declares its spec version and ids are unique", () => {
    const ids = apps.map((p) => p.utopia.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(apps.filter((p) => (p as { spec?: string }).spec !== "2").map((p) => p.utopia.id)).toEqual([]);
  });
});
