// Moves repeated item templates to the one collection pattern (ADR 0040): `npx tsx scripts/collection-migrate.mts [--write] [files…]` (default: apps/**/*.utopia.json).
// A List whose template (`children: {componentId, path}`) is one item made of texts read from the item, an optional icon, and buttons that run an event
// becomes `List` with `item` (title, sub, icon, meta), `primary` (the first button that isn't borderless) and `actions` (the others). Anything else is left alone and
// reported with the reason. Deterministic: the same input always gives the same output; the file keeps its style (scripts/spec-migrate.mts's writer).
import { readFileSync, writeFileSync } from "node:fs";
import { globSync } from "node:fs";
import compact from "json-stringify-pretty-compact";
import { execFileSync } from "node:child_process";
import { apply, diff, type Preset } from "../packages/runtime/presets";

import { arrays, convert, type C } from "../packages/forge/collection";
const ref = process.env.BASE_REF ?? "HEAD"; // the commit whose presets and bases are the "before" (the pre-migration catalog when re-running)
const write = process.argv.includes("--write"), files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const list = files.length ? files : globSync("apps/**/*.utopia.json");
const report: string[] = [];
let moved = 0, changed = 0;
for (const file of list.sort()) {
  const text = readFileSync(file, "utf8"), app = JSON.parse(text) as unknown;
  const n = arrays(app).reduce((m, comps) => m + convert(comps, report, file), 0);
  if (!n) continue;
  moved += n; changed++;
  if (write) {
    const end = text.endsWith("\n") ? "\n" : "", indent = /^\{\n( +)/.exec(text)?.[1].length;
    writeFileSync(file, (!text.trimEnd().includes("\n") ? JSON.stringify(app) : indent && text.trimEnd() === JSON.stringify(JSON.parse(text), null, indent) ? JSON.stringify(app, null, indent) : compact(app, { maxLength: 160 })) + end); // keeps the file's style: one line, indented, or compact
  }
}
// Presets patch their base by position: expand each against its base as it was (BASE_REF, default HEAD), move its lists the same way, and write the patch against the new base.
const swapped = <T,>(v: T, swap: [string, string][]): T => swap.length ? (JSON.parse(JSON.stringify(v), (_, x) => (typeof x === "string" ? swap.reduce((t, [a, b]) => t.split(a).join(b), x) : x)) as T) : v;
let presets = 0;
for (const file of files.length ? [] : globSync("apps/presets/*.preset.json").sort()) {
  let preset: Preset, was: string; // both as committed: a second run starts from the same place, so it gives the same result
  try { preset = JSON.parse(execFileSync("git", ["show", `${ref}:${file}`], { encoding: "utf8" })) as Preset; was = execFileSync("git", ["show", `${ref}:apps/${preset.extends}.utopia.json`], { encoding: "utf8" }); } catch { continue; }
  const baseFile = `apps/${preset.extends}.utopia.json`;
  const now = readFileSync(baseFile, "utf8");
  if (was === now) continue; // its base didn't change
  const app = apply(swapped(JSON.parse(was), preset.swap ?? []), preset.patch);
  arrays(app).forEach((comps) => convert(comps, [], file));
  const next: Preset = { ...preset, patch: diff(swapped(JSON.parse(now), preset.swap ?? []), app) as Preset["patch"] };
  if (JSON.stringify(apply(swapped(JSON.parse(now), preset.swap ?? []), next.patch)) !== JSON.stringify(app)) { report.push(`skip ${file}: the new patch doesn't rebuild the app`); continue; }
  presets++;
  if (write) writeFileSync(file, JSON.stringify(next) + (readFileSync(file, "utf8").endsWith("\n") ? "\n" : ""));
}
if (presets) report.push(`${presets} preset(s) rewritten against their new base`);
console.log(report.join("\n"));
console.log(`\n${moved} list(s) moved in ${changed} file(s)${write ? "" : " (dry run: --write to save)"}; ${report.filter((r) => r.startsWith("skip")).length} skipped`);
