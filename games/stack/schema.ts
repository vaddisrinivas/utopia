// game.stack: the JSON a Stack game is. One file, no code: the Stack engine (games/stack/) reads it. See skill.md for how to write one.
// The schema registers as the contract `game.stack` (contracts/registry.ts); the engine bundles this same file to check a game before it runs.
import { z } from "zod";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/).describe("#rrggbb");
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const text = (max: number) => z.string().min(1).max(max);

const piece = z.strictObject({
  id: slug,
  color: hex,
  cells: z.array(z.tuple([int(0, 5), int(0, 5)])).min(1).max(6).describe("[x, y] squares of the piece in a box up to 6 by 6; it turns around that box's centre"),
});

export const stackGame = z.strictObject({
  v: z.literal(1),
  id: slug,
  name: text(40),
  tagline: z.string().max(80).optional(),
  credit: z.string().max(80).optional().describe("who made the game"),
  board: z.strictObject({ width: int(4, 16), height: int(8, 30) }),
  pieces: z.array(piece).min(1).max(24),
  randomizer: z.enum(["bag", "random"]).describe("bag: every piece once, shuffled, before any repeats"),
  preview: int(0, 5).describe("how many next pieces show"),
  hold: z.boolean().describe("may a piece be put aside, once per drop"),
  ghost: z.boolean().describe("show where the piece will land"),
  speed: z.strictObject({ startMs: int(50, 3000), factor: z.number().min(0.5).max(1), minMs: int(16, 1000), linesPerLevel: int(1, 100) }).describe("ms per row at level 1; each level multiplies it by factor, never below minMs"),
  lockDelayMs: int(0, 2000),
  scoring: z.strictObject({
    rows: z.array(int(0, 10000)).min(2).max(7).describe("points for clearing 0, 1, 2... rows at once (rows clearing)"),
    softDrop: int(0, 100), hardDrop: int(0, 100), levelMultiplier: z.boolean(), combo: int(0, 1000),
    gem: int(0, 1000).optional().describe("match clearing: points per gem, times the chain"),
  }),
  clear: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("rows") }).describe("a full row clears"),
    z.strictObject({ kind: z.literal("match"), min: int(3, 5), gems: z.array(hex).min(3).max(6) }).describe("gems of one colour in a line of `min` or more clear, then the rest fall (chains score more); every piece cell is a random gem; turning cycles the gems"),
  ]),
  goal: z.strictObject({ clears: int(1, 1000).optional(), timeMs: int(10000, 3600000).optional(), parMs: int(10000, 3600000).optional() }).optional().describe("the game ends when `clears` rows or gems are cleared (a sprint; faster than parMs earns a bonus) or when `timeMs` runs out"),
  versus: z.strictObject({ garbage: z.array(int(0, 12)).min(2).max(7) }).optional().describe("two players race in a room: clearing n rows sends garbage[n] rows with one hole to the other player; the first to top out loses"),
  theme: z.strictObject({ mode: z.enum(["dark", "light"]), background: z.tuple([hex, hex]).describe("top, bottom"), grid: z.string().max(40).describe("a CSS colour for the grid lines"), accent: hex }),
  text: z.strictObject({ rules: z.array(z.string().max(160)).min(1).max(8), coach: z.array(z.string().max(120)).max(4).optional() }),
});

export type StackGame = z.infer<typeof stackGame>;

/** What the schema can't say: the mistakes in a game that parses. Each names the fix. */
function pieceProblems(g: StackGame): string[] {
  const bad: string[] = [];
  const ids = g.pieces.map((p) => p.id);
  if (new Set(ids).size !== ids.length) bad.push("pieces: two pieces have the same id");
  for (const p of g.pieces) {
    const w = Math.max(...p.cells.map((c) => c[0])) + 1;
    if (w > g.board.width) bad.push(`piece ${p.id} is wider than the board`);
    if (new Set(p.cells.map((c) => c.join())).size !== p.cells.length) bad.push(`piece ${p.id} lists a square twice`);
  }
  return bad;
}
function clearProblems(g: StackGame): string[] {
  if (g.clear.kind !== "match") return g.scoring.gem !== undefined ? ["scoring.gem only applies to match clearing"] : [];
  const bad: string[] = [];
  if (g.pieces.some((p) => p.cells.length < 3)) bad.push("match clearing: a piece of fewer than 3 gems is too small to play; use 3 or more");
  if (g.versus) bad.push("versus needs clear.kind rows: garbage is sent by clearing rows");
  return bad;
}
export function stackGameProblems(g: StackGame): string[] {
  const bad = [...pieceProblems(g), ...clearProblems(g)];
  if (g.versus && g.goal) bad.push("versus has no goal: the first to top out loses");
  if (g.goal && !g.goal.clears && !g.goal.timeMs) bad.push("goal needs `clears` or `timeMs`");
  if (g.goal?.parMs && !g.goal.clears) bad.push("goal.parMs only applies with goal.clears");
  if (g.speed.minMs > g.speed.startMs) bad.push("speed.minMs is above speed.startMs");
  return bad;
}

/** Parse and check a game; `{ ok: true, game }` or `{ ok: false, problems }` in words an author (or an AI) can act on. */
export function parseStackGame(x: unknown): { ok: true; game: StackGame } | { ok: false; problems: string[] } {
  const r = stackGame.safeParse(x);
  if (!r.success) return { ok: false, problems: r.error.issues.slice(0, 12).map((i) => `${i.path.join(".") || "(game)"}: ${i.message}`) };
  const bad = stackGameProblems(r.data);
  return bad.length ? { ok: false, problems: bad } : { ok: true, game: r.data };
}
