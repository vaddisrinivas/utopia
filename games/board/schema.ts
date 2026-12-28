// game.board: the JSON a Board game is. One file, no code: the Board engine (games/board/) reads it. See skill.md for how to write one.
// The schema registers as the contract `game.board` (contracts/registry.ts); the engine bundles this same file to check a game before it runs.
import { z } from "zod";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/).describe("#rrggbb");
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40);
const int = (min: number, max: number) => z.number().int().min(min).max(max);

const palette = z.strictObject({
  sky: z.tuple([hex, hex, hex]).describe("zenith, middle, horizon"),
  sea: z.tuple([hex, hex]).describe("deep, shallow"),
  tiles: z.array(hex).min(1).max(4).describe("empty-tile tones, cycled for variety"),
  rock: hex.describe("the island's underside"),
});

const board = z.discriminatedUnion("shape", [
  z.strictObject({ shape: z.literal("hex"), radius: int(1, 6) }).describe("a hexagonal island of 3r(r+1)+1 tiles; coordinates are axial [q, r]"),
  z.strictObject({ shape: z.literal("square"), width: int(3, 12), height: int(3, 12) }).describe("a rectangle; coordinates are [x, y] from the top left"),
]);

const move = z.strictObject({
  on: z.enum(["empty", "own"]).describe("empty: plant a new piece on an empty tile. own: raise a piece you already have. At most one move of each kind."),
  label: z.string().min(1).max(24).describe("the button and the sound's name, e.g. Plant, Raise"),
  level: int(1, 5).optional().describe("on empty: the level of the new piece (default 1)"),
  add: int(1, 5).optional().describe("on own: how many levels it gains (default 1)"),
});

const territoryGame = z.strictObject({
  v: z.literal(1),
  id: slug,
  name: z.string().min(1).max(40),
  tagline: z.string().max(80).optional(),
  credit: z.string().max(80).optional().describe("who made the game"),
  players: z.strictObject({
    min: int(2, 4), max: int(2, 4),
    names: z.array(z.string().min(1).max(12)).max(4).optional(),
    colors: z.array(hex).min(2).max(4).optional().describe("one per seat; the default set is colour-blind safe (Okabe-Ito)"),
  }),
  board,
  piece: z.strictObject({ name: z.string().min(1).max(20), maxLevel: int(1, 5) }).describe("every piece is the same kind and has a level 1 to maxLevel"),
  setup: z.array(z.strictObject({ at: z.tuple([z.number().int(), z.number().int()]), owner: int(0, 3), level: int(1, 5).optional() })).max(40).optional().describe("pieces on the board before the first turn"),
  turns: z.strictObject({
    each: z.union([int(1, 40), z.partialRecord(z.enum(["2", "3", "4"]), int(1, 40))]).describe("turns every player takes: a number, or one per player count"),
  }).describe("seats play in order, seat 0 first; with nothing legal a player passes"),
  moves: z.array(move).min(1).max(2),
  influence: z.strictObject({
    directions: z.enum(["hex6", "square4", "square8"]),
    reach: z.union([z.literal("level"), int(1, 6)]).describe("how many tiles a ray goes: its piece's level, or a fixed number"),
    blockedBy: z.enum(["any", "none"]).describe("any: a ray stops before the first piece, of anyone"),
  }).optional().describe("pieces shine rays along the board's lines; needed for scoring.by control"),
  scoring: z.strictObject({
    by: z.enum(["control", "pieces", "levels"]).describe("control: tiles you control (a piece's own tile is yours; an empty tile goes to whoever's rays reach it most, ties and darkness to nobody). pieces: how many you have. levels: the sum of their levels."),
  }),
  win: z.strictObject({ tiebreak: z.array(z.enum(["levels", "pieces"])).max(2).optional() }).describe("the highest score wins; ties go through the tiebreaks in order, then are shared"),
  text: z.strictObject({
    rules: z.array(z.string().max(160)).min(1).max(8).describe("the how-to-play list"),
    coach: z.array(z.string().max(120)).max(4).optional().describe("hints shown in the first game: pick a tile, confirm, result, second turn"),
  }),
  theme: z.strictObject({ dark: palette.optional(), light: palette.optional() }).optional(),
});

// 1.1.0: classic games. Their rules are a small named module in the engine (games/board/src/mods/), chosen here with its options; everything else stays data.
export const RULE_MODULES = ["chess", "draughts", "reversi", "mnk", "ultimate", "go", "mancala", "boxes", "morris"] as const;
const classicGame = z.strictObject({
  v: z.literal(1),
  id: slug,
  name: z.string().min(1).max(40),
  tagline: z.string().max(80).optional(),
  credit: z.string().max(80).optional().describe("who made the game"),
  players: z.strictObject({
    min: z.literal(2), max: z.literal(2),
    names: z.array(z.string().min(1).max(12)).max(2).optional().describe("seat 0 moves first"),
    colors: z.array(hex).length(2).optional().describe("the two sides' piece colours (default: ivory and ink)"),
  }),
  rules: z.strictObject({
    module: z.enum(RULE_MODULES).describe("the engine's rule module: mnk covers tic-tac-toe and gravity line games with options w, h, k, gravity; go has size and komi; draughts has size, flying, menBackward; mancala has pits, seeds; boxes has w, h"),
    options: z.record(z.string().max(16), z.union([z.number(), z.boolean()])).optional().describe("the module's options"),
  }),
  look: z.strictObject({
    squares: z.tuple([hex, hex]).optional().describe("dark and light squares or board wood"),
    frame: hex.optional().describe("the board's edge"),
    accent: hex.optional().describe("highlights and move hints"),
  }).optional(),
  text: z.strictObject({
    rules: z.array(z.string().max(200)).min(1).max(10).describe("the how-to-play list"),
    coach: z.array(z.string().max(120)).max(4).optional(),
  }),
  theme: z.strictObject({ dark: palette.optional(), light: palette.optional() }).optional(),
});

/** A Board game file: a territory game (pieces, rays, scoring in this file) or a classic game (a named rule module in the engine). */
export const boardGame = z.union([territoryGame, classicGame]);
export type BoardGame = z.infer<typeof territoryGame>;
export type ClassicGame = z.infer<typeof classicGame>;
export type AnyBoardGame = z.infer<typeof boardGame>;
export const isClassic = (g: AnyBoardGame): g is ClassicGame => "rules" in g;

/** Turns for every player count, and enough tiles for them. */
function turnProblems(g: BoardGame): string[] {
  const bad: string[] = [];
  if (typeof g.turns.each === "object") for (let n = g.players.min; n <= g.players.max; n++) if (!(String(n) in g.turns.each)) bad.push(`turns.each has no entry for ${n} players`);
  const tiles = g.board.shape === "hex" ? 3 * g.board.radius * (g.board.radius + 1) + 1 : g.board.width * g.board.height;
  const each = typeof g.turns.each === "number" ? g.turns.each : Math.max(...Object.values(g.turns.each));
  if (!g.moves.some((m) => m.on === "empty") && !g.setup?.length) bad.push("nothing can ever be placed: add a move on `empty` or a `setup`");
  if (g.moves.length === 1 && g.moves[0].on === "empty" && each * g.players.max > tiles) bad.push("more turns than tiles: with only an `empty` move the board fills up; add a raise move or lower turns.each");
  return bad;
}

const onBoard = (board: BoardGame["board"], [a, b]: number[]) =>
  board.shape === "hex" ? Math.abs(a) <= board.radius && Math.abs(b) <= board.radius && Math.abs(a + b) <= board.radius : a >= 0 && b >= 0 && a < board.width && b < board.height;

function setupProblems(g: BoardGame): string[] {
  const bad: string[] = [];
  for (const s of g.setup ?? []) {
    const [a, b] = s.at;
    if (!onBoard(g.board, s.at)) bad.push(`setup: [${a}, ${b}] is off the board`);
    if (s.owner >= g.players.max) bad.push(`setup: owner ${s.owner} is above the largest player count`);
    if ((s.level ?? 1) > g.piece.maxLevel) bad.push(`setup: level above piece.maxLevel at [${a}, ${b}]`);
  }
  return bad;
}

/** What the schema can't say: the mistakes in a game that parses. Each names the fix. */
export function boardGameProblems(g: BoardGame): string[] {
  const bad: string[] = [];
  if (g.players.min > g.players.max) bad.push("players.min is above players.max");
  const kinds = g.moves.map((m) => m.on);
  if (new Set(kinds).size !== kinds.length) bad.push("moves: at most one move per `on` (empty, own)");
  if (g.scoring.by === "control" && !g.influence) bad.push("scoring.by control needs an `influence` block: without rays no empty tile is ever controlled");
  const d = g.influence?.directions;
  if (d && (d === "hex6") !== (g.board.shape === "hex")) bad.push(`influence.directions ${d} does not fit a ${g.board.shape} board (hex6 for hex, square4 or square8 for square)`);
  bad.push(...turnProblems(g), ...setupProblems(g));
  if (g.players.colors && g.players.colors.length < g.players.max) bad.push("players.colors needs one colour per seat");
  for (const m of g.moves) if ((m.level ?? 1) > g.piece.maxLevel) bad.push(`move ${m.label}: level above piece.maxLevel`);
  return bad;
}

/** Parse and check a game; `{ ok: true, game }` or `{ ok: false, problems }` in words an author (or an AI) can act on. */
export function parseBoardGame(x: unknown): { ok: true; game: AnyBoardGame } | { ok: false; problems: string[] } {
  const r = (x && typeof x === "object" && "rules" in x ? classicGame : territoryGame).safeParse(x);
  if (!r.success) return { ok: false, problems: r.error.issues.slice(0, 12).map((i) => `${i.path.join(".") || "(game)"}: ${i.message}`) };
  const bad = isClassic(r.data) ? classicProblems(r.data) : boardGameProblems(r.data);
  return bad.length ? { ok: false, problems: bad } : { ok: true, game: r.data };
}

/** What a classic game's schema can't say. */
export function classicProblems(g: ClassicGame): string[] {
  const o = g.rules.options ?? {}, bad: string[] = [], int = (k: string, lo: number, hi: number) => { if (k in o && !(Number.isInteger(o[k]) && (o[k] as number) >= lo && (o[k] as number) <= hi)) bad.push(`rules.options.${k} must be a whole number from ${lo} to ${hi}`); };
  const m = g.rules.module;
  if (m === "go") int("size", 5, 19);
  if (m === "mnk") { int("w", 3, 9); int("h", 3, 9); int("k", 3, 9); }
  if (m === "mancala") { int("pits", 3, 8); int("seeds", 1, 6); }
  if (m === "boxes") { int("w", 2, 8); int("h", 2, 8); }
  if (m === "draughts") int("size", 8, 10);
  if (m === "reversi") int("size", 6, 10);
  if ((m === "draughts" || m === "reversi") && Number(o.size) % 2) bad.push("rules.options.size must be an even number");
  return bad;
}
