// APPS1: dead-app graph and duplicate-fold candidates over apps/*.utopia.json, computed (no app is changed).
// dead = an app id no other file in apps/, templates/, src, packages (not *.gen.ts) mentions; dup = same data-model keys + action names.
// Usage: node scripts/app-graph.mjs [--json]. Output: one line per group, so FOLD1 reads it as its worklist.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const skip = new Set(["node_modules", ".git", "test", "eval", "docs"]);
const walk = (d, out = []) => {
  for (const f of readdirSync(d)) {
    if (skip.has(f) || f.endsWith(".gen.ts")) continue;
    const p = join(d, f);
    statSync(p).isDirectory() ? walk(p, out) : /\.(json|ts|tsx|mts|mjs|md|yaml)$/.test(f) && out.push(p);
  }
  return out;
};
const apps = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => ({ file: `apps/${f}`, pkg: JSON.parse(readFileSync(`apps/${f}`, "utf8")) }));
const corpus = ["apps", "templates", "src", "packages"].flatMap((d) => { try { return walk(d); } catch { return []; } })
  .map((p) => ({ p, s: readFileSync(p, "utf8") }));

const lists = (pkg) => (pkg.messages ?? []).flatMap((m) => Object.keys(m.createSurface?.dataModel ?? {})).sort();
const shape = (pkg) => JSON.stringify([lists(pkg), Object.keys(pkg.utopia?.actions ?? {}).sort()]);

// Each file is scanned once for the ids it names as a string literal or as a `<id>.utopia` file; an app nobody else names is dead.
const named = new Map();
for (const { p, s } of corpus)
  for (const m of s.matchAll(/"([a-z0-9][a-z0-9-]*)"|([a-z0-9][a-z0-9-]*)\.utopia/g)) {
    const id = m[1] ?? m[2];
    (named.get(id) ?? named.set(id, new Set()).get(id)).add(p);
  }
const dead = apps.filter(({ file, pkg }) => ![...(named.get(pkg.utopia.id) ?? [])].some((p) => p !== file)).map((a) => a.pkg.utopia.id);

const groups = new Map();
for (const { pkg } of apps) { const k = shape(pkg); if (JSON.parse(k)[0].length && JSON.parse(k)[1].length) groups.set(k, [...(groups.get(k) ?? []), pkg.utopia.id]); }
const dups = [...groups.values()].filter((g) => g.length > 1);

if (process.argv.includes("--json")) console.log(JSON.stringify({ apps: apps.length, dead, dups }, null, 1));
else {
  console.log(`apps ${apps.length}, dead ${dead.length}, duplicate groups ${dups.length}`);
  for (const id of dead) console.log(`dead ${id}`);
  for (const g of dups) console.log(`dup ${g.join(" ")}`);
}
