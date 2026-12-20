// The compact reference for the reference eval: ops, permissions, field types and components generated from packages/spec/language.yaml and the spec's own lists
// (not the 64 KB skill), plus two short real apps. SYSTEM (packages/ai/prompt.ts) already teaches the file shape; this adds the vocabulary.
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { FIELD_TYPES, KIT_COMPONENTS, PERMISSIONS, UTOPIA_COMPONENTS } from "../../packages/runtime/package";

type Op = { doc?: string; props?: Record<string, unknown> };
export function compactReference(examples: string[] = [], yamlPath = "packages/spec/language.yaml"): string {
  const ops = (parse(readFileSync(yamlPath, "utf8")) as { ops: Record<string, Op> }).ops;
  const line = ([n, o]: [string, Op]) => `- ${n}${Object.keys(o.props ?? {}).length ? ` (+ ${Object.keys(o.props!).join(", ")})` : ""}: ${(o.doc ?? "").replace(/\s+/g, " ").slice(0, 140)}`;
  return [
    "# Vocabulary", "## Action ops (each step is an object whose first key is the op)", ...Object.entries(ops).map(line),
    `## Permissions (utopia.permissions, only those an op uses)\n${PERMISSIONS.join(", ")}`, `## List field types\n${FIELD_TYPES.join(", ")}`,
    `## Components\n${[...UTOPIA_COMPONENTS, ...KIT_COMPONENTS].join(", ")}`,
    ...examples.map((f, i) => `## Example ${i + 1}: ${f}\n${JSON.stringify(JSON.parse(readFileSync(f, "utf8")))}`),
  ].join("\n");
}
