#!/usr/bin/env -S npx tsx
// Check app files the way Utopia does: utopia-check [--strict] <file|dir>…  (--strict adds style rules most apps would fail, like repeated row labels)
// Tools: --format [--write]   canonical key order (stable output)    --rename action:old=new | component:old=new | field:list.old=new [--write]   (dry run prints the changed lines)
//        --upgrade [--write]  spec 2 -> 3     --deprecations   also warn that spec 2 itself goes away (deprecated fields always warn, with the release they are removed in)
//        --graph              dataflow edges                         --why /path   what produces that value  (npm run check-app -- apps/water.utopia.json)
// Spec 3 files also get their modules and imports checked against *.lib.json beside them. Files are spec 2 (`"spec": "2"`, packages/spec/v2/): checked against the v2 parts and as the app they compile to. A spec 1 file is refused. The refactor tools (--format, --rename, --graph, --why) read and write spec 2.
//        --system             check as one of Utopia's own apps (apps/system, bootstrap/): sys.* natives and /$sys are allowed
// A dir is searched for *.utopia.json and *.utopia.yaml (YAML or short form, ADR 0077; errors say file:line:col and how to fix). Errors are check() (install refuses the file); warnings are lint() and the v2 schema
// (packages/spec/v2/app.schema.json: it installs, the catalog gate refuses). Exit 1 on any error.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { check, lint, type UtopiaPackage } from "@utopia/runtime/package";
import { registerTools } from "@utopia/runtime/toolhost";
import tools from "@utopia/tools/list.json";
registerTools({ apps: () => [], group: () => undefined, run: () => null, info: () => tools }); // so `uses: ["pdf.merge"]` is checked against the real tool ids
import { canonical, graph, parseRename, rename, whereFrom } from "@utopia/spec/src/refactor";
import { majorOf, v1to2, v2to1 } from "@utopia/spec/src/v1to2";
import { validatorV2 } from "@utopia/spec/src/validate";
import { deprecations, v2to3 } from "@utopia/spec/src/deprecated";
import { asLib, moduleProblems, type Lib } from "@utopia/spec/src/modules";
import { loadYaml, whereInYaml } from "../yamlFile";

let shapeV2: ReturnType<typeof validatorV2> | undefined;
const files = (a: string): string[] => (statSync(a).isDirectory() ? readdirSync(a).sort().flatMap((f) => files(join(a, f))) : [a]);
const sibling = (f: string) => (id: string) => (existsSync(join(dirname(f), `${id}.utopia.json`)) ? (v2to1(JSON.parse(readFileSync(join(dirname(f), `${id}.utopia.json`), "utf8"))) as unknown as UtopiaPackage) : undefined); // for `uses`

const argv = process.argv.slice(2), opt = (k: string) => { const i = argv.indexOf(k); return i < 0 ? undefined : argv.splice(i, k === "--format" || k === "--graph" || k === "--write" || k === "--strict" || k === "--upgrade" || k === "--deprecations" || k === "--system" ? 1 : 2)[1] ?? ""; };
const system = opt("--system") !== undefined, upgrade = opt("--upgrade") !== undefined, allDeps = opt("--deprecations") !== undefined, strict = opt("--strict") !== undefined, write = opt("--write") !== undefined, fmt = opt("--format") !== undefined, showGraph = opt("--graph") !== undefined, ren = opt("--rename"), why = opt("--why");
const given = argv, args = given.filter((a) => existsSync(a));
const libsNear = (f: string): Lib[] => readdirSync(dirname(f)).filter((x) => /\.lib\.json$/.test(x)).flatMap((x) => { try { return asLib(JSON.parse(readFileSync(join(dirname(f), x), "utf8"))) ?? []; } catch { return []; } }); // shared libraries: *.lib.json beside the app
let failed = given.length !== args.length;
for (const f of args.flatMap((a) => (statSync(a).isDirectory() ? files(a).filter((x) => /\.utopia\.(json|yaml)$/.test(x)) : [a]))) {
  let p: unknown, loaded: ReturnType<typeof loadYaml> | undefined;
  if (/\.ya?ml$/.test(f)) { // YAML and short form (ADR 0077): errors say file:line and how to fix
    loaded = loadYaml(readFileSync(f, "utf8"));
    if (loaded.problems.length) { console.log(f); loaded.problems.forEach((e) => console.log(`  error: ${f}:${e.line}:${e.col}: ${e.message}`)); failed = true; continue; }
    p = loaded.app;
  } else {
    try {
      p = JSON.parse(readFileSync(f, "utf8"));
    } catch (e) {
      console.log(`${f}\n  error: not JSON: ${(e as Error).message}`);
      failed = true;
      continue;
    }
  }
  const lineOf = (m: string) => { if (!loaded) return ""; const w = whereInYaml(loaded, m); return `${f}:${w.line}:${w.col}: `; };
  if (loaded && write && (fmt || ren || upgrade)) { console.log(`${f}\n  error: --write changes JSON files only; for YAML edit the file (or regenerate it with scripts/to-yaml.mts)`); failed = true; continue; }
  const deprecated = deprecations(p, allDeps);
  if (upgrade) {
    const next = v2to3(p as Record<string, unknown>);
    console.log(`${f}: ${next === p ? "already spec 3" : "spec 2 -> 3"}`);
    if (write && next !== p) writeFileSync(f, (readFileSync(f, "utf8").trimEnd() === JSON.stringify(p) ? JSON.stringify(next) : JSON.stringify(next, null, 1)) + "\n");
    continue;
  }
  // spec 3 adds top-level fields (spec/v3/); the spec 2 part is checked as before, modules and imports against the libraries beside the file
  const v3 = majorOf(p) === "3";
  const mods = v3 ? moduleProblems(p, libsNear(f)) : [];
  if (v3) { const { modules: _m, imports: _i, logic: _l, components: _c, slots: _s, uses: _u, demo: _d, ...rest } = p as Record<string, unknown>; p = { ...rest, spec: "2" }; }
  const v2 = majorOf(p) === "2";
  if (!v2 && (fmt || ren || showGraph || why !== undefined)) { console.log(`${f}\n  error: ${check(p)[0] ?? "not spec 2"}`); failed = true; continue; }
  if (fmt || ren || showGraph || why !== undefined) {
    const before = JSON.stringify(p, null, 1), app = v2to1(p as Record<string, unknown>); // the tools work on what the app compiles to, and write spec 2 back
    if (showGraph) graph(app).forEach((e) => console.log(`${e.from} —${e.how}→ ${e.to}`));
    else if (why !== undefined) console.log(whereFrom(app, why).join("\n") || `${why}: nothing writes it`);
    else {
      let next: unknown = p;
      try { next = v1to2((ren ? rename(app, parseRename(ren)).app : canonical(app)) as Record<string, unknown>); } catch (e) { console.log(`${f}\n  error: ${(e as Error).message}`); failed = true; continue; }
      const after = JSON.stringify(next, null, 1), was = before.split("\n"), now = after.split("\n");
      const diff = now.flatMap((l, i) => (l === was[i] ? [] : [`${i + 1}: ${was[i]?.trim() ?? ""}  →  ${l.trim()}`]));
      console.log(`${f}: ${diff.length ? `${diff.length} lines change` : "no change"}`);
      if (!write) diff.slice(0, 40).forEach((d) => console.log(`  ${d}`));
      else if (diff.length) writeFileSync(f, (readFileSync(f, "utf8").trimEnd() === JSON.stringify(p) ? JSON.stringify(next) : after) + "\n"); // in the style it was read: compact or one-space indent
    }
    continue;
  }
  const errors = [...check(p, system), ...mods];
  const warnings = errors.length ? [] : [...lint(v2to1(p as Record<string, unknown>) as unknown as UtopiaPackage, sibling(f), strict), ...(shapeV2 ??= validatorV2())(p)];
  failed ||= errors.length > 0;
  console.log(`${f}: ${errors.length ? `${errors.length} errors` : "ok"}${warnings.length ? `, ${warnings.length} warnings` : ""}`);
  errors.forEach((e) => console.log(`  error: ${lineOf(e)}${e}`));
  deprecated.forEach((d) => console.log(`  warning: ${d}`));
  warnings.forEach((w) => console.log(`  warning: ${lineOf(String(w))}${w}`));
}
if (!args.length) console.log("usage: utopia-check <file.utopia.json|file.utopia.yaml|dir>…");
process.exit(failed || !args.length ? 1 : 0);
