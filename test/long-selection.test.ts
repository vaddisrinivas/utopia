// GitHub runs only a selection of the minutes-long files (ci.yml `long-selection`, LONG in vitest.config.mts). A renamed case must not drop out of it silently:
// every name in CASES matches a case, and every long file has one. The cases are collected (each file is loaded), not run.
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { promisify } from "node:util";
import { parse } from "yaml";

type Job = { steps: { env?: { CASES?: string } }[] };
const ci = parse(readFileSync(".github/workflows/ci.yml", "utf8")) as { jobs: Record<string, Job> };
const cases = ci.jobs["long-selection"]!.steps.flatMap((s) => s.env?.CASES ?? []).join("");

it("the long files' selection leaves no name without a case and no file without one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "long-")), out = join(dir, "cases.json"), env = { ...process.env, UTOPIA_LONG: "only" };
  const vitest = (...args: string[]) => promisify(execFile)("npx", ["vitest", "list", ...args], { env, maxBuffer: 2 ** 26 });
  try {
    const files = (await vitest("--filesOnly")).stdout.split("\n").filter((l) => l.startsWith("test/"));
    await vitest("--staticParse=false", "--maxWorkers=2", `--json=${out}`);
    const found = JSON.parse(readFileSync(out, "utf8")) as { name: string; file: string }[];
    // As vitest 5 matches -t: the describe and case names joined with " > ", so a part that runs across the two matches nothing.
    const names = found.map((c) => c.name);
    expect(cases.split("|").filter((part) => !names.some((n) => new RegExp(part).test(n))), "names in CASES that match no case").toEqual([]);
    const one = new RegExp(cases), has = new Set(found.filter((c) => one.test(c.name)).map((c) => relative(process.cwd(), c.file)));
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((f) => !has.has(f)), "long files with no selected case").toEqual([]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 600_000);
