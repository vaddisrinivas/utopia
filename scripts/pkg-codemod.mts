// ADR 0097 codemod: cross-package relative imports -> @utopia/<pkg>/<sub>, exports map, dependencies.
// Usage: npx tsx scripts/pkg-codemod.mts [--dry]. Idempotent. Prints changed files, one per line, on stdout.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dry = process.argv.includes("--dry");
const EXCLUDE = [/^src\/renderer\//, /^src\/a2ui\//, /^src\/app\//, /^src\/brand\.ts$/, /^src\/brandErrors\.ts$/, /^src\/profile\.ts$/, /^app\.config\.ts$/, /^packages\/native\/registry\.ts$/, /^bootstrap\//, /^packages\/spec\/src\/format\.ts$/, /\.gen\./, /^test\/golden\//];
const SCOPE = /^(packages|scripts|test|src\/shell|src\/games)\/.*\.(m?[jt]sx?)$/;

const pkgs = new Set(
  execFileSync("git", ["ls-files", "packages/*/package.json"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean).map((p) => p.split("/")[1]),
);
const files = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter((f) => SCOPE.test(f) && !EXCLUDE.some((r) => r.test(f)));

// static from/import "x", import("x"), require("x"), vi.mock/importActual/doMock("x")
const SPEC = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*|\bvi\.(?:mock|doMock|unmock|doUnmock|importActual|importMock)\s*\(\s*)(["'])(\.{1,2}\/[^"'\n]*|\.\.)\2/g;

const used = new Map<string, Set<string>>(); // pkg -> imported @utopia/q
const changed = new Set<string>();
let rewritten = 0;
for (const f of files) {
  const own = f.startsWith("packages/") ? f.split("/")[1] : "";
  const src = readFileSync(join(root, f), "utf8");
  const out = src.replace(SPEC, (m, pre: string, q: string, spec: string) => {
    const rel = relative(root, resolve(root, dirname(f), spec)).split("\\").join("/");
    const mm = /^packages\/([^/]+)(?:\/(.*))?$/.exec(rel);
    if (!mm || !pkgs.has(mm[1]) || mm[1] === own) return m;
    let sub = (mm[2] ?? "").replace(/\.(m?[jt]sx?)$/, "").replace(/(^|\/)index$/, "");
    const name = sub ? `@utopia/${mm[1]}/${sub}` : `@utopia/${mm[1]}`;
    if (own) (used.get(own) ?? used.set(own, new Set()).get(own)!).add(mm[1]);
    rewritten++;
    return `${pre}${q}${name}${q}`;
  });
  if (out !== src) {
    changed.add(f);
    if (!dry) writeFileSync(join(root, f), out);
  }
}

for (const p of pkgs) {
  const file = join(root, "packages", p, "package.json");
  const j = JSON.parse(readFileSync(file, "utf8"));
  const index = ["index.ts", "index.tsx"].find((i) => existsSync(join(root, "packages", p, i))); // explicit extension: vite/Metro read "." as a file; index files have no platform variants
  j.exports = { ...(index ? { ".": `./${index}` } : {}), "./*": "./*", ...Object.fromEntries(Object.entries(j.exports ?? {}).filter(([k]) => k !== "." && k !== "./*")) }; // keeps hand-written entries such as ./node-register
  const deps: Record<string, string> = j.dependencies ?? {};
  for (const q of used.get(p) ?? []) if (q !== p) deps[`@utopia/${q}`] ??= "*";
  j.dependencies = Object.fromEntries(Object.entries(deps).sort(([a], [b]) => a.localeCompare(b)));
  if (!dry) writeFileSync(file, JSON.stringify(j, null, 2) + "\n");
  changed.add(`packages/${p}/package.json`);
}
console.error(`rewritten specifiers: ${rewritten}, files: ${[...changed].filter((f) => !f.endsWith("package.json")).length}`);
console.log([...changed].sort().join("\n"));
