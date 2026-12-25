// @no-shell
// scripts/bundle-check.mts: sizes come from the files a build has, and anything past its budget is named.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { measure, over } from "../scripts/bundle-check.mts";

const build = (scripts: Record<string, number>, loaded: string[]) => {
  const dir = mkdtempSync(`${tmpdir()}/bundle-`), js = `${dir}/_expo/static/js/web`;
  mkdirSync(js, { recursive: true });
  for (const [f, n] of Object.entries(scripts)) writeFileSync(`${js}/${f}`, randomBytes(n)); // random bytes do not compress: gzip size is about the size
  writeFileSync(`${dir}/index.html`, `<html>${loaded.map((f) => `<script src="/_expo/static/js/web/${f}" defer></script>`).join("")}</html>`);
  return dir;
};

describe("bundle budgets", () => {
  it("counts the scripts index.html loads as startup, and every script as the total", () => {
    const m = measure(build({ "entry-1.js": 20_480, "chunk-2.js": 40_960, "lazy-3.js": 10_240 }, ["entry-1.js", "chunk-2.js"]));
    expect(m.startupKB).toBeCloseTo(60, 0);
    expect(m.totalKB).toBeCloseTo(70, 0);
    expect(m.largestKB).toBeCloseTo(40, 0);
  });
  it("names what is over budget and passes what is not", () => {
    const m = { startupKB: 100, totalKB: 500, largestKB: 80 };
    expect(over(m, { startupKB: 100, totalKB: 500, largestKB: 80 })).toEqual([]);
    expect(over(m, { startupKB: 99, totalKB: 500, largestKB: 79 })).toEqual(["startupKB: 100 KB gzipped, budget 99 KB", "largestKB: 80 KB gzipped, budget 79 KB"]);
  });
  it("refuses a directory that is not a web build, or an index naming a script that is missing", () => {
    expect(() => measure(build({ "a.js": 10 }, []))).toThrow(/no scripts/);
    expect(() => measure(build({ "a.js": 10 }, ["gone.js"]))).toThrow(/not in the build/);
  });
});
