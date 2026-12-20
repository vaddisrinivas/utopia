import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("pregate args", () => {
  it("--all does not become the --only list", () => {
    const out = execFileSync("node", ["scripts/pregate.mjs", "--list", "--all"], { encoding: "utf8", env: { ...process.env, PREGATE_HOME: "/tmp/pregate-args-test" } });
    expect(out).toContain("typecheck");
  });
  it("e2e and e2e-apps run in separate stages (shared ports)", () => {
    const out = execFileSync("node", ["scripts/pregate.mjs", "--list"], { encoding: "utf8", env: { ...process.env, PREGATE_HOME: "/tmp/pregate-args-test" } });
    expect(out.split("\n").filter((l) => l.split(" | ").includes("e2e") && l.split(" | ").includes("e2e-apps"))).toEqual([]);
  });
});
