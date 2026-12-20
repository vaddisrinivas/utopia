// @vitest-environment jsdom
// The engine behind eval/agentic/validate.mts, run under vitest because the headless render uses the app's own renderer. Input env AGE_FILE, AGE_VARIANT (1|2), AGE_TARGET (app id, optional), AGE_OUT (json path).
import { readFileSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup } from "@testing-library/react";
import { staticScore, structural, PROMPTS } from "../packages/ai/appEval";
import { specSchema, toVariant } from "../packages/ai/specfirst";
import { compose } from "../packages/ai/family";
import { diagnose } from "../packages/ai/diagnose";
import { autofix } from "../packages/ai/autofix";
import { explainSpec } from "../packages/ai/specmsg";
import { extractJson } from "../packages/ai/prompt";
import { loadTypes } from "../packages/runtime/typefns";
import { upgrade } from "../packages/runtime/package";
import { similarity } from "../eval/reference/score";
import { fakeDevice } from "./fakeDevice";
import { dom } from "./support/evalDom";

afterEach(cleanup);
const e = process.env;
describe("agentic validate", () => {
  it.runIf(!!e.AGE_FILE)("checks, renders and plays one app", async () => {
    await loadTypes();
    const out: Record<string, unknown> = { variant: Number(e.AGE_VARIANT ?? 1) };
    let pkg: unknown;
    try {
      const raw = extractJson(readFileSync(e.AGE_FILE!, "utf8"));
      if (out.variant === 2) { const plain = explainSpec(raw); if (plain.length) throw new Error(plain.join(" ")); const fixed = autofix(compose(toVariant(specSchema().parse(raw)))); pkg = fixed.pkg; out.fixes = fixed.fixes; } else pkg = upgrade(raw); // spec 2 or the runtime shape
    } catch (x) { out.stage = "read"; const z = (x as { issues?: { path: PropertyKey[]; message: string }[] }).issues; out.problems = [z ? z.slice(0, 4).map((i) => `${i.path.join(".") || "(top)"}: ${i.message}`.slice(0, 200)).join("; ") : (x as Error).message.slice(0, 400)]; }
    if (pkg) {
      const st = await staticScore(pkg, fakeDevice([], [], {}, []));
      Object.assign(out, { valid: st.valid, problems: st.problems, warnings: st.warnings, add: st.add, edit: st.edit, run: st.run, notes: st.notes });
      if (st.valid) out.hints = diagnose(upgrade(pkg) as never);
      if (st.valid && st.runs === "pass") { const bad = await dom(pkg as never); out.renders = !bad; if (bad) out.render = bad; }
      if (e.AGE_PROMPT && st.valid) { const fs = ((e.AGE_PROMPTS && !e.AGE_PROMPTS.endsWith("tier7.json") ? (JSON.parse(readFileSync(e.AGE_PROMPTS, "utf8")).prompts as typeof PROMPTS) : PROMPTS).find((p) => p.id === e.AGE_PROMPT)?.features ?? []).map((f) => [f.id, structural(upgrade(pkg) as never, f)] as const).filter(([, m]) => m !== undefined); out.coverage = fs.filter(([, m]) => m).length / Math.max(1, fs.length); out.unmet = fs.filter(([, m]) => !m).map(([i]) => i); } // checklist items a judge decides (fit) are not scored here
      if (e.AGE_TARGET && st.valid) { const t = JSON.parse(readFileSync(`apps/${e.AGE_TARGET}.utopia.json`, "utf8")); out.score = similarity(upgrade(t), pkg).score; }
    }
    writeFileSync(e.AGE_OUT!, JSON.stringify(out));
    expect(true).toBe(true);
  }, 120000);
});
