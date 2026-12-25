// @no-shell
// The core guard (scripts/core-guard.mts, ADR 0059): what counts as core, and which text links an ADR.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { accepted, isCore, linked } from "../scripts/core-guard.mts";

describe("core guard", () => {
  it("knows core from the rest", () => {
    expect(["src/renderer/Surface.tsx", "src/a2ui/processor.ts", "src/app/_layout.tsx", "packages/native/registry.ts", "packages/util/brand.ts"].map(isCore)).toEqual([true, true, true, true, true]);
    expect(["src/shell/NavSlot.tsx", "packages/runtime/runtime.ts", "apps/system/nav.utopia.json", "packages/native/device.ts", "test/layout.test.tsx"].map(isCore)).toEqual([false, false, false, false, false]);
  });
  it("reads the ADRs a text links", () => {
    expect(linked("fix the thing (ADR 0036) and adr-0059; see docs/decisions/0053-x.md; ADR 12 is nothing")).toEqual(["0036", "0059", "0053"]);
    expect(linked("size budget follows ADRs 0060, 0061 and 0063")).toEqual(["0060", "0061", "0063"]); // a plural list links each one
  });
  it("finds the Accepted ones", () => {
    expect(accepted().has("0036")).toBe(true);
    expect(accepted().has("9999")).toBe(false);
  });
});

/** A throwaway repository: `commit` returns the hash, `red` runs the guard over the last `n` commits and returns what it refuses. */
const repo = () => {
  const dir = mkdtempSync(join(tmpdir(), "guard-"));
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_GLOBAL: "/dev/null", GIT_DIR: undefined, GIT_WORK_TREE: undefined };
  const git = (...a: string[]) => execFileSync("git", a, { cwd: dir, env, encoding: "utf8" }).trim();
  const commit = (files: Record<string, string>, message: string) => {
    for (const [file, text] of Object.entries(files)) { mkdirSync(join(dir, file, ".."), { recursive: true }); writeFileSync(join(dir, file), text); git("add", file); }
    git("commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  const red = (n: number, body = "") => spawnSync("node", [resolve("scripts/core-guard.mts"), `HEAD~${n}..HEAD`], { cwd: dir, env: { ...env, PR_BODY: body }, encoding: "utf8" }).stderr;
  git("init", "-q");
  commit({ "docs/decisions/0001-x.md": "- Status: Accepted\n" }, "record");
  return { commit, red };
};
const record = (status: string, text: string) => ({ "docs/decisions/0002-y.md": `- Status: ${status}\n\n${text}\n` });

describe("core guard on a range", () => {
  it("holds every commit that changes core to a record named in its own message", () => {
    const { commit, red } = repo();
    commit({ "packages/core/a.ts": "1" }, "named: ADR 0001");
    commit({ "packages/core/b.ts": "1" }, "not named");
    const said = red(2, "all under ADR 0001");
    expect(said).toContain("not named");
    expect(said).not.toContain("named: ADR");
  });
  it("takes an Accepted record that names the commit's own hash, and only that commit", () => {
    const { commit, red } = repo();
    const one = commit({ "packages/core/a.ts": "1" }, "first change");
    commit({ "packages/core/b.ts": "1" }, "second change");
    commit(record("Accepted", `This covers \`${one.slice(0, 9)}\`.`), "the record");
    const said = red(3);
    expect(said).not.toContain("first change");
    expect(said).toContain("second change");
  });
  it.each([
    ["a Proposed record", "Proposed", (h: string) => `covers ${h}`],
    ["a prefix that is too short", "Accepted", (h: string) => `covers ${h.slice(0, 8)}`],
    ["a hash inside a longer word", "Accepted", (h: string) => `covers x${h.slice(0, 9)} and ${h.slice(0, 9)}zz and id_${h.slice(0, 12)}`],
    ["digits that stop matching the commit", "Accepted", (h: string) => `covers ${h.slice(0, 12)}${h[12] === "0" ? "1" : "0"}`],
  ])("does not count %s", (_, status, text) => {
    const { commit, red } = repo();
    const one = commit({ "packages/core/a.ts": "1" }, "first change");
    commit(record(status, text(one)), "the record");
    expect(red(2)).toContain("first change");
  });
  it("does not count a hash that is only in the pull request's text", () => {
    const { commit, red } = repo();
    const one = commit({ "packages/core/a.ts": "1" }, "first change");
    expect(red(1, `ADR 0001 ${one}`)).toContain("first change");
  });
  it("does not let a commit be covered by a record it changes itself", () => {
    const { commit, red } = repo();
    const one = commit({ "packages/core/a.ts": "1", ...record("Accepted", "a draft") }, "change with its record");
    commit(record("Accepted", `covers ${one}`), "name it afterwards");
    expect(red(2)).toContain("change with its record");
  });
});
