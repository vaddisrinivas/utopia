#!/usr/bin/env -S npx tsx
// Check app files the way Utopia does: utopia-check [--strict] <file|dir>…  (--strict adds style rules most apps would fail, like repeated row labels)
// Tools: --format [--write]   canonical key order (stable output)    --rename action:old=new | component:old=new | field:list.old=new [--write]   (dry run prints the changed lines)
//        --graph              dataflow edges                         --why /path   what produces that value  (npm run check-app -- apps/water.utopia.json)
// Files are spec 2 (`"spec": "2"`, packages/spec/v2/): checked against the v2 parts and as the app they compile to. A spec 1 file is refused. The refactor tools (--format, --rename, --graph, --why) read and write spec 2.
// A dir is searched for *.utopia.json. Errors are check() (install refuses the file); warnings are lint() and the v2 schema
// (packages/spec/v2/app.schema.json: it installs, the catalog gate refuses). Exit 1 on any error.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { check, lint, type UtopiaPackage } from "../../../src/utopia/package";
import { canonical, graph, parseRename, rename, whereFrom } from "../src/refactor";
import { majorOf, v1to2, v2to1 } from "../src/v1to2";
import { validatorV2 } from "../src/validate";

let shapeV2: ReturnType<typeof validatorV2> | undefined;
const files = (a: string): string[] => (statSync(a).isDirectory() ? readdirSync(a).sort().flatMap((f) => files(join(a, f))) : [a]);
const sibling = (f: string) => (id: string) => (existsSync(join(dirname(f), `${id}.utopia.json`)) ? (v2to1(JSON.parse(readFileSync(join(dirname(f), `${id}.utopia.json`), "utf8"))) as unknown as UtopiaPackage) : undefined); // for `uses`

const argv = process.argv.slice(2), opt = (k: string) => { const i = argv.indexOf(k); return i < 0 ? undefined : argv.splice(i, k === "--format" || k === "--graph" || k === "--write" || k === "--strict" ? 1 : 2)[1] ?? ""; };
const strict = opt("--strict") !== undefined, write = opt("--write") !== undefined, fmt = opt("--format") !== undefined, showGraph = opt("--graph") !== undefined, ren = opt("--rename"), why = opt("--why");
const given = argv, args = given.filter((a) => existsSync(a));
let failed = given.length !== args.length;
for (const f of args.flatMap((a) => (statSync(a).isDirectory() ? files(a).filter((x) => /\.utopia\.json$/.test(x)) : [a]))) {
  let p: unknown;
  try {
    p = JSON.parse(readFileSync(f, "utf8"));
  } catch (e) {
    console.log(`${f}\n  error: not JSON: ${(e as Error).message}`);
    failed = true;
    continue;
  }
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
  const errors = check(p);
  const warnings = errors.length ? [] : [...lint(v2to1(p as Record<string, unknown>) as unknown as UtopiaPackage, sibling(f), strict), ...(shapeV2 ??= validatorV2())(p)];
  failed ||= errors.length > 0;
  console.log(`${f}: ${errors.length ? `${errors.length} errors` : "ok"}${warnings.length ? `, ${warnings.length} warnings` : ""}`);
  errors.forEach((e) => console.log(`  error: ${e}`));
  warnings.forEach((w) => console.log(`  warning: ${w}`));
}
if (!args.length) console.log("usage: utopia-check <file.utopia.json|dir>…");
process.exit(failed || !args.length ? 1 : 0);
