// Builds the sealed Board engine: src/ + three.js (the repo's `three` package) + zod + the game files in games/ -> one index.html (inline JS and CSS).
// Usage: node games/board/build.mjs   (THREE_DIR=/path/to/three overrides where three is found)
import { build } from "esbuild";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { boardCatalog } from "./catalog.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const threeDir = process.env.THREE_DIR || [resolve(root, "node_modules/three"), resolve(root, "../../../node_modules/three")].find((p) => existsSync(resolve(p, "package.json")));
if (!threeDir) throw new Error("three not found: install deps or set THREE_DIR");
const version = JSON.parse(readFileSync(resolve(threeDir, "package.json"), "utf8")).version;

// `board:games` is every games/*.board.json, checked at build time by the schema's own tests; a bad file fails there, not in a player's hands.
const gamesPlugin = {
  name: "board-games",
  setup(b) {
    b.onResolve({ filter: /^board:worker$/ }, () => ({ path: "board:worker", namespace: "board-worker" }));
    b.onLoad({ filter: /.*/, namespace: "board-worker" }, () => ({ contents: `export default ${JSON.stringify(workerBundle.outputFiles[0].text)};`, loader: "js" }));
    b.onResolve({ filter: /^board:games$/ }, () => ({ path: "board:games", namespace: "board-games" }));
    b.onLoad({ filter: /.*/, namespace: "board-games" }, () => {
      const files = readdirSync(resolve(here, "games")).filter((f) => f.endsWith(".board.json")).sort();
      const list = files.map((f) => readFileSync(resolve(here, "games", f), "utf8").trim());
      return { contents: `export default [${list.join(",")}];`, loader: "js" };
    });
  },
};

// `board:worker` is the AI as one self-contained script (rules, modules, search; no three.js): the page starts it as a Web Worker from a blob.
const workerBundle = await build({ entryPoints: [resolve(here, "src/worker.js")], bundle: true, minify: true, format: "iife", target: ["es2020"], write: false, legalComments: "none", logLevel: "warning" });
const out = await build({
  entryPoints: [resolve(here, "src/main.js")],
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2020", "safari15"],
  write: false,
  legalComments: "none",
  plugins: [gamesPlugin],
  alias: { three: resolve(threeDir, "build/three.module.js"), "three/examples": resolve(threeDir, "examples") },
  logLevel: "warning",
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const css = readFileSync(resolve(here, "src/style.css"), "utf8").replace(/\/\*[^]*?\*\//g, "").replace(/\s+/g, " ");
const html = readFileSync(resolve(here, "src/template.html"), "utf8").replace("/*CSS*/", () => css).replace("/*JS*/", () => js);
// The engine ships as a sealed web game (ADR 0026): files/ is what games/board/entry.json pins (npx tsx scripts/game-pin.mts games/board), with the bridge shim beside it.
mkdirSync(resolve(here, "files"), { recursive: true });
writeFileSync(resolve(here, "files/index.html"), html);
copyFileSync(resolve(root, "src/games/utopia-game.js"), resolve(here, "files/utopia-game.js"));
const files = readdirSync(resolve(here, "games")).filter((f) => f.endsWith(".board.json")).map((f) => JSON.parse(readFileSync(resolve(here, "games", f), "utf8")));
writeFileSync(resolve(here, "catalog.json"), `${JSON.stringify(boardCatalog(files), null, 2)}\n`);
console.log(`board: files/index.html ${(html.length / 1024).toFixed(0)} KB (three ${version})`);
