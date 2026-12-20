// The agentic eval sandbox: a temp dir holding ONLY the files listed in FILES (data, not code), nothing else from the repo.
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type Variant = 1 | 2; // 1: the agent writes app.utopia.json; 2: it writes app.spec.json (checked against spec.schema.json, compiled by ./validate)
export type SandboxFile = { name: string; mode?: number; for?: Variant[] };
export const FILES: SandboxFile[] = [{ name: "SKILL.md" }, { name: "requirements.md" }, { name: "spec.schema.json", for: [2] }, { name: "validate", mode: 0o755 }];
export const target = (v: Variant) => (v === 1 ? "app.utopia.json" : "app.spec.json");

export const instruction = (v: Variant) => `Read SKILL.md and requirements.md. Make the app in ${target(v)}${v === 2 ? " (a spec that follows spec.schema.json; ./validate compiles it into the app)" : ""}. You are done when ./validate passes and the app meets requirements.md. Loop: write the whole app, run ./validate ${target(v)}, read every line it prints, fix each failure and each [D-...] hint that applies to requirements.md, then run it again; stop only when it passes and no hint applies. The end of SKILL.md (Recipes) has verified examples for relations, rules, states, totals, reminders and games.`;

export type Sources = { skill: string; requirements: string; schema?: string; validateScript: string };
/** A fresh dir under os.tmpdir() with exactly the files for this variant. */
export function makeSandbox(src: Sources, v: Variant, root = tmpdir()): string {
  const dir = mkdtempSync(join(root, "utopia-agentic-")), body: Record<string, string> = { "SKILL.md": src.skill, "requirements.md": src.requirements, "spec.schema.json": src.schema ?? "", validate: src.validateScript };
  for (const f of FILES) if (!f.for || f.for.includes(v)) { writeFileSync(join(dir, f.name), body[f.name]); if (f.mode) chmodSync(join(dir, f.name), f.mode); }
  return dir;
}
export const listed = (dir: string) => readdirSync(dir).sort();
export const read = (p: string) => readFileSync(p, "utf8");
export const ensure = (p: string) => mkdirSync(p, { recursive: true });
