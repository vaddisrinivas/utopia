// Builds the sealed Tap engine: src/ + three.js (the repo's `three` package) + the game files in games/ -> one index.html (inline JS and CSS).
// Usage: node games/tap/build.mjs   (THREE_DIR=/path/to/three overrides where three is found)
import { build } from "esbuild";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const threeDir = process.env.THREE_DIR || [resolve(root, "node_modules/three"), resolve(root, "../../../node_modules/three")].find((p) => existsSync(resolve(p, "package.json")));
if (!threeDir) throw new Error("three not found: install deps or set THREE_DIR");
const version = JSON.parse(readFileSync(resolve(threeDir, "package.json"), "utf8")).version;

// `tap:games` is every games/*.tap.json, checked at build time by the schema's own tests; a bad file fails there, not in a player's hands.
const gamesPlugin = {
  name: "tap-games",
  setup(b) {
    b.onResolve({ filter: /^tap:games$/ }, () => ({ path: "tap:games", namespace: "tap-games" }));
    b.onLoad({ filter: /.*/, namespace: "tap-games" }, () => {
      const files = readdirSync(resolve(here, "games")).filter((f) => f.endsWith(".tap.json")).sort();
      const list = files.map((f) => JSON.stringify(JSON.parse(readFileSync(resolve(here, "games", f), "utf8"))));
      return { contents: `export default [${list.join(",")}];`, loader: "js" };
    });
  },
};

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
writeFileSync(resolve(here, "index.html"), html);
mkdirSync(resolve(here, "files"), { recursive: true }); // the sealed web game (ADR 0026) that entry.json pins: npx tsx scripts/game-pin.mts games/tap
writeFileSync(resolve(here, "files/index.html"), html);
console.log(`tap: index.html ${(html.length / 1024).toFixed(0)} KB (three ${version})`);
