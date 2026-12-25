// Test one app file the way the device loads it: parse + check() + lint(), then run its declared examples/tests.
//   npx tsx scripts/test-app.mts <file.utopia.json>…
// Convention for `examples`/`tests` is in scripts/devkit.mts. Exit 1 on any check error or failing case.
import { formatVersion, loadApp, parseOrThrow, runCases, validate, type WithCases } from "./devkit.mts";
import type { UtopiaPackage } from "@utopia/runtime/package";

const files = process.argv.slice(2);
const asked = files.includes("--help") || files.includes("-h");
if (!files.length || asked) {
  console.log("usage: npm run test:app -- <file.utopia.json>…   checks each file and runs its own examples and tests; exit 1 on a failure");
  process.exit(asked ? 0 : 1);
}

let failed = false;
for (const f of files) {
  let input: unknown;
  try {
    input = loadApp(f);
  } catch (e) {
    console.log(`${f}: ${(e as Error).message}`);
    failed = true;
    continue;
  }
  const { errors, warnings } = validate(input);
  const v = formatVersion(input);
  console.log(`${f} [${v.format} level ${v.level}, needs ${v.needs}, dataVersion ${v.dataVersion}]`);
  errors.forEach((e) => console.log(`  error: ${e}`));
  warnings.forEach((w) => console.log(`  warning: ${w}`));
  if (errors.length) { failed = true; continue; }

  parseOrThrow(input); // never throws here (check passed); keeps the device's exact entry path honest
  const { results, failed: anyFailed } = await runCases(input as UtopiaPackage & WithCases);
  failed ||= anyFailed;
  if (!results.length) { console.log("  ok (no examples or tests declared)"); continue; }
  for (const r of results) {
    console.log(`  ${r.ok ? "pass" : "FAIL"} ${r.kind}: ${r.name}`);
    r.problems.forEach((p) => console.log(`    ${p}`));
  }
}
process.exit(failed ? 1 : 0);
