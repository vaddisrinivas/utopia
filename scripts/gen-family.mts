// gen:family: one spec in, one app out, through the generators that already exist (no new generator).
//   Usage: tsx scripts/gen-family.mts <spec>
//   Input : catalog/variants/<family>/<id>.json  -> scripts/families.mts --generate --only=<id>   (family template + variant)
//           any other *.json / *.jsonl spec file  -> scripts/forge.mts <file>                      (a single JSON object is wrapped as one jsonl line)
//   Output: apps/<id>.utopia.json (and presets for forge variants); exit code is the underlying script's.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export type Plan = { script: "families.mts" | "forge.mts"; args: string[]; wrap?: string };

/** Which existing generator makes this spec, and with what arguments. Pure. */
export const plan = (spec: string, text: string): Plan => {
  const m = /(?:^|\/)catalog\/variants\/([^/]+)\/([^/]+)\.json$/.exec(spec);
  if (m) return { script: "families.mts", args: ["--generate", `--only=${m[2]}`] };
  if (spec.endsWith(".jsonl")) return { script: "forge.mts", args: [spec] };
  const one = JSON.parse(text);
  if (Array.isArray(one) || typeof one !== "object" || !one) throw new Error(`${spec}: a spec is one JSON object (or a .jsonl file of them)`);
  return { script: "forge.mts", args: [], wrap: JSON.stringify(one) };
};

export function main(spec: string, root = process.cwd()): number {
  const p = plan(spec, readFileSync(resolve(root, spec), "utf8")); let tmp = "";
  try {
    const args = p.wrap ? [join(tmp = mkdtempSync(join(tmpdir(), "gen-family-")), `${basename(spec, ".json")}.jsonl`)] : p.args;
    if (p.wrap) writeFileSync(args[0], `${p.wrap}\n`);
    return spawnSync(join(root, "node_modules/.bin/tsx"), [join(dirname(new URL(import.meta.url).pathname), p.script), ...args], { cwd: root, stdio: "inherit" }).status ?? 1;
  } finally { if (tmp) rmSync(tmp, { recursive: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const spec = process.argv[2];
  if (!spec) { console.error("usage: tsx scripts/gen-family.mts <spec.json|spec.jsonl|catalog/variants/<family>/<id>.json>"); process.exit(2); }
  process.exit(main(spec));
}
