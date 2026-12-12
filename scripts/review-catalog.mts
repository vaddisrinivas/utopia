// Automated catalog review (docs/maintainer/catalog-trust.md): every apps/*.utopia.json through reviewApp. Exit 1 on any error.
// npx tsx scripts/review-catalog.mts [--require-signoff]   (sign-offs: catalog/reviews.json {id: {rev, by, at}}; with the flag an app with no sign-off at its current rev is an error)
import { existsSync, readFileSync, statSync } from "node:fs";
import { appFiles } from "./lib/catalog";
import { reviewApp, signedOff, type Signoffs } from "../src/utopia/review";
import type { UtopiaPackage } from "../src/utopia/package";

const need = process.argv.includes("--require-signoff"), signoffs: Signoffs = existsSync("catalog/reviews.json") ? JSON.parse(readFileSync("catalog/reviews.json", "utf8")) : {};
let errors = 0, warnings = 0;
for (const f of appFiles()) {
  const r = reviewApp(JSON.parse(readFileSync(f, "utf8")) as UtopiaPackage, statSync(f).size);
  const pkg = JSON.parse(readFileSync(f, "utf8")) as UtopiaPackage;
  if (need && !r.errors.length && !signedOff(pkg, signoffs)) r.errors.push("no maintainer sign-off at this revision (catalog/reviews.json)");
  errors += r.errors.length;
  warnings += r.warnings.length;
  for (const e of r.errors) console.log(`✗ ${f}: ${e}`);
}
console.log(`${errors} errors, ${warnings} warnings`);
process.exit(errors ? 1 : 0);
