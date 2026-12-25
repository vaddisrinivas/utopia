// The startup-bundle check must fail, never skip, when dist/ is missing, and some CI job must build dist and run it.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");

describe("startup-bundle check in CI", () => {
  it("throws on a missing dist/ instead of skipping", () => {
    const src = read("test/startup-bundle.test.ts");
    expect(src).not.toMatch(/skipIf|\.skip\(|describe\.skip/);
    expect(src).toMatch(/if \(!existsSync\("dist\/index\.html"\)\) throw new Error/);
  });
  it("job web runs the file after its build; the shards and coverage leave it out", () => {
    const ci = read(".github/workflows/ci.yml"), web = ci.slice(ci.indexOf("\n  web:\n"), ci.indexOf("\n  e2e:\n"));
    expect(ci.match(/--exclude test\/startup-bundle\.test\.ts/g)).toHaveLength(2);
    expect(web).toMatch(/build:web[\s\S]*npx vitest run test\/startup-bundle\.test\.ts/);
  });
  it("the nightly builds dist and runs the file", () => {
    expect(read(".github/workflows/nightly-quality.yml")).toMatch(/build:web && npx vitest run test\/startup-bundle\.test\.ts/);
  });
});
