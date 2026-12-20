// The post-2.7 freeze guard (scripts/freeze.mts, ADR 0075 amendment), against a temp git repo.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const script = resolve(__dirname, "../scripts/freeze.mts");
const repo = () => {
  const d = mkdtempSync(join(tmpdir(), "freeze-"));
  const g = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: d });
  g("init", "-q");
  const commit = (file: string, msg: string) => { mkdirSync(join(d, file, ".."), { recursive: true }); writeFileSync(join(d, file), msg + Math.random()); g("add", "-A"); g("commit", "-qm", msg); };
  const run = (...a: string[]) => spawnSync("node", [script, ...a], { cwd: d, encoding: "utf8" });
  return { commit, g, run, dir: d };
};

describe("freeze guard", () => {
  it("is a no-op before the tag", () => {
    const r = repo(); r.commit("src/renderer/a.ts", "touch renderer");
    const o = r.run(); expect(o.status).toBe(0); expect(o.stdout).toContain("no v2.7.0 tag");
  });
  it("after the tag: refuses frozen changes without ADR + necessity, allows them with both", () => {
    const r = repo(); r.commit("src/renderer/a.ts", "before"); r.g("tag", "v2.7.0");
    r.commit("apps/x.json", "app only"); expect(r.run().status).toBe(0);
    r.commit("src/renderer/a.ts", "no adr"); expect(r.run().status).toBe(1);
    r.commit("bootstrap/m.json", "ADR 0075 but no necessity"); expect(r.run().status).toBe(1);
    const ok = repo(); ok.commit("x.txt", "a"); ok.g("tag", "v2.7.0");
    ok.commit("src/renderer/a.ts", "fix crash\n\nADR 0075\nnecessity: bug"); expect(ok.run().status).toBe(0);
    ok.commit("app.config.ts", "ADR 0075\nnecessity: feature"); expect(ok.run().status).toBe(1);
  });
  it("a mirror-snapshot tag freezes from its Mirror-Of commit, not the unrelated snapshot history", () => {
    const r = repo(); r.commit("src/renderer/a.ts", "old core change"); r.commit("x.txt", "frozen point");
    const sha = r.g("rev-parse", "HEAD").toString().trim();
    r.g("checkout", "-q", "--orphan", "mirror"); r.commit("x.txt", `Snapshot\n\nMirror-Of: ${sha}`); r.g("tag", "v2.7.0"); r.g("checkout", "-q", "master");
    expect(r.run().status).toBe(0);
    r.commit("src/renderer/a.ts", "new core change"); expect(r.run().status).toBe(1);
  });
  it("an owner core-allow entry for the commit's lane covers it; uncovered paths or lanes still fail (ADR 0094)", () => {
    const r = repo(); r.commit("x.txt", "a"); r.g("tag", "v2.7.0");
    r.commit("docs/decisions/core-allow.yaml", "ALLOW seed");
    const yaml = (lane: string, p: string, by = "owner") => `version: 1\nbudget: {src: 1}\nentries:\n  - {lane: ${lane}, status: merged, paths: ["${p}"], maxNet: 0, reason: better-in-core, approvedBy: ${by}, date: "2026-12-19"}\n`;
    const set = (y: string) => writeFileSync(join(r.dir, "docs/decisions/core-allow.yaml"), y);
    set(yaml("LANEA", "src/renderer/**")); r.g("add", "-A"); r.g("commit", "-qm", "ALLOW entry");
    r.commit("src/renderer/a.ts", "LANEA: covered"); { const o = r.run("HEAD~1..HEAD"); expect(o.stderr).toBe(""); expect(o.status).toBe(0); }
    r.commit("src/renderer/b.ts", "LANEB: no entry for this lane"); expect(r.run("HEAD~1..HEAD").status).toBe(1);
    r.commit("app.config.ts", "LANEA: path outside entry"); expect(r.run("HEAD~1..HEAD").status).toBe(1);
  });
});
