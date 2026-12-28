// @no-shell
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pick, resolveImports, satisfies, type Lib } from "@utopia/spec/src/modules";

const lib = (id: string, version: string, extra: Partial<Lib> = {}): Lib => ({ id, version, modules: { ui: { components: ["Card"], exports: ["Card"] } }, ...extra });

describe("semver ranges", () => {
  it("matches", () => {
    expect([satisfies("1.2.3", "^1.2.0"), satisfies("2.0.0", "^1.2.0"), satisfies("0.2.5", "^0.2.1"), satisfies("0.3.0", "^0.2.1")]).toEqual([true, false, true, false]);
    expect([satisfies("1.2.9", "~1.2.0"), satisfies("1.3.0", "~1.2.0"), satisfies("1.5.0", ">=1.2.0 <2.0.0"), satisfies("3.0.0", "1.x || 3.x"), satisfies("1.2.3", "1.2.3")]).toEqual([true, false, true, true, true]);
    expect(satisfies("1.0.0", "nope")).toBeUndefined();
  });
  it("picks the highest in range", () => expect(pick([lib("a", "1.0.0"), lib("a", "1.4.0"), lib("a", "2.0.0")], "a", "^1.0.0")?.version).toBe("1.4.0"));
});

describe("imports", () => {
  const libs = [lib("shared.ui", "1.1.0"), lib("shared.ui", "1.3.0")];
  it("resolves to the highest version and names modules by prefix", () => {
    const r = resolveImports({ id: "app", imports: [{ from: "shared.ui", version: "^1.0.0", as: "ui" }] }, libs);
    expect(r.problems).toEqual([]);
    expect(r.modules["ui.ui"].version).toBe("1.3.0");
  });
  it("refuses unknown library, version mismatch, bad range, unknown module", () => {
    const p = (imports: object[]) => resolveImports({ imports: imports as never }, libs).problems.join("|");
    expect(p([{ from: "nope", version: "^1.0.0" }])).toMatch(/unknown library nope/);
    expect(p([{ from: "shared.ui", version: "^2.0.0" }])).toMatch(/no version in \^2\.0\.0 \(have 1\.1\.0, 1\.3\.0\)/);
    expect(p([{ from: "shared.ui", version: "wat" }])).toMatch(/not a valid version range/);
    expect(p([{ from: "shared.ui", version: "^1.0.0", only: ["zzz"] }])).toMatch(/no module zzz/);
  });
  it("finds cycles, through the app and between libraries", () => {
    const a = lib("a", "1.0.0", { imports: [{ from: "b", version: "^1.0.0" }] }), b = lib("b", "1.0.0", { imports: [{ from: "a", version: "^1.0.0" }] });
    expect(resolveImports({ imports: [{ from: "a", version: "^1.0.0" }] }, [a, b]).problems.join()).toMatch(/import cycle a -> b -> a/);
    expect(resolveImports({ id: "a", imports: [{ from: "a", version: "^1.0.0" }] }, [a]).problems.join()).toMatch(/import cycle a -> a/);
  });
  it("refuses an export a module does not hold", () => expect(resolveImports({ modules: { m: { components: ["X"], exports: ["Y"] } } }, []).problems[0]).toMatch(/exports Y/));
});

describe("utopia-check", () => {
  const dir = mkdtempSync(join(tmpdir(), "mods-"));
  const base = JSON.parse(readFileSync(new URL("../apps/action-items.utopia.json", import.meta.url), "utf8"));
  const run = (name: string, extra: object) => {
    writeFileSync(join(dir, name), JSON.stringify({ ...base, spec: "3", ...extra }));
    return spawnSync("npx", ["tsx", "packages/tools/bin/utopia-check.mts", join(dir, name)], { encoding: "utf8" });
  };
  writeFileSync(join(dir, "shared.lib.json"), JSON.stringify(lib("shared.ui", "1.2.0")));
  it("--format --write leaves a spec 3 file whole", () => {
    run("w.utopia.json", { modules: { m: { components: ["X"], exports: ["X"] } } });
    const file = join(dir, "w.utopia.json"), was = readFileSync(file, "utf8"), r = spawnSync("npx", ["tsx", "packages/tools/bin/utopia-check.mts", "--format", "--write", file], { encoding: "utf8" });
    expect(readFileSync(file, "utf8")).toBe(was); expect(r.status).toBe(1); expect(r.stdout).toMatch(/spec 2 files only/);
  });
  it("spec 3 with good imports passes; bad ones fail", () => {
    expect(run("a.utopia.json", { imports: [{ from: "shared.ui", version: "^1.0.0" }] }).stdout).toMatch(/: ok/);
    const bad = run("b.utopia.json", { imports: [{ from: "shared.ui", version: "^2.0.0" }, { from: "ghost", version: "^1.0.0" }] });
    expect(bad.status).toBe(1);
    expect(bad.stdout).toMatch(/no version in \^2\.0\.0/);
    expect(bad.stdout).toMatch(/unknown library ghost/);
  });
  it("spec 2 apps are unchanged", () => expect(execFileSync("npx", ["tsx", "packages/tools/bin/utopia-check.mts", "apps/action-items.utopia.json"], { encoding: "utf8" })).toMatch(/: ok/));
}, 60000);
