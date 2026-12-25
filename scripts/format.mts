// Print the app file format stamp, or `--migrate` for how to move saved data across a format change.
//   npx tsx scripts/format.mts [file.utopia.json or .utopia.yaml] [--capabilities] — the features this Utopia has, and what the file needs or wants of them
//   npx tsx scripts/format.mts --migrate             — how data migrations work (they live in the app file; see N12)
import { formatVersion, loadApp, MIGRATE_HINT } from "./devkit.mts";

const args = process.argv.slice(2);
if (args.includes("--migrate")) {
  console.log(MIGRATE_HINT);
  process.exit(0);
}

if (args.includes("--help") || args.includes("-h")) {
  console.log("usage: npm run format:app -- [file] [--capabilities] [--migrate]   the app file format this Utopia reads, and what a file needs of it");
  process.exit(0);
}

const file = args.find((a) => !a.startsWith("--"));
const v = formatVersion(file ? loadApp(file) : undefined);
console.log(`format: ${v.format}`);
console.log(`level:  ${v.level} (the old way: an app with utopia.needs: <number> above it is refused)`);
if (args.includes("--capabilities")) console.log(`features this Utopia has (name an app's utopia.needs / wants from these):\n${v.capabilities.join("\n")}`);
else console.log(`features: ${v.capabilities.length} (list them with --capabilities)`);
if (file) {
  console.log(`needs:  ${JSON.stringify(v.needs)}${Array.isArray(v.needs) ? " (refused if this Utopia lacks any)" : ""}`);
  if (v.wants) console.log(`wants:  ${JSON.stringify(v.wants)} (optional: left out when missing)`);
  if (v.missing?.length) console.log(`missing here: ${v.missing.join(", ")}`);
  console.log(`dataVersion: ${v.dataVersion}`);
}
