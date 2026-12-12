// npm run test:changed [base]: only the tests that can be affected by what you changed, against `base` (default: the merge-base with origin/main or
// origin/master, else HEAD, so uncommitted work counts). CI always runs the whole suite. Extra arguments go to vitest.
import { execFileSync, spawnSync } from "node:child_process";

const git = (...a) => { try { return execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
const [first, ...rest] = process.argv.slice(2), explicit = first && !first.startsWith("-");
const base = explicit ? first : git("merge-base", "HEAD", "origin/main") || git("merge-base", "HEAD", "origin/master") || "HEAD";
const args = ["vitest", "run", "--changed", base, "--passWithNoTests", ...(explicit ? rest : first ? [first, ...rest] : [])];
console.log(`test:changed against ${base.slice(0, 12)}`);
process.exit(spawnSync("npx", args, { stdio: "inherit" }).status ?? 1);
