// The shipped Echo game read back from its app file: the game definition and its caves as tile maps.
import { readFileSync } from "node:fs";
import { join } from "node:path";

type J = Record<string, any>;
export const TILE = 28, COLS = 12, ROWS = 16;
const app = JSON.parse(readFileSync(join(__dirname, "../apps/echo-game.utopia.json"), "utf8")) as J;
const game = app.messages[0].createSurface.components.find((c: J) => c.game).game as J;
export const echoGame = (): J => structuredClone(game);
const CHAR: Record<string, string> = { wall: "#", player: "P", exit: "X", shard: "o", wraith: "w" };
export const MAPS: { name: string; need: number; map: string[] }[] = game.levels.map((l: J) => {
  const cells = Array.from({ length: ROWS }, () => Array<string>(COLS).fill("."));
  for (const e of l.entities) cells[Math.floor(e.y / TILE)][Math.floor(e.x / TILE)] = CHAR[e.tags[0]];
  return { name: l.name, need: l.values.need, map: cells.map((r) => r.join("")) };
});
