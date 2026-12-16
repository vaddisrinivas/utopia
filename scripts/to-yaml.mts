// App files -> YAML (ADR 0077, lane DX2). Re-runnable; JSON files are never touched or deleted (that waits for F1).
//   npx tsx scripts/to-yaml.mts            write apps/<id>.utopia.yaml next to each apps/<id>.utopia.json (same data, header comment), and
//                                          apps/short/<id>.utopia.yaml for each app that round-trips through expand() identically (short form)
//   npx tsx scripts/to-yaml.mts --check    exit 1 when a YAML file on disk is stale or does not read back to its JSON; says how many are short
//   npx tsx scripts/to-yaml.mts --count    only the counts, writes nothing
// Short form is only written when expand(short) equals the app byte for byte, so nothing is lost.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { parseText, appYaml, toYaml } from "../packages/blocks/yaml";
import { expand, shortOf } from "../packages/blocks/shortForm";
import { extract, whyNot } from "../packages/blocks/workspaceTemplate";

const argv = process.argv.slice(2), check = argv.includes("--check"), count = argv.includes("--count");
const short = (app: Record<string, unknown>): Record<string, unknown> | undefined => {
  if (whyNot(app)) return undefined;
  try { const s = shortOf(extract(app)); return isDeepStrictEqual(expand(s), app) ? s : undefined; } catch { return undefined; }
};
const header = (name: string) => `# ${name}, short form (ADR 0077): expands to the same app as ../${name}.utopia.json. Edit it and open it in Utopia.\n`;
let n = 0, shorts = 0, tplShorts = 0, bad: string[] = [], stale: string[] = [];
const dirs: [string, boolean][] = [["apps", true], ["templates/workspace", false]];
for (const [dir, write] of dirs) {
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".utopia.json")).sort()) {
    const id = f.replace(/\.utopia\.json$/, ""), app = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as Record<string, unknown>, yaml = appYaml(app as never), s = short(app);
    if (dir === "apps") n++;
    if (s) { if (dir === "apps") shorts++; else tplShorts++; }
    if (!isDeepStrictEqual(parseText(yaml), app)) bad.push(`${dir}/${f}: YAML does not read back to the same data`);
    if (!write || count) continue;
    const out: [string, string][] = [[`${dir}/${id}.utopia.yaml`, yaml], ...(s ? [[`${dir}/short/${id}.utopia.yaml`, header(id) + toYaml(s)] as [string, string]] : [])];
    for (const [p, text] of out) {
      if (check) { if (existsSync(p) && readFileSync(p, "utf8") !== text) stale.push(p); }
      else { mkdirSync(p.replace(/\/[^/]+$/, ""), { recursive: true }); writeFileSync(p, text); }
    }
  }
}
console.log(`${n} apps -> YAML; ${shorts} apps round-trip through expand() as short form (${tplShorts} of the Workspace templates do); ${bad.length} lossy`);
if (bad.length || stale.length) { [...bad, ...stale.map((p) => `${p}: stale; re-run scripts/to-yaml.mts`)].slice(0, 10).forEach((m) => console.log(m)); process.exit(1); }
if (check) console.log("yaml files are current");
