// ADR 0090: core access only through docs/decisions/core-allow.yaml; the src ceiling only goes down.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { budgetProblem, commitProblem, edited, FILE, FITNESS, fitnessProblem, laneProblem, onlyLowers, parse, raised, ratchet } from "../scripts/core-allow.mts";

const allow = parse(`version: 1
budget: { src: 100 }
entries:
  - { lane: EXT1, status: open, paths: ["src/renderer/**"], maxNet: 5, reason: better-in-core, whyNotOuter: w, principles: "OCP", approvedBy: owner, date: 2026-12-17 }
  - { lane: OLD1, status: merged, paths: ["src/renderer/**"], maxNet: 99, reason: x, approvedBy: owner, date: 2026-12-15 }`);

describe("laneProblem", () => {
  it("fails a lane with no entry, even one whose id starts with R", () => {
    expect(laneProblem("R99", allow, { "src/renderer/kit.tsx": 1 })).toMatch(/no open entry/);
    expect(laneProblem("OLD1", allow, { "src/renderer/kit.tsx": 1 })).toMatch(/no open entry/);
  });
  it("fails an entry over its maxNet, or outside its paths; passes under it", () => {
    expect(laneProblem("EXT1", allow, { "src/renderer/a.tsx": 4, "src/renderer/b.tsx": 3 })).toMatch(/adds 7 net lines.*allows 5/);
    expect(laneProblem("EXT1", allow, { "src/app/_layout.tsx": 1 })).toMatch(/outside/);
    expect(laneProblem("EXT1", allow, { "src/renderer/a.tsx": 4, "src/renderer/b.tsx": -3 })).toBeUndefined();
    expect(laneProblem("ANY", allow, { "packages/x.ts": 500 })).toBeUndefined();
  });
});
describe("entry schema", () => {
  it("rejects open entries without a valid reason, whyNotOuter or principles", () => {
    const mk = (extra: string) => parse(`version: 1\nbudget: { src: 1 }\nentries:\n  - { lane: Q, status: open, paths: ["src/renderer/**"], maxNet: 9, ${extra}, approvedBy: owner, date: d }`);
    const f = { "src/renderer/a.tsx": 1 };
    expect(laneProblem("Q", mk('reason: because, whyNotOuter: w, principles: p'), f)).toMatch(/reason: dep-break/);
    expect(laneProblem("Q", mk('reason: impossible, whyNotOuter: " ", principles: p'), f)).toMatch(/whyNotOuter/);
    expect(laneProblem("Q", mk('reason: dep-break, whyNotOuter: w'), f)).toMatch(/principles/);
    expect(laneProblem("Q", mk('reason: dep-break, whyNotOuter: w, principles: p'), f)).toBeUndefined();
  });
});
describe("ceiling", () => {
  it("lowers after a shrinking merge and never rises by itself", () => { expect(ratchet(100, 90)).toBe(90); expect(ratchet(100, 120)).toBe(100); });
  it("a raise needs a new budget.raises entry", () => {
    const up = { ...allow, budget: { src: 150 } };
    expect(budgetProblem(allow, up)).toMatch(/without a new budget.raises/);
    expect(budgetProblem(allow, { ...up, budget: { src: 150, raises: [{ lane: "X", lines: 50, reason: "r", approvedBy: "owner", date: "d" }] } })).toBeUndefined();
    expect(budgetProblem(allow, { ...allow, budget: { src: 90 } })).toBeUndefined();
  });
  it("a pure lowering is recognised, a lowering that also edits entries is not", () => {
    const t = readFileSync(FILE, "utf8"), lower = t.replace(/^(  src: )\d+/m, "$11");
    expect(onlyLowers(t, lower)).toBe(true);
    expect(onlyLowers(t, lower.replace("maxNet: 0", "maxNet: 9"))).toBe(false);
  });
});
describe("commit rule", () => {
  it("needs Approved-by: owner and no lane worktree", () => {
    expect(commitProblem("edit", [FILE], "/r")).toMatch(/Approved-by/);
    expect(commitProblem("edit\n\nApproved-by: owner", [FILE], "/r")).toBeUndefined();
    expect(commitProblem("edit\n\nApproved-by: owner", [FILE], "/r/.claude/worktrees/X1")).toMatch(/lane worktree/);
    expect(commitProblem("other", ["a.ts"], "/r")).toBeUndefined();
    // until the file exists on master, a lane may create or edit it
    expect(commitProblem("edit", [FILE], "/r/.claude/worktrees/X1", false, false)).toBeUndefined();
  });
  it("in a temp repo where master has the file: a lane commit is refused, the main checkout with the trailer is allowed", () => {
    const d = mkdtempSync(join(tmpdir(), "cm-")), g = (...a: string[]) => execFileSync("git", ["-C", d, ...a], { encoding: "utf8" });
    g("init", "-q", "-b", "master"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
    mkdirSync(join(d, "docs/decisions"), { recursive: true }); writeFileSync(join(d, FILE), "version: 1\n"); g("add", "."); g("commit", "-qm", "b");
    const onMaster = () => { try { g("cat-file", "-e", `master:${FILE}`); return true; } catch { return false; } };
    expect(onMaster()).toBe(true);
    expect(commitProblem("edit", [FILE], join(d, ".claude/worktrees/X1"), false, onMaster())).toMatch(/lane worktree/);
    expect(commitProblem("edit\n\nApproved-by: owner", [FILE], d, false, onMaster())).toBeUndefined();
  });
});
describe("core-fitness ceilings", () => {
  const old = { a: { n: 5 }, b: 3 };
  it("an increase from a lane is refused; with the trailer from the main checkout it is allowed", () => {
    expect(raised(old, { a: { n: 6 }, b: 3 })).toBe(true);
    expect(fitnessProblem("x", [FITNESS], "/r/.claude/worktrees/X1", true)).toMatch(/lane worktree/);
    expect(fitnessProblem("x", [FITNESS], "/r", true)).toMatch(/Approved-by/);
    expect(fitnessProblem("x\n\nApproved-by: owner", [FITNESS], "/r", true)).toBeUndefined();
  });
  it("a decrease is allowed anywhere", () => {
    expect(raised(old, { a: { n: 4 }, b: 3 })).toBe(false);
    expect(fitnessProblem("x", [FITNESS], "/r/.claude/worktrees/X1", raised(old, { a: { n: 1 }, b: 0 }))).toBeUndefined();
  });
});
describe("the seeded file and the always-run list", () => {
  it("parses, and every open entry is complete", () => {
    const a = parse(readFileSync(FILE, "utf8"));
    for (const e of a.entries.filter((x: any) => x.status === "open")) {
      expect(["dep-break", "impossible", "better-in-core"], e.lane).toContain(e.reason);
      expect(String(e.whyNotOuter ?? "").length, e.lane).toBeGreaterThan(0);
      expect(String(e.principles ?? "").length, e.lane).toBeGreaterThan(0);
      expect(typeof e.maxNet, e.lane).toBe("number");
    }
  });
  it("every file in scripts/always-tests.txt exists", () => {
    const l = readFileSync("scripts/always-tests.txt", "utf8").split("\n").filter((x) => x && !x.startsWith("#"));
    expect(l.length).toBeGreaterThan(3);
    for (const f of l) expect(existsSync(f), f).toBe(true);
  });
});
describe("core-allow.mts lane in a temp repo", () => {
  it("fails a core edit without an entry and passes with one", () => {
    const d = mkdtempSync(join(tmpdir(), "ca-")), g = (...a: string[]) => execFileSync("git", ["-C", d, ...a], { encoding: "utf8" });
    g("init", "-q", "-b", "master"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
    mkdirSync(join(d, "src/renderer"), { recursive: true }); writeFileSync(join(d, "src/renderer/a.tsx"), "a\n"); g("add", "."); g("commit", "-qm", "b");
    g("checkout", "-qb", "lane/X"); writeFileSync(join(d, "src/renderer/a.tsx"), "a\nb\n"); g("commit", "-qam", "c");
    const run = (id: string, text: string) => { try { execFileSync("npx", ["tsx", resolve("scripts/core-allow.mts"), "lane", id, d], { env: { ...process.env, CORE_ALLOW_TEXT: text }, encoding: "utf8", stdio: "pipe", cwd: process.cwd() }); return 0; } catch (e: any) { return e.status as number; } };
    expect(run("R7", "version: 1\nbudget: { src: 1 }\nentries: []")).toBe(1);
    expect(run("X", `version: 1\nbudget: { src: 1 }\nentries:\n  - { lane: X, paths: ["src/renderer/**"], maxNet: 1, reason: dep-break, whyNotOuter: w, principles: p, approvedBy: owner, date: d }`)).toBe(0);
  });
  it("a staged file equal to master's blob is not an edit (merge of master); a differing one is", () => {
    const blobs: Record<string, string> = { [`:${FILE}`]: "a", [`master:${FILE}`]: "a", [`:${FITNESS}`]: "b", [`master:${FITNESS}`]: "c" };
    const own = edited([FILE, FITNESS], (r) => blobs[r]);
    expect(own).toEqual([FITNESS]);
    expect(commitProblem("merge", own, "/r/.claude/worktrees/X1")).toBeUndefined();
    expect(fitnessProblem("x", own, "/r/.claude/worktrees/X1", true)).toMatch(/lane worktree/);
  });
});

describe("ratchet command", () => {
  it("finishes (size-code imports core-allow back: a top-level await on it never settled) and leaves a ceiling it cannot lower alone", () => {
    const d = mkdtempSync(join(tmpdir(), "cr-"));
    mkdirSync(join(d, "docs/decisions"), { recursive: true }); mkdirSync(join(d, "src"));
    writeFileSync(join(d, FILE), "version: 1\nbudget:\n  src: 1\nentries: []\n"); writeFileSync(join(d, "src/a.ts"), "export const a = 1;\nexport const b = 2;\n");
    const g = (...a: string[]) => execFileSync("git", ["-C", d, ...a], { encoding: "utf8" });
    g("init", "-q"); g("add", "."); 
    const out = execFileSync(resolve("node_modules/.bin/tsx"), [resolve("scripts/core-allow.mts"), "ratchet"], { encoding: "utf8", stdio: "pipe", cwd: d, timeout: 60000 });
    expect(out).toMatch(/ratchet: /);
  });
});
