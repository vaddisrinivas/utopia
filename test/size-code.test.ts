// @no-shell
// scripts/size-code.mts: what counts as maintained code, and what is left out.
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { area, lines, measure, reasonMissing } from "../scripts/size-code.mts";

describe("size:code", () => {
  it("sorts files into areas, leaving out generated files, lockfiles, schemas, docs and built output", () => {
    const of = (f: string) => area(f);
    expect(["src/renderer/kit.tsx", "packages/ai/mcp.ts", "scripts/utopia.mts", "apps/habits.utopia.json", "desktop/mac/ops/Op.swift", "vitest.config.mts", ".github/workflows/ci.yml"].map(of)).toEqual(["src", "packages", "scripts", "apps", "native shells", "config", "config"]);
    expect(["packages/docs/content.gen.ts", "packages/ai/skills.gen.ts", "packages/spec/utopia-v1.schema.json", "package-lock.json", "docs/guide/x.md", "public/sw.js", "assets/icon.png"].map(of)).toEqual(Array(7).fill("skip"));
    expect(["test/sync.test.ts", "test/golden/apps/a.txt", "test/corpus/blobs/x.json", "src/a.test.ts"].map(of)).toEqual(Array(4).fill("tests"));
  });
  it("counts non-blank lines, and tests never reach the total", () => {
    expect(lines("a\n\n  \nb\n")).toBe(2);
    const files: Record<string, string> = { "src/a.ts": "x\ny\n", "test/a.test.ts": "t\n".repeat(50), "src/b.gen.ts": "g\n".repeat(99), "apps/a.utopia.json": "{\n}\n" };
    expect(measure(Object.keys(files), (f: string) => files[f])).toEqual({ code: { src: 2 }, tests: 50, apps: 2, total: 2 });
  });
});

describe("size reason", () => {
  it("wants a new why when a number goes up", () => {
    expect(reasonMissing({ baseline: 1, why: "a" }, { baseline: 2, why: "a" })).toMatch(/why/);
    expect(reasonMissing({ baseline: 1, why: "a" }, { baseline: 2, why: "b" })).toBeUndefined();
    expect(reasonMissing({ baseline: 2 }, { baseline: 1 })).toBeUndefined();
  });
});
