// Compiles apps for the watch (ADR 0074): the spec file → the package the watch runtime opens, into targets/watch/Resources/apps/<id>.json.
// Usage: npx tsx scripts/watch-apps.ts habits todo-daily-focus ...
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePackage } from "../packages/runtime/package";

const here = dirname(fileURLToPath(import.meta.url)); // import.meta.dirname needs Node 20.11; Xcode may run an older node
const out = resolve(here, "../targets/watch/Resources/apps");
mkdirSync(out, { recursive: true });
for (const id of process.argv.slice(2)) {
  const pkg = parsePackage(JSON.parse(readFileSync(resolve(here, `../apps/${id}.utopia.json`), "utf8")));
  writeFileSync(`${out}/${id}.json`, JSON.stringify(pkg));
  console.log(`${id}: ${(JSON.stringify(pkg).length / 1024).toFixed(1)} KB`);
}
