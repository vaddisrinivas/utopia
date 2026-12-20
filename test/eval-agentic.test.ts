// Agentic eval: the sandbox holds only the listed files; the validator words and exit codes.
import { existsSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FILES, instruction, listed, makeSandbox, target } from "../eval/agentic/sandbox";
import { verdict } from "../eval/agentic/verdict";

const src = { skill: "skill", requirements: "req", schema: "{}", validateScript: "#!/bin/sh\nexit 0\n" };
describe("agentic sandbox", () => {
  it("variant 1 holds exactly SKILL.md, requirements.md and validate", () => {
    const d = makeSandbox(src, 1); try { expect(listed(d)).toEqual(["SKILL.md", "requirements.md", "validate"]); } finally { rmSync(d, { recursive: true }); }
  });
  it("variant 2 adds the schema and nothing else; validate is executable", () => {
    const d = makeSandbox(src, 2); try { expect(listed(d)).toEqual(["SKILL.md", "requirements.md", "spec.schema.json", "validate"]); expect(spawnSync(join(d, "validate")).status).toBe(0); } finally { rmSync(d, { recursive: true }); }
  });
  it("the file list is data and the instruction names the right target", () => {
    expect(FILES.map((f) => f.name)).toContain("validate"); expect(instruction(2)).toContain(target(2)); expect(instruction(1)).not.toContain("spec.schema");
  });
});
describe("validator verdict and exit code", () => {
  it("passes a clean result", () => expect(verdict({ variant: 1, valid: true, renders: true, add: "pass", edit: "pass", run: "pass" }).ok).toBe(true));
  it("fails with plain words on invalid, failed step, unopened screen", () => {
    expect(verdict({ variant: 1, valid: false, problems: ["x"] })).toMatchObject({ ok: false, text: expect.stringContaining("invalid: x") });
    expect(verdict({ variant: 1, valid: true, add: "fail" }).text).toContain('"add" step failed');
    expect(verdict({ variant: 1, valid: true, renders: false, render: "screen a is empty" }).ok).toBe(false);
  });
  it("a notes-only result still passes; an unreadable spec fails", () => {
    expect(verdict({ variant: 2, valid: true, add: "pass", notes: ["n"] }).ok).toBe(true);
    expect(verdict({ variant: 2, stage: "read", problems: ["bad"] }).text).toContain("spec.schema.json");
  });
  it("./validate exits 1 for a missing file and 1 for broken JSON", () => {
    const d = mkdtempSync(join(tmpdir(), "age-t-")), v = "eval/agentic/validate.mts";
    try {
      expect(spawnSync("npx", ["tsx", v, join(d, "nope.json")], { encoding: "utf8" })).toMatchObject({ status: 1 });
      writeFileSync(join(d, "app.utopia.json"), "{not json");
      const r = spawnSync("npx", ["tsx", v, join(d, "app.utopia.json")], { encoding: "utf8" });
      expect(r.status).toBe(1); expect(r.stdout).toContain("FAIL");
    } finally { rmSync(d, { recursive: true }); }
    expect(existsSync(v) && readFileSync(v, "utf8").length > 0).toBe(true);
  }, 120000);
});
describe("validator hints and codes", () => {
  it("lists hints after a pass and turns play notes into coded one-line fixes", () => {
    const v = verdict({ variant: 1, valid: true, renders: true, add: "pass", edit: "pass", run: "pass", notes: ["save ran but changed no data (the list is at /items: an add, patch or set should write there)", "go: scripts aren't available here: this Utopia has no sandbox"], hints: [{ code: "D-relation", fix: "link them" }] });
    expect(v.ok).toBe(true);
    expect(v.text).toMatch(/\[D-nodata\] action "save".*\/items/);
    expect(v.text).toContain("[D-noscript]");
    expect(v.text).toContain("- [D-relation] link them");
  });
});
