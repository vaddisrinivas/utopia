import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runLangs } from "../eval/langs/run";
import { LANGUAGES } from "../src/shell/strings/tables";
import { PromptFile, file, langGaps, langMarkdown, langOf, langPrompts, langRows } from "../eval/langs/langs";
import type { Run } from "../packages/ai/appEval";

const run = (prompt: string, pass: boolean, coverage = pass ? 1 : 0.4): Run => ({ prompt, tier: 1, mode: "guided", ok: true, calls: 1, repairs: 0, ms: 1, inTok: 0, outTok: 0, usd: 0, verdicts: [], coverage, pass });

describe("eval langs", () => {
  it("has prompts for every built-in language, same count as base", () => {
    expect(Object.keys(file.prompts).sort()).toEqual(Object.keys(LANGUAGES).sort());
    expect(langPrompts()).toHaveLength(Object.keys(LANGUAGES).length * file.base.length);
  });
  it("rejects a language with a missing prompt", () => {
    expect(PromptFile.safeParse({ version: 1, base: ["a", "b"], prompts: { xx: ["only one"] } }).success).toBe(false);
  });
  it("keeps the base checklist and tags the id with the language", () => {
    const p = langPrompts(["de"])[0];
    expect(langOf(p.id)).toBe("de");
    expect(p.features.length).toBeGreaterThan(0);
  });
  it("lists a language far under English as a gap", () => {
    const rows = langRows([run("a@en", true), run("b@en", true), run("a@ta", false), run("b@ta", true), run("a@de", true), run("b@de", true)]);
    expect(rows.find((r) => r.lang === "ta")).toMatchObject({ runs: 2, passed: 1, successRate: 0.5 });
    expect(langGaps(rows).map((r) => r.lang)).toEqual(["ta"]);
    expect(langMarkdown(rows)).toContain("Gaps (more than 10 points under English): ta");
  });
});

describe("eval-langs run", () => {
  it("dry run writes a table with all 15 languages", async () => {
    const out = mkdtempSync(join(tmpdir(), "langs-")), { md, dir } = await runLangs({ model: "mock", provider: "auto", mode: "guided", attempts: 2, out, dry: true });
    const j = JSON.parse(readFileSync(join(dir, "langs.json"), "utf8"));
    expect(j.rows).toHaveLength(Object.keys(LANGUAGES).length);
    expect(md).toContain("| te |");
    rmSync(out, { recursive: true });
  });
  // scripts/eval-langs.mts sets EVAL_LANGS_ARGS for a real run
  it.runIf(process.env.EVAL_LANGS_ARGS)("real run", async () => { console.log((await runLangs(JSON.parse(process.env.EVAL_LANGS_ARGS!))).md); }, 3_600_000);
});
