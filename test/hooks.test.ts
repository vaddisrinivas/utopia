// Hooks (scripts/hooks, docs/contributor/hooks.md): hermetic, temp repos and fake hook JSON on stdin.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const hooks = resolve("scripts/hooks"), tmp = mkdtempSync(join(tmpdir(), "hooks-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const run = (cmd: string, args: string[], cwd: string, input?: string, env: Record<string, string> = {}) =>
  spawnSync(cmd, args, { cwd, input, encoding: "utf8", env: { PATH: `${tmp}/bin:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: tmp, ...env } as unknown as NodeJS.ProcessEnv });
const git = (cwd: string, ...a: string[]) => run("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], cwd);

function repo(dir: string) {
  mkdirSync(join(dir, "scripts"), { recursive: true });
  git(dir, "init", "-q");
  writeFileSync(join(dir, "scripts/lane.sh"), "GEN='^(gen/.*|a\\.gen\\.ts)$'\n");
  git(dir, "add", "scripts/lane.sh"); git(dir, "commit", "-qm", "init");
  return dir;
}
const plain = repo((mkdirSync(join(tmp, "plain")), join(tmp, "plain")));

describe("post-merge", () => {
  const post = join(hooks, "post-merge");
  it("runs only the generators whose sources changed", () => {
    git(plain, "tag", "-f", "ORIG");
    mkdirSync(join(plain, "apps"), { recursive: true }); writeFileSync(join(plain, "apps/a.json"), "{}");
    git(plain, "add", "apps/a.json"); git(plain, "commit", "-qm", "apps");
    writeFileSync(join(plain, ".git/ORIG_HEAD"), git(plain, "rev-parse", "ORIG").stdout);
    const r = run("bash", [post], plain, undefined, { HOOK_DRYRUN: "1" });
    expect(r.status).toBe(0); expect(r.stdout).toContain("catalog"); expect(r.stdout).not.toContain("contracts:update");
  });
  it("does nothing in a linked worktree", () => {
    git(plain, "worktree", "add", "-q", join(tmp, "wt"), "-b", "w");
    expect(run("bash", [post], join(tmp, "wt"), undefined, { HOOK_DRYRUN: "1" }).stdout).toBe("");
  });
});

describe("install.sh", () => {
  it("sets core.hooksPath and is idempotent", () => {
    const r2 = join(tmp, "inst"); mkdirSync(join(r2, "scripts"), { recursive: true }); git(r2, "init", "-q");
    mkdirSync(join(r2, "scripts/hooks"));
    for (const f of ["install.sh", "post-merge"]) copyFileSync(join(hooks, f), join(r2, "scripts/hooks", f));
    for (let i = 0; i < 2; i++) expect(run("bash", [join(r2, "scripts/hooks/install.sh")], r2).status).toBe(0);
    expect(git(r2, "config", "core.hooksPath").stdout.trim()).toBe("scripts/hooks");
  });
});

describe("claude-bash-guard", () => {
  const guard = join(hooks, "claude-bash-guard.mjs");
  const ask = (command: string, cwd = "/x/.claude/worktrees/T9") => run("node", [guard], tmp, JSON.stringify({ cwd, tool_input: { command } }));
  it.each([
    "scripts/mirror.sh", "bash scripts/gate-steps.sh", "npx vitest run", "npx vitest run --maxWorkers=4", "npm test", "npm run build:web",
    "git add .", "git add -A", "cd a && git push origin lane/T9", "git tag v1", "sleep 30",
  ])("blocks in a lane: %s", (c) => {
    const r = ask(c);
    expect(r.status).toBe(2); expect(r.stderr).toContain("scripts/lane.sh check");
  });
  it.each([
    "npx vitest run test/a.test.ts", "npm test -- test/a.test.ts", "git add scripts/x.sh", "git tag -l", "npx vitest related src/a.ts", "npm run typecheck",
  ])("allows in a lane: %s", (c) => expect(ask(c).status).toBe(0));
  it("never blocks the main checkout", () => expect(ask("git push", "/x/utopia-next").status).toBe(0));
});
