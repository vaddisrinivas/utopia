// Every skipIf in test/ is listed in test/skip-baseline.json with a class and a reason. A new skip fails until it is listed; a removed skip fails until the list shrinks. Classes: "env" (needs a local file, locale or mode: fine), "lane" (off in lane loop, on in CI), "must-run" (should run in CI; open item).
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname);
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && p !== __filename ? [p] : [];
});

const counts = new Map<string, number>();
for (const f of files(root)) {
  const n = readFileSync(f, "utf8").split("\n").filter((l) => /\.skipIf\(/.test(l)).length;
  if (n) counts.set(relative(join(root, ".."), f), n);
}

const baseline: { file: string; count: number; class: "env" | "lane" | "must-run"; reason: string }[] = JSON.parse(readFileSync(join(root, "skip-baseline.json"), "utf8"));

describe("skipIf sites", () => {
  it("every skipIf in test/ is in test/skip-baseline.json with the same count", () => {
    const listed = new Map(baseline.map((b) => [b.file, b.count]));
    expect(Object.fromEntries(counts)).toEqual(Object.fromEntries(listed));
  });
  it("each baseline entry has a class and a reason", () => {
    for (const b of baseline) {
      expect(["env", "lane", "must-run"]).toContain(b.class);
      expect(b.reason.length).toBeGreaterThan(0);
      expect(existsSync(join(root, "..", b.file))).toBe(true);
    }
  });
});
