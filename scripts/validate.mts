// Check app files the way Utopia does: npx tsx scripts/validate.mts <file.utopia.json>…
// Errors are check() (install refuses the file); warnings are lint() (it installs, the catalog gate refuses). Exit 1 on any error.
// The file's shape is also in spec/utopia-v1.schema.json, for generators in other languages.
import { existsSync, readFileSync } from "node:fs";
import { check, lint, type UtopiaPackage } from "../src/utopia/package";

const app = (id: string) => (existsSync(`apps/${id}.utopia.json`) ? (JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")) as UtopiaPackage) : undefined); // for `uses`
let failed = false;
for (const f of process.argv.slice(2)) {
  let p: unknown;
  try {
    p = JSON.parse(readFileSync(f, "utf8"));
  } catch (e) {
    console.log(`${f}\n  error: not JSON: ${(e as Error).message}`);
    failed = true;
    continue;
  }
  const errors = check(p), warnings = errors.length ? [] : lint(p as UtopiaPackage, app);
  failed ||= errors.length > 0;
  console.log(`${f}: ${errors.length ? `${errors.length} errors` : "ok"}${warnings.length ? `, ${warnings.length} warnings` : ""}`);
  errors.forEach((e) => console.log(`  error: ${e}`));
  warnings.forEach((w) => console.log(`  warning: ${w}`));
}
if (!process.argv[2]) console.log("usage: npx tsx scripts/validate.mts <file.utopia.json>…");
process.exit(failed || !process.argv[2] ? 1 : 0);
