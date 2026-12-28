// Convert app and workflow files between JSON and YAML, in bulk. Originals are never changed or deleted, and a result that is already there with other content is kept: --force replaces it.
//   npx tsx scripts/yaml.mts [--to yaml|json] [--out <dir>] [--force] <file|folder>...
// A file converts by its extension (.json → .yaml; .yaml and .yml → .json), or to `--to`. A folder converts every *.utopia.json,
// *.utopia.yaml and *.utopia.yml in it, below it too. Results go next to their source, or into `--out`. JSON stays the stored, shared and signed form:
// convert a YAML file back with this (or just install it: Utopia reads both) before you sign or publish.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { parseText, toYaml } from "@utopia/blocks/yaml";

const args = process.argv.slice(2), flag = (n: string) => { const i = args.indexOf(n); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const to = flag("--to"), out = flag("--out"), force = args.includes("--force") && !!args.splice(args.indexOf("--force"), 1);
if (!args.length || (to && to !== "yaml" && to !== "json")) {
  console.log("usage: npx tsx scripts/yaml.mts [--to yaml|json] [--out <dir>] [--force] <file|folder>...");
  process.exit(1);
}

const APP = /\.utopia\.(json|ya?ml)$/;
const files = (p: string): string[] => (statSync(p).isDirectory() ? readdirSync(p).filter((f) => f !== "node_modules" && !f.startsWith(".")).flatMap((f) => (statSync(join(p, f)).isDirectory() || APP.test(f) ? files(join(p, f)) : [])) : [p]);

let n = 0, bad = 0;
for (const file of args.flatMap(files)) {
  const yaml = (to ?? (extname(file) === ".json" ? "yaml" : "json")) === "yaml", name = basename(file).replace(/\.(json|ya?ml)$/, yaml ? ".yaml" : ".json"), dest = join(out ?? dirname(file), name);
  try {
    const v = parseText(readFileSync(file, "utf8"));
    if (resolve(dest) === resolve(file)) { console.log(`${file}: already ${yaml ? "YAML" : "JSON"}`); continue; }
    const text = yaml ? toYaml(v) : `${JSON.stringify(v, null, 1)}\n`;
    if (!force && existsSync(dest) && readFileSync(dest, "utf8") !== text) throw new Error(`${dest} is already there and differs: --force replaces it`);
    if (out) mkdirSync(out, { recursive: true });
    writeFileSync(dest, text);
    console.log(`${file} → ${dest}`);
    n++;
  } catch (e) {
    console.log(`${file}: ${(e as Error).message}`);
    bad++;
  }
}
console.log(`${n} converted${bad ? `, ${bad} failed` : ""}`);
process.exit(bad ? 1 : 0);
