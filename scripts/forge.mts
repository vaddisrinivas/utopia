// Spec → Utopia package compiler. `tsx scripts/forge.mts specs/<file>.jsonl` writes apps/<id>.utopia.json for each new id. An app that is already committed is never
// written over: its source is specs/apps or catalog/variants by then (scripts/spec-build.mts, scripts/families.mts).
// A spec is a compact app idea (fields + seed rows); forge lays it out as plain A2UI with the Utopia catalog.
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { check, lint, type UtopiaPackage } from "@utopia/runtime/package";
import { forge, variantsOf, type Spec } from "@utopia/ai/forge";
import { v1to2 } from "@utopia/spec/src/v1to2";
import { schemaUrl } from "@utopia/util/brand";

let ok = 0;
const taken = new Set(execSync("git ls-files apps", { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").map((f) => f.replace(/^apps\/(presets\/)?|\.(utopia|preset)\.json$/g, "")));
for (const file of process.argv.slice(2))
  for (const line of readFileSync(file, "utf8").split("\n").filter((l) => l.trim())) {
    let id = line.slice(0, 60);
    try {
      const spec = JSON.parse(line) as Spec, kit = file.includes("clones-");
      id = spec.id;
      if (taken.has(id)) throw new Error("id taken by an existing app");
      taken.add(id);
      const pkg = forge(spec, kit);
      const problems = [...check(pkg, false, true), ...lint(pkg as unknown as UtopiaPackage).filter((w) => /^(lists|accepts) /.test(w))]; // a seed that doesn't fit its own fields ("2026-12-010"), or an accepts naming a field it lacks, is the spec's bug
      if (problems.length) throw new Error(problems.slice(0, 3).join("; "));
      writeFileSync(`apps/${id}.utopia.json`, JSON.stringify({ $schema: schemaUrl(), ...v1to2(pkg as never) }));
      for (const [v, preset] of Object.entries(variantsOf(spec, kit))) writeFileSync(`apps/presets/${v}.preset.json`, JSON.stringify(preset)); // its other ways, as presets of it
      ok++;
    } catch (e) {
      console.error(`✗ ${id}: ${(e as Error).message}`);
    }
  }
console.log(`forged ${ok} apps`);
