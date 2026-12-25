// Builds the sealed Board engine (games/shared/build.mjs): src/ + three.js + zod + the game files in games/ -> files/index.html, with the bridge shim beside it
// (what games/board/entry.json pins: npx tsx scripts/game-pin.mts games/board) and catalog.json.
// Usage: node games/board/build.mjs
import { build } from "esbuild";
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildEngine } from "../shared/build.mjs";
import { boardCatalog } from "./catalog.mjs";

const here = dirname(fileURLToPath(import.meta.url));

// `board:worker` is the AI as one self-contained script (rules, modules, search; no three.js): the page starts it as a Web Worker from a blob.
const worker = await build({ entryPoints: [resolve(here, "src/worker.js")], bundle: true, minify: true, format: "iife", target: ["es2020"], write: false, legalComments: "none", logLevel: "warning" });
const workerPlugin = {
  name: "board-worker",
  setup(b) {
    b.onResolve({ filter: /^board:worker$/ }, () => ({ path: "board:worker", namespace: "board-worker" }));
    b.onLoad({ filter: /.*/, namespace: "board-worker" }, () => ({ contents: `export default ${JSON.stringify(worker.outputFiles[0].text)};`, loader: "js" }));
  },
};

await buildEngine(import.meta.url, "board", { three: true, base: false, plugins: [workerPlugin] });
copyFileSync(resolve(here, "../../src/games/utopia-game.js"), resolve(here, "files/utopia-game.js"));
const files = readdirSync(resolve(here, "games")).filter((f) => f.endsWith(".board.json")).map((f) => JSON.parse(readFileSync(resolve(here, "games", f), "utf8")));
writeFileSync(resolve(here, "catalog.json"), `${JSON.stringify(boardCatalog(files), null, 2)}\n`);
