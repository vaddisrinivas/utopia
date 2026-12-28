// npm run games: builds every engine's sealed page (games/<name>/build.mjs -> games/<name>/index.html and files/index.html). They are build output, not tracked:
// a fresh clone runs this once (npm run setup does), then tests, the games branch publish (scripts/lib/games.ts) and the browser checks find them.
// `--if-needed` rebuilds only an engine that misses a file or whose page is older than its sources, so callers can run it every time.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname, games = join(root, "games");
const newest = (p) => (statSync(p).isDirectory() ? Math.max(0, ...readdirSync(p).filter((f) => !["files", "test", "index.html", "catalog.json", "entry.json"].includes(f)).map((f) => newest(join(p, f)))) : statSync(p).mtimeMs);
const needed = process.argv.includes("--if-needed");
for (const name of readdirSync(games).filter((d) => ["build.mjs", "entry.json"].every((f) => existsSync(join(games, d, f)))).sort()) {
  const dir = join(games, name), files = JSON.parse(readFileSync(join(dir, "entry.json"), "utf8")).files.map((f) => join(dir, "files", f.path));
  const sources = [dir, join(games, "shared"), join(root, "src/games/utopia-game.js")];
  if (needed && files.every(existsSync) && statSync(join(dir, "files/index.html")).mtimeMs >= Math.max(...sources.map(newest))) continue;
  execFileSync("node", [join(dir, "build.mjs")], { stdio: "inherit", cwd: root });
}
