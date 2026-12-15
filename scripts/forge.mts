// Spec → Utopia package compiler. `tsx scripts/forge.mts specs/*.jsonl` writes apps/<id>.utopia.json.
// A spec is a compact app idea (fields + seed rows); forge lays it out as plain A2UI with the Utopia catalog.
// --rebuild: re-forge existing apps after forge changes, but only those still exactly as forge made them (`--was` drops what the change added, to compare).
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { check, initialData, lint, type UtopiaPackage } from "../packages/runtime/package";
import { forge, variantsOf, type Spec } from "../packages/forge/forge";
import { forgePlay, playVariants, type PlaySpec } from "../packages/forge/play";
import { v1to2, v2to1 } from "../packages/spec/src/v1to2";
import { schemaUrl } from "../src/brand";


/** --rebuild: give apps forged before a forge change what it now adds, without re-forging them (many were edited or improved since):
 * the widget and shares, each only if the app has none and the data it names is there, and only if the app stays valid and lint-clean. */
if (process.argv[1]?.endsWith("forge.mts") && process.argv.includes("--rebuild")) {
  let added = 0, had = 0, skipped = 0;
  for (const file of process.argv.slice(2).filter((a) => a !== "--rebuild"))
    for (const line of readFileSync(file, "utf8").split("\n").filter((l) => l.trim())) {
      const spec: Spec = JSON.parse(line), path = `apps/${spec.id}.utopia.json`;
      if (!existsSync(path)) continue;
      const app = v2to1(JSON.parse(readFileSync(path, "utf8"))) as unknown as UtopiaPackage, made = forge(spec, file.includes("clones-")) as unknown as UtopiaPackage;
      const u = { ...app.utopia }, computed = (u.computed ?? {}) as Record<string, unknown>, data = initialData(app);
      if (!u.widget?.length && made.utopia.widget?.every((w) => w.value in computed && (!w.of || w.of in computed))) u.widget = made.utopia.widget;
      if (!u.shares?.length && made.utopia.shares?.every((k) => Array.isArray(data[k]))) u.shares = made.utopia.shares;
      if (u.widget === app.utopia.widget && u.shares === app.utopia.shares) { had++; continue; }
      const next = { ...app, utopia: u };
      if (check(next, false, true).length || lint(next).length > lint(app).length) { skipped++; console.error(`✗ ${spec.id}: ${[...check(next, false, true), ...lint(next)][0]}`); continue; }
      writeFileSync(path, JSON.stringify({ $schema: schemaUrl(), ...v1to2(next as never) }));
      added++;
    }
  console.log(`added to ${added} apps · ${had} had them or lack the data · ${skipped} would break`);
} else if (process.argv[1]?.endsWith("forge.mts")) {
  let ok = 0;
  const seen = new Set<string>(readFileSync("specs/improved.txt", "utf8").split("\n").filter(Boolean)); // AI-improved: don't overwrite
  const committed = new Set(execSync("git ls-files apps", { encoding: "utf8" }).split("\n").map((f) => f.replace(/^apps\/|\.utopia\.json$/g, "")));
  for (const file of process.argv.slice(2))
    for (const line of readFileSync(file, "utf8").split("\n").filter((l) => l.trim())) {
      let spec: Spec;
      try {
        spec = JSON.parse(line);
      } catch {
        console.error(`✗ bad JSON in ${file}: ${line.slice(0, 60)}`);
        continue;
      }
      const kit = file.includes("clones-");
      if (kit && committed.has(spec.id)) { console.error(`✗ ${spec.id}: id taken by an existing app`); continue; }
      if (seen.has(spec.id) || ["food", "habits"].includes(spec.id)) continue;
      seen.add(spec.id);
      try {
        const pkg = "play" in spec ? forgePlay(spec as unknown as PlaySpec) : forge(spec, kit);
        const problems = [...check(pkg, false, true), ...lint(pkg as unknown as UtopiaPackage).filter((w) => /^(lists|accepts) /.test(w))]; // a seed that doesn't fit its own fields ("2026-12-010"), or an accepts naming a field it lacks, is the spec's bug
        if (problems.length) throw new Error(problems.slice(0, 3).join("; "));
        writeFileSync(`apps/${spec.id}.utopia.json`, JSON.stringify({ $schema: schemaUrl(), ...v1to2(pkg as never) }));
        for (const [id, preset] of Object.entries("play" in spec ? playVariants(spec as unknown as PlaySpec) : variantsOf(spec, kit))) writeFileSync(`apps/presets/${id}.preset.json`, JSON.stringify(preset)); // its other ways, as presets of it
        ok++;
      } catch (e) {
        console.error(`✗ ${spec.id}: ${(e as Error).message}`);
      }
    }
  console.log(`forged ${ok} apps`);
}
