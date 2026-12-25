// Builds a sealed engine: games/<name>/src + three.js + zod + the bridge shim + games/<name>/games/*.<name>.json -> games/<name>/index.html (inline JS and CSS).
// Tap and Board draw with three.js (the repo's `three` package, or THREE_DIR=/path/to/three) under their own style sheet: `{ three: true, base: false }`.
// Most engines' build.mjs is two lines: `import { buildEngine } from "../shared/build.mjs"; await buildEngine(import.meta.url, "<name>");`
import { build } from "esbuild";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export async function buildEngine(url, name, { three = false, base = true, plugins = [] } = {}) {
  const here = dirname(fileURLToPath(url)), shared = resolve(here, "../shared"), root = resolve(here, "../..");
  const threeDir = three && (process.env.THREE_DIR || [resolve(root, "node_modules/three"), resolve(root, "../../../node_modules/three")].find((p) => existsSync(resolve(p, "package.json"))));
  if (three && !threeDir) throw new Error("three not found: install deps or set THREE_DIR");
  // `engine:games` (or `<name>:games`) is every games/*.<name>.json; a bad file fails the tests at build time, not in a player's hands.
  const gamesPlugin = {
    name: "engine-games",
    setup(b) {
      b.onResolve({ filter: new RegExp(`^(engine|${name}):games$`) }, () => ({ path: "games", namespace: "engine-games" }));
      b.onLoad({ filter: /.*/, namespace: "engine-games" }, () => {
        const list = readdirSync(resolve(here, "games")).filter((f) => f.endsWith(`.${name}.json`)).sort().map((f) => readFileSync(resolve(here, "games", f), "utf8").trim());
        return { contents: `export default [${list.join(",")}];`, loader: "js" };
      });
    },
  };
  const out = await build({
    entryPoints: [resolve(here, "src/main.js")], bundle: true, minify: true, format: "iife", target: ["es2020", "safari15"], write: false, legalComments: "none", plugins: [gamesPlugin, ...plugins], logLevel: "warning",
    nodePaths: [resolve(root, "node_modules")],
    ...(three && { alias: { three: resolve(threeDir, "build/three.module.js"), "three/examples": resolve(threeDir, "examples") } }),
  });
  const squash = (s) => s.replace(/\/\*[^]*?\*\//g, "").replace(/\s+/g, " ");
  const css = squash((base ? readFileSync(resolve(shared, "base.css"), "utf8") : "") + readFileSync(resolve(here, "src/style.css"), "utf8"));
  const shim = readFileSync(resolve(root, "src/games/utopia-game.js"), "utf8"); // the bridge a game includes (docs/guide/games.md)
  const js = out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  const html = readFileSync(resolve(here, "src/template.html"), "utf8").replace("/*CSS*/", () => css).replace("/*SHIM*/", () => shim).replace("/*JS*/", () => js);
  writeFileSync(resolve(here, "index.html"), html);
  mkdirSync(resolve(here, "files"), { recursive: true }); // the sealed web game (ADR 0026) that entry.json pins: npx tsx scripts/game-pin.mts games/<name>
  writeFileSync(resolve(here, "files/index.html"), html);
  console.log(`${name}: index.html ${(html.length / 1024).toFixed(0)} KB${three ? ` (three ${JSON.parse(readFileSync(resolve(threeDir, "package.json"), "utf8")).version})` : ""}`);
}
