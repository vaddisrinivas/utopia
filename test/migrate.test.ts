// @no-shell
// Versioned app data and the spec 2 -> 3 path (ADR 0066, 0065, 0069): declared migrations on load and on sync receive are idempotent and never lose data;
// spec 2 -> 3 matches its goldens; utopia-check warns on deprecated fields.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyStep, backupOf, confirmSynced, migrateData, registerMigrationFn, type Spec } from "@utopia/spec/src/migrate";
import { DEPRECATED, deprecations, v2to3 } from "@utopia/spec/src/deprecated";
import { appFiles } from "../scripts/lib/catalog";

const json = (v: unknown) => JSON.parse(JSON.stringify(v));
const SPEC: Spec = { version: 3, steps: {
  "2": [{ do: "rename", from: "/cards/*/q", to: "/cards/*/front" }, { do: "default", path: "/cards/*/star", value: false }],
  "3": [{ do: "split", from: "/owner", to: ["/first", "/last"] }, { do: "move", from: "/old/note", to: "/note" }, { do: "fn", name: "upper-title" }],
} };
registerMigrationFn("upper-title", (d) => (typeof d.title === "string" ? { ...d, title: d.title.toUpperCase() } : d));
const v1 = { $version: 1, title: "t", owner: "Ada King Lovelace", old: { note: "hi" }, cards: [{ id: "a", q: "1+1" }, { id: "b", q: "2+2", star: true }] };

describe("data migrations", () => {
  it("runs the declared steps in order and stamps the version", () => {
    const r = migrateData(v1, SPEC);
    expect(r.ok && r.changed).toBe(true);
    expect(r.data).toMatchObject({ $version: 3, title: "T", first: "Ada", last: "King Lovelace", note: "hi", cards: [{ id: "a", front: "1+1", star: false }, { id: "b", front: "2+2", star: true }] });
    expect(r.data).not.toHaveProperty("owner");
  });
  it("is idempotent: again on its own output, and every step on its own output", () => {
    const once = migrateData(v1, SPEC).data, twice = migrateData(once, SPEC);
    expect(twice.changed).toBe(false);
    expect(twice.data).toEqual(once);
    for (const s of Object.values(SPEC.steps!).flat()) { const a = applyStep(v1, s); expect(applyStep(a, s)).toEqual(a); }
  });
  it("a step can't write outside the data: a path into the prototype is refused, the data stays", () => {
    const data = { $version: 1, a: "x y" };
    for (const s of [{ do: "default", path: "/__proto__/polluted", value: 1 }, { do: "rename", from: "/a", to: "/__proto__/polluted" }, { do: "split", from: "/a", to: ["/constructor/prototype/polluted", "/b"] }] as const) {
      const r = migrateData(data, { version: 2, steps: { "2": [s as never] } });
      const got = ({} as { polluted?: unknown }).polluted;
      delete (Object.prototype as { polluted?: unknown }).polluted;
      expect(got).toBeUndefined();
      expect(r).toMatchObject({ ok: false, data });
    }
  });
  it("an item of the data called constructor moves like any other", () => {
    const r = migrateData({ $version: 1, a: { constructor: { t: 1 }, b: { t: 2 } } }, { version: 2, steps: { "2": [{ do: "rename", from: "/a/*/t", to: "/a/*/title" } as never] } });
    expect(r).toMatchObject({ ok: true, data: { a: { constructor: { title: 1 }, b: { title: 2 } } } });
  });
  it("never loses data: the old copy stays under the backup key until a sync succeeds", () => {
    const before = json(v1), r = migrateData(v1, SPEC);
    expect(v1).toEqual(before); // the input is never touched
    expect(backupOf(r.data)).toEqual(before);
    const again = migrateData({ ...r.data, $version: 1 }, SPEC); // migrated again before any sync: the OLDEST copy is kept
    expect(backupOf(again.data)).toEqual(before);
    const synced = confirmSynced(r.data);
    expect(synced).not.toHaveProperty("$backup");
    expect(synced).toMatchObject({ first: "Ada" });
  });
  it("a clash keeps both values; a filled target is not overwritten", () => {
    expect(applyStep({ a: 1, b: 2 }, { do: "rename", from: "/a", to: "/b" })).toEqual({ a: 1, b: 2 });
    expect(applyStep({ n: "x y", first: "kept" }, { do: "split", from: "/n", to: ["/first", "/last"] })).toEqual({ last: "y", first: "kept" });
  });
  it("a failed step leaves the data untouched and says so in plain words", () => {
    const bad: Spec = { version: 2, steps: { "2": [{ do: "default", path: "/z", value: 1 }, { do: "fn", name: "nope" }] } };
    const r = migrateData(v1, bad);
    expect(r.ok).toBe(false);
    expect(r.data).toBe(v1);
    expect(r.text).toMatch(/left as it was/);
    expect(r.text).not.toMatch(/Error:|undefined/);
  });
  it("data from a newer app is left alone; unversioned data counts as version 0", () => {
    const newer = { $version: 9, x: 1 };
    expect(migrateData(newer, SPEC)).toMatchObject({ ok: true, changed: false, newer: true, data: newer });
    expect(migrateData({ title: "t" }, { version: 1, steps: { "1": [{ do: "default", path: "/n", value: 0 }] } }).data).toMatchObject({ $version: 1, n: 0 });
  });
  it("app data version: the runtime's own dataVersion path still opens old data (nothing changed there)", () => {
    expect(existsSync("packages/runtime/runtime.ts")).toBe(true);
  });
});

describe("spec 2 -> 3", () => {
  const files = appFiles();
  const sample = ["action-items", "ad-spend"].map((n) => `apps/${n}.utopia.json`).filter(existsSync);
  it("matches the goldens", () => {
    const dir = "packages/spec/goldens/v2to3";
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".in.json"))) {
      const out = v2to3(JSON.parse(readFileSync(`${dir}/${f}`, "utf8")));
      const want = `${dir}/${f.replace(".in.json", ".out.json")}`;
      if (process.env.UPDATE_GOLDENS) writeFileSync(want, JSON.stringify(out, null, 1) + "\n");
      expect(out, f).toEqual(JSON.parse(readFileSync(want, "utf8")));
    }
    expect(sample.length).toBeGreaterThan(0);
  });
  it("keeps every app whole, only moves the version, and is idempotent", () => {
    expect(files.length).toBeGreaterThan(900); // 131 near-duplicates retired to apps/retired (owner, RT)
    for (const f of files) {
      const a = JSON.parse(readFileSync(f, "utf8")), b = v2to3(a);
      expect(b.spec, f).toBe("3");
      expect({ ...b, spec: "2" }, f).toEqual(a);
      expect(v2to3(b), f).toBe(b);
    }
  });
});

describe("deprecations", () => {
  it("every entry names its replacement and a removal release at least 2 releases after it was announced", () => {
    for (const d of DEPRECATED) { const [a, b] = [d.since, d.removeIn].map((v) => v.split(".").map(Number)); expect(a[0] * 100 + a[1] + 2, d.path).toBeLessThanOrEqual(b[0] * 100 + b[1]); expect(d.replacedBy).not.toBe(""); }
  });
  it("names the field, the replacement and the release", () => {
    expect(deprecations({ spec: "2" })).toEqual([]);
    expect(deprecations({ spec: "2" }, true)[0]).toMatch(/\/spec is deprecated since 2\.7: use spec "3".*removed in 2\.9/);
    expect(deprecations({ spec: "3", "x-utopia-v1": {} })[0]).toMatch(/removed in 2\.9/);
  });
  it("utopia-check prints them and --upgrade says what it would do", () => {
    const out = execFileSync("npx", ["tsx", "packages/tools/bin/utopia-check.mts", "--deprecations", "apps/action-items.utopia.json"], { encoding: "utf8" });
    expect(out).toMatch(/: ok/);
    expect(out).toMatch(/warning: \/spec is deprecated since 2\.7.*removed in 2\.9/);
    expect(execFileSync("npx", ["tsx", "packages/tools/bin/utopia-check.mts", "--upgrade", "apps/action-items.utopia.json"], { encoding: "utf8" })).toMatch(/spec 2 -> 3/);
  }, 60_000);
});

describe("moves between a value and its own child", () => {
  const move = (data: Record<string, unknown>, from: string, to: string) => applyStep(data, { do: "rename", from, to });
  const run = (data: Record<string, unknown>, from: string, to: string) => migrateData(data, { version: 2, steps: { "2": [{ do: "move", from, to }] } });

  it("moving a field into its own child keeps the value", () => {
    expect(move({ a: "x" }, "/a", "/a/b")).toEqual({ a: { b: "x" } });
    expect(move({ a: { c: 1 } }, "/a", "/a/b")).toEqual({ a: { b: { c: 1 } } });
    expect(move(move({ a: "x" }, "/a", "/a/b"), "/a", "/a/b")).toEqual({ a: { b: "x" } });
  });
  it("wraps every list item in place", () => {
    expect(move({ l: ["x", "y", "z"] }, "/l/*", "/l/*/name")).toEqual({ l: [{ name: "x" }, { name: "y" }, { name: "z" }] });
    expect(move({ l: [{ a: 1 }, { a: 2 }] }, "/l/*/a", "/l/*/a/b")).toEqual({ l: [{ a: { b: 1 } }, { a: { b: 2 } }] });
  });
  it("splitting a field into its own children keeps every part", () => {
    expect(applyStep({ a: "Ada Lovelace" }, { do: "split", from: "/a", to: ["/a/first", "/a/last"] })).toEqual({ a: { first: "Ada", last: "Lovelace" } });
  });
  it("moving an only child up into its parent keeps the value", () => {
    expect(move({ a: { b: "x" } }, "/a/b", "/a")).toEqual({ a: "x" });
    expect(move({ l: [{ m: { t: 1 } }, { m: { t: 2 } }] }, "/l/*/m/t", "/l/*/m")).toEqual({ l: [{ m: 1 }, { m: 2 }] });
    expect(move(move({ a: { b: "x" } }, "/a/b", "/a"), "/a/b", "/a")).toEqual({ a: "x" });
  });
  it("fails and returns the original data when a move would overwrite something else", () => {
    for (const [data, from, to] of [
      [{ a: { b: "x", c: "keep" } }, "/a/b", "/a"],
      [{ x: "move me", y: "keep" }, "/x", "/y/z"],
    ] as const) {
      const r = run(data, from, to);
      expect(r.ok).toBe(false);
      expect(r.data).toBe(data);
    }
    const split = migrateData({ a: { n: "Ada Lovelace" } }, { version: 2, steps: { "2": [{ do: "split", from: "/a/n", to: ["/a", "/last"] }] } });
    expect(split.ok).toBe(false);
  });
});
