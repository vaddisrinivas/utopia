// Print the app file format stamp, or `--migrate` for how to move saved data across a format change.
//   npx tsx scripts/format.mts [file.utopia.json]   — the format level this Utopia speaks, and what the file asks for
//   npx tsx scripts/format.mts --migrate             — how data migrations work (they live in the app file; see N12)
import { formatVersion, loadApp, MIGRATE_HINT } from "./devkit.mts";

const args = process.argv.slice(2);
if (args.includes("--migrate")) {
  console.log(MIGRATE_HINT);
  process.exit(0);
}

const file = args[0];
const v = formatVersion(file ? loadApp(file) : undefined);
console.log(`format: ${v.format}`);
console.log(`level:  ${v.level} (this Utopia speaks it; an app installs when utopia.needs ≤ ${v.level})`);
if (file) {
  console.log(`needs:  ${v.needs}`);
  console.log(`dataVersion: ${v.dataVersion}`);
}
