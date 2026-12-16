// scripts/lane.sh: generated files are regenerated only at merge; a new lane gets a real node_modules.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sh = readFileSync("scripts/lane.sh", "utf8");
describe("scripts/lane.sh", () => {
  it("is valid bash", () => { expect(() => execFileSync("bash", ["-n", "scripts/lane.sh"])).not.toThrow(); });
  it("treats every generated file as merge-only and regenerates each at merge", () => {
    for (const f of ["capabilities", "functions\\.catalog", "language\\.gen", "test/golden/catalog"]) expect(sh, f).toContain(f);
    for (const c of ["scripts/language.mts", "UPDATE_CAPABILITIES=1", "-t catalog -u", "docs-ref.mts", "first-class", "features", "skills.mts", "contracts:update"]) expect(sh, c).toContain(c);
    expect(sh).toContain("export LANE_CHECK=1");
  });
  it("clones node_modules by default, symlinks only on LANE_SYMLINK", () => {
    expect(sh).toMatch(/LANE_SYMLINK:-\}\ ]\]; then ln -s .*else cp -c -R/);
  });
});
