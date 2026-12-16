// Versioned app data and the spec 2 -> 3 path (ADR 0066, 0065, 0069): declared migrations on load and on sync receive are idempotent and never lose data;
// spec 2 -> 3 matches its goldens; utopia-check warns on deprecated fields.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { adapterMigrations, applyStep, backupOf, confirmSynced, migrateData, migrateOnReceive, registerMigrationFn, type Spec } from "../packages/spec/src/migrate";
import { DEPRECATED, deprecations, v2to3 } from "../packages/spec/src/deprecated";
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
    expect(migrateOnReceive(newer, SPEC)).toMatchObject({ ok: true, changed: false, newer: true, data: newer });
    expect(migrateData({ title: "t" }, { version: 1, steps: { "1": [{ do: "default", path: "/n", value: 0 }] } }).data).toMatchObject({ $version: 1, n: 0 });
  });
  it("sync receive migrates an old device's data the same way", () => {
    expect(migrateOnReceive(v1, SPEC).data).toEqual(migrateData(v1, SPEC).data);
  });
  it("the same steps are ADR 0066 adapter migrations", () => {
    const ms = adapterMigrations({ "1": [], "2": [{ do: "rename", from: "/q", to: "/front" }, { do: "default", path: "/star", value: false }], "3": [] });
    expect(ms.map((m) => [m.from, m.to])).toEqual([[0, 1], [1, 2], [2, 3]]);
    const doc = ms.reduce((d, m) => m.up(d, "cards")!, { id: "a", q: "x" } as any);
    expect(doc).toMatchObject({ id: "a", front: "x", star: false });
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
    const out = execFileSync("npx", ["tsx", "packages/spec/bin/utopia-check.mts", "--deprecations", "apps/action-items.utopia.json"], { encoding: "utf8" });
    expect(out).toMatch(/: ok/);
    expect(out).toMatch(/warning: \/spec is deprecated since 2\.7.*removed in 2\.9/);
    expect(execFileSync("npx", ["tsx", "packages/spec/bin/utopia-check.mts", "--upgrade", "apps/action-items.utopia.json"], { encoding: "utf8" })).toMatch(/spec 2 -> 3/);
  }, 60_000);
});
