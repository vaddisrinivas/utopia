// The flaky-test quarantine (test/quarantine.json, test/setup/quarantine.ts) stays small, explained and temporary.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";

const { files } = JSON.parse(readFileSync("test/quarantine.json", "utf8")) as { files: { file: string; reason: string; since: string; until: string; retry: number }[] };

describe("quarantine", () => {
  it("holds at most five files", () => expect(files.length).toBeLessThanOrEqual(5));
  it.each(files.map((f) => [f.file, f] as const))("%s is real, explained, and not past its expiry", (_, f) => {
    expect(existsSync(f.file), "the file exists").toBe(true);
    expect(f.reason.length, "a reason").toBeGreaterThan(20);
    expect(f.retry).toBeGreaterThanOrEqual(1);
    expect(f.retry).toBeLessThanOrEqual(3);
    expect(Date.parse(f.since)).toBeLessThan(Date.parse(f.until));
    expect(Date.parse(f.until) - Date.parse(f.since), "at most 90 days").toBeLessThanOrEqual(90 * 864e5);
    expect(Date.now(), `the quarantine of ${f.file} expired on ${f.until}: fix the flake, or renew it with a new reason`).toBeLessThan(Date.parse(f.until));
  });
  it("a listed file is retried and an unlisted one is not (a flaky probe, run on its own)", () => {
    const run = (list: object[]) => {
      const dir = mkdtempSync(`${tmpdir()}/quarantine-`), file = `${dir}/q.json`;
      writeFileSync(file, JSON.stringify({ files: list }));
      return spawnSync("npx", ["vitest", "run", "test/quarantine-probe.test.ts"], { env: { ...process.env, PROBE: "1", UTOPIA_QUARANTINE: file }, encoding: "utf8" }).status;
    };
    const soon = new Date(Date.now() + 864e5).toISOString().slice(0, 10), past = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    expect(run([{ file: "test/quarantine-probe.test.ts", retry: 1, until: soon }])).toBe(0);
    expect(run([])).not.toBe(0);
    expect(run([{ file: "test/quarantine-probe.test.ts", retry: 1, until: past }]), "an expired entry is not retried, and fails loudly").not.toBe(0);
  }, 180_000);
});
