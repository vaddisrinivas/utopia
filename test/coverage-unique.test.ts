// Prune with data (ADR 0059): a test is listed only when every line it covers is covered by another test; the script reads files and never deletes any.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { linesOf, render, unique } from "../scripts/coverage-unique.mjs";

const cov = (file: string, hit: Record<number, number>) => ({ [file]: { statementMap: Object.fromEntries(Object.keys(hit).map((l) => [l, { start: { line: Number(l) } }])), s: hit } });

describe("coverage-unique", () => {
  it("reads covered lines and finds tests with none of their own", () => {
    expect([...linesOf(cov("a.ts", { 1: 3, 2: 0, 3: 1 }))].sort()).toEqual(["a.ts:1", "a.ts:3"]);
    const u = unique({ big: linesOf(cov("a.ts", { 1: 1, 2: 1, 3: 1 })), subset: linesOf(cov("a.ts", { 1: 1, 2: 1 })), own: linesOf(cov("b.ts", { 9: 1 })) });
    expect(u.redundant).toEqual(["subset"]);
    expect(u.rows.find((r: { name: string }) => r.name === "big")).toMatchObject({ covered: 3, unique: 1 });
    expect(render(u, "2026-12-15")).toMatch(/- subset[\s\S]*1 of 3 test files/);
  });
  it("runs on a directory of per-test JSON, writes a list and leaves every file alone", () => {
    const d = mkdtempSync(join(tmpdir(), "cu-")), w = (n: string, c: object) => writeFileSync(join(d, `${n}.json`), JSON.stringify(c));
    w("x.test.ts", cov("a.ts", { 1: 1, 2: 1 }));
    w("y.test.ts", cov("a.ts", { 1: 1 }));
    const before = readFileSync(join(d, "y.test.ts.json"), "utf8");
    const out = execFileSync("node", ["scripts/coverage-unique.mjs", d], { encoding: "utf8" });
    expect(out).toContain("- y.test.ts");
    expect(out).not.toContain("- x.test.ts");
    expect(readFileSync(join(d, "y.test.ts.json"), "utf8")).toBe(before);
    expect(existsSync(join(d, "x.test.ts.json"))).toBe(true);
    expect(readFileSync("scripts/coverage-unique.mjs", "utf8")).not.toMatch(/unlinkSync|rmSync|rmdirSync/);
  });
});
