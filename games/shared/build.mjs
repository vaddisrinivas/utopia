// Builds a sealed engine: games/<name>/src + three.js + zod + the bridge shim + games/<name>/games/*.<name>.json -> games/<name>/index.html (inline JS and CSS).
// Each engine's build.mjs is two lines: `import { buildEngine } from "../shared/build.mjs"; await buildEngine(import.meta.url, "<name>");`
import { build } from "esbuild";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export async function buildEngine(url, name) {
  const here = dirname(fileURLToPath(url)), shared = resolve(here, "../shared"), root = resolve(here, "../..");
  // `engine:games` is every games/*.<name>.json; a bad file fails the tests at build time, not in a player's hands.
  const gamesPlugin = {
    name: "engine-games",
    setup(b) {
      b.onResolve({ filter: /^engine:games$/ }, () => ({ path: "games", namespace: "engine-games" }));
      b.onLoad({ filter: /.*/, namespace: "engine-games" }, () => {
        const list = readdirSync(resolve(here, "games")).filter((f) => f.endsWith(`.${name}.json`)).sort().map((f) => readFileSync(resolve(here, "games", f), "utf8").trim());
        return { contents: `export default [${list.join(",")}];`, loader: "js" };
      });
    },
  };
  const out = await build({
    entryPoints: [resolve(here, "src/main.js")], bundle: true, minify: true, format: "iife", target: ["es2020", "safari15"], write: false, legalComments: "none", plugins: [gamesPlugin], logLevel: "warning",
    nodePaths: [resolve(root, "node_modules")],
  });
  const squash = (s) => s.replace(/\/\*[^]*?\*\//g, "").replace(/\s+/g, " ");
  const css = squash(readFileSync(resolve(shared, "base.css"), "utf8") + readFileSync(resolve(here, "src/style.css"), "utf8"));
  const shim = readFileSync(resolve(root, "src/games/utopia-game.js"), "utf8"); // the bridge a game includes (docs/guide/games.md)
  const js = out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  const html = readFileSync(resolve(here, "src/template.html"), "utf8").replace("/*CSS*/", () => css).replace("/*SHIM*/", () => shim).replace("/*JS*/", () => js);
  writeFileSync(resolve(here, "index.html"), html);
  mkdirSync(resolve(here, "files"), { recursive: true }); // the sealed web game (ADR 0026) that entry.json pins: npx tsx scripts/game-pin.mts games/<name>
  writeFileSync(resolve(here, "files/index.html"), html);
  console.log(`${name}: index.html ${(html.length / 1024).toFixed(0)} KB`);
}
