// Lists what each language lacks: shell keys (src/shell/strings/<lang>.ts) and app words (words/<lang>.json), and flags broken ones.
//   npx tsx scripts/check-strings.mts           missing ones are listed (they fall back to English); broken ones exit 1
//   npx tsx scripts/check-strings.mts --strict  missing ones exit 1 too
// Broken: a {placeholder} or ${path} that differs from English, a plural form with no `other`, a key or word English doesn't have.
import { audit } from "../src/shell/strings/check";
import { LANGUAGES, loadWords } from "../src/shell/strings/tables";

await Promise.all(Object.keys(LANGUAGES).map(loadWords));

const strict = process.argv.includes("--strict");
let bad = false;
for (const [l, { missing, broken }] of Object.entries(audit())) {
  console.log(`${l}: ${missing.length} missing, ${broken.length} broken`);
  for (const m of [...broken, ...missing]) console.log(`  ${m}`);
  bad ||= broken.length > 0 || (strict && missing.length > 0);
}
process.exit(bad ? 1 : 0);
