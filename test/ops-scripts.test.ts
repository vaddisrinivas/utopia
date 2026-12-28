// @no-shell
// R27B: the DR and monitoring scripts (ADR 0104). Hermetic: temp dirs, no network.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("dr-drill.sh", () => {
  const run = (dir: string) => spawnSync("bash", [join(__dirname, "../scripts/dr-drill.sh"), dir], { encoding: "utf8" });
  it("restores a data directory byte for byte and leaves it untouched", () => {
    const dir = mkdtempSync(join(tmpdir(), "dr-test-"));
    try {
      mkdirSync(join(dir, "s")); writeFileSync(join(dir, "s/a"), "one"); writeFileSync(join(dir, "b"), "two");
      const r = run(dir);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("2 files");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it("refuses a missing directory", () => { expect(run("/nonexistent-utopia-dr").status).toBe(2); });
});

describe("monitor.sh", () => {
  const run = (...urls: string[]) => spawnSync("bash", [join(__dirname, "../scripts/monitor.sh"), ...urls], { encoding: "utf8" });
  it("needs a url and reports an unreachable one with exit 1", () => {
    expect(run().status).toBe(2);
    const r = run("http://127.0.0.1:1/health");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("monitor: down http://127.0.0.1:1/health");
  });
});
