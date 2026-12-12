// `npm run docs`: regenerates every generated docs file. `npm run docs -- --check` checks them all and exits 1 if any is out of date.
// (npm appends --check only to the last command of a script, so the chain is run from here.)
import { spawnSync } from "node:child_process";

const flags = process.argv.includes("--check") ? ["--check"] : [];
const steps = ["scripts/language.mts", "scripts/known-limits.mts", "scripts/roadmap.mts", "scripts/docs-ref.mts", "scripts/skills.mts"];
let failed = false;
for (const step of steps) {
  const r = spawnSync(process.execPath, ["--import", "tsx", step, ...flags], { stdio: "inherit" });
  if (r.status !== 0) { failed = true; if (flags.length) continue; break; }
}
process.exit(failed ? 1 : 0);
