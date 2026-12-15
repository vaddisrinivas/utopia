// npm run setup: gets a fresh clone ready: checks Node, installs, lays the tools branch over the checkout, and says what to fix when a step fails.
// Safe to run again. Plain Node (no dependencies), since it runs before `npm ci`.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const want = Number(/\d+/.exec(readFileSync(".nvmrc", "utf8"))[0]), have = Number(process.versions.node.split(".")[0]);
const sh = (cmd, args) => spawnSync(cmd, args, { stdio: "inherit" }).status === 0;
const out = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
const fix = (msg) => { console.error(`\nsetup stopped: ${msg}`); process.exit(1); };

if (have < want) fix(`Node ${have} is too old, this repo needs ${want} or newer. With nvm: nvm install ${want} && nvm use ${want} (the version is in .nvmrc).`);
console.log(`✓ Node ${process.versions.node}`);
if (!out("git", ["rev-parse", "--git-dir"])) fix("this is not a git checkout; clone the repository first.");
if (!out("git", ["remote", "get-url", "origin"])) fix("there is no `origin` remote: git remote add origin <repository url>. The tools live on its `tools` branch.");
console.log("… fetching the tools branch");
if (!sh("git", ["fetch", "--depth", "1", "origin", "tools"])) fix("could not fetch origin/tools. Check the network and your access to the repository, then run npm run setup again.");
if (!sh("npm", ["ci"])) fix("npm ci failed. Read the first error above; delete node_modules and retry. A lockfile mismatch means someone's package.json change was not committed with its package-lock.json.");
if (!sh("npm", ["run", "-s", "tools:dev"])) fix("could not lay the tools branch over the checkout (git archive of origin/tools).");
for (const f of ["packages/tools/package.json", "scripts/build-tools.mts"]) if (!existsSync(f)) fix(`${f} is missing after the tools overlay: the tools branch looks incomplete.`);
console.log("✓ tools laid over the checkout (packages, scripts, test from origin/tools; git ignores them)");
if (!sh("npm", ["run", "-s", "games"])) fix("could not build the games (npm run games): see the error above.");
console.log("✓ games built (games/*/index.html are build output, not tracked)");
if (!sh("npx", ["tsx", "scripts/publish.mts", "--kind", "games", "public/catalog-games"])) fix("could not publish the games catalog for the dev server (public/catalog-games): see the error above.");
console.log("\nReady. Next: npm run typecheck · npm test · npm run test:changed · npm run web");
