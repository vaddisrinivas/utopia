// The release workflow's gate, run with a stand-in for `gh`: only a snapshot that is on the main branch is built.
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const step = parse(readFileSync(".github/workflows/release.yml", "utf8")).jobs.check.steps.find((s: { id?: string }) => s.id === "gate");
/** `status` is what GitHub's compare says about the tag's commit against main; `runs` is how many CI runs passed on it; `tools` compares the tools commit with its branch. */
const gate = (status: string, runs = "1", tools = "behind") => {
  const dir = mkdtempSync(join(tmpdir(), "gate-")), sha = "a".repeat(40);
  writeFileSync(join(dir, "gh"), `#!/bin/sh\ncase "$*" in *compare/main*) echo ${status};; *compare/tools*) echo ${tools};; *workflows/ci.yml/runs*head_sha=${sha}*status=success*) echo ${runs};; *commit.message*) printf 'x\\n\\nMirror-Of: ${sha}\\nTools-Of: ${sha}\\n';; *) echo ${sha};; esac\n`);
  chmodSync(join(dir, "gh"), 0o755);
  try { execFileSync("bash", ["-eo", "pipefail", "-c", step.run], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, TAG: "v1.0.0", GITHUB_REPOSITORY: "o/r", GITHUB_OUTPUT: join(dir, "out") }, stdio: "pipe" }); return true; } catch { return false; }
};

describe("release gate", () => {
  it("builds a snapshot that is on main", () => { expect(gate("behind")).toBe(true); expect(gate("identical")).toBe(true); });
  it("refuses a snapshot CI has not passed on, whatever its message says", () => { expect(gate("behind", "0")).toBe(false); });
  it("refuses a tools commit that is not on the tools branch", () => { expect(gate("behind", "1", "diverged")).toBe(false); });
  it("refuses a commit that only carries the trailers", () => { expect(gate("diverged")).toBe(false); expect(gate("ahead")).toBe(false); });
});
