// @no-shell
// scripts/commit-msg.mts: core needs an Accepted ADR, lane commits cite one.
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { problem } from "../scripts/commit-msg.mts";

const ok = new Set(["0059"]);
describe("commit-msg", () => {
  it("holds core and lane commits to an ADR", () => {
    expect(problem("fix renderer", ["src/renderer/x.tsx"], "master", ok)).toMatch(/core/);
    expect(problem("fix renderer (ADR 0059)", ["src/renderer/x.tsx"], "master", ok)).toBeUndefined();
    expect(problem("L05: thing", ["test/a.ts"], "lane/L05", ok)).toMatch(/lane/);
    expect(problem("L05: thing (ADR 0059)", ["test/a.ts"], "lane/L05", ok)).toBeUndefined();
    expect(problem("tidy", ["test/a.ts"], "master", ok)).toBeUndefined();
    expect(problem("# only comment\n", [], "master", ok)).toMatch(/empty/);
  });
});
