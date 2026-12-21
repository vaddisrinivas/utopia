// scripts/lane.sh: generated files are regenerated only at merge; a new lane gets a real node_modules.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sh = readFileSync("scripts/lane.sh", "utf8");
describe("scripts/lane.sh", () => {
  it("is valid bash", () => { expect(() => execFileSync("bash", ["-n", "scripts/lane.sh"])).not.toThrow(); });
  it("treats every generated file as merge-only and regenerates each at merge", () => {
    for (const f of ["capabilities", "functions\\.catalog", "language\\.gen", "test/golden/catalog"]) expect(sh, f).toContain(f);
    for (const c of ["scripts/language.mts", "UPDATE_CAPABILITIES=1", "-t catalog -u", "docs-ref.mts", "first-class", "features", "skills.mts", "contracts:update"]) expect(sh, c).toContain(c);
    expect(sh).toContain("export LANE_CHECK=1");
  });
  it("clones node_modules by default, symlinks only on LANE_SYMLINK", () => {
    expect(sh).toMatch(/LANE_SYMLINK:-\}\ ]\]; then ln -s .*else cp -c -R/);
  });
  it("check fails without a full report or a docs change", () => {
    for (const c of ["report_ok", "Contract Tests Extra Docs Checks", "docs/roadmap/reports/$id.md", "no docs/README"]) expect(sh, c).toContain(c);
    expect(sh).toMatch(/words_ok "\$wt"; report_ok "\$wt"/);
  });
});

// Behaviour: a throwaway repo (hermetic HOME), the real script copied in.
describe("scripts/lane.sh in a temp repo", () => {
  const run = (cwd: string, home: string, args: string[]) => {
    try { return { code: 0, out: execFileSync("bash", ["scripts/lane.sh", ...args], { cwd, env: { ...process.env, HOME: home, LANE_SYMLINK: "1", CHECK_SLOT: "1" /* the temp repo has no check-slot.sh / pueue queue */ }, encoding: "utf8", stdio: "pipe" }) }; }
    catch (e: any) { return { code: e.status as number, out: String(e.stdout) + String(e.stderr) }; }
  };
  const g = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8" }).trim();
  const setup = () => {
    const d = mkdtempSync(join(tmpdir(), "lane-")), root = join(d, "repo"), home = join(d, "home");
    mkdirSync(join(root, "scripts"), { recursive: true }); mkdirSync(join(root, "node_modules"), { recursive: true }); mkdirSync(home);
    copyFileSync("scripts/lane.sh", join(root, "scripts/lane.sh"));
    g(root, "init", "-q", "-b", "master"); g(root, "config", "user.email", "t@t"); g(root, "config", "user.name", "t");
    writeFileSync(join(root, "a.txt"), "one\n"); g(root, "add", "a.txt", "scripts/lane.sh"); g(root, "commit", "-qm", "base");
    return { d, root, home, wt: join(root, ".claude/worktrees/X1") };
  };
  it("check merges master into the lane and aborts on conflict", () => {
    const { d, root, home, wt } = setup();
    try {
      expect(run(root, home, ["new", "X1"]).code).toBe(0);
      writeFileSync(join(wt, "a.txt"), "lane\n"); g(wt, "commit", "-qam", "lane edit");
      writeFileSync(join(root, "b.txt"), "b\n"); g(root, "add", "b.txt"); g(root, "commit", "-qm", "master adds b");
      const ok = run(wt, home, ["check", "X1"]);
      expect(() => g(wt, "merge-base", "--is-ancestor", "master~0", "HEAD")).not.toThrow();
      expect(ok.out).toContain("ok merged master");
      writeFileSync(join(root, "a.txt"), "master\n"); g(root, "commit", "-qam", "master edit");
      const bad = run(wt, home, ["check", "X1"]);
      expect(bad.code).not.toBe(0); expect(bad.out).toContain("conflicts (merge aborted)"); expect(bad.out).toContain("a.txt");
      expect(g(wt, "status", "--porcelain", "--untracked-files=no")).toBe("");
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  it("report prefills sections and never overwrites worker text", () => {
    const { d, root, home, wt } = setup();
    try {
      run(root, home, ["new", "X1"]); writeFileSync(join(wt, "c.txt"), "c\n"); g(wt, "add", "c.txt"); g(wt, "commit", "-qm", "add c");
      const rep = join(root, "docs/roadmap/reports/X1.md");
      expect(run(wt, home, ["report", "X1"]).code).toBe(0);
      let t = readFileSync(rep, "utf8");
      for (const s of ["Contract", "Tests", "Files", "Checks", "Extra", "Docs", "Not verified", "Handoff"]) expect(t, s).toMatch(new RegExp(`^## ${s}`, "m"));
      expect(t).toContain("c.txt"); expect(t).toContain("add c");
      writeFileSync(rep, t.replace("## Extra\n- ", "## Extra\n- fixed a real bug"));
      run(wt, home, ["report", "X1"]);
      t = readFileSync(rep, "utf8");
      expect(t).toContain("fixed a real bug"); expect(t.match(/^## Files/gm)).toHaveLength(1);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
});
