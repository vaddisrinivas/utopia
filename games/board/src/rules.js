// The Board engine's rules: pure, deterministic, no DOM. A game file (schema.ts) is compiled once into a ruleset; every function takes it.
import { makeModule } from "./mods/index.js";
const HEX6 = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const SQ4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const SQ8 = [...SQ4, [1, 1], [-1, 1], [-1, -1], [1, -1]];
const DIRS = { hex6: HEX6, square4: SQ4, square8: SQ8 };

/** Compile a (valid) game file. Cells are listed row by row; `a, b` are axial q, r (hex) or x, y (square). */
export function compile(game) {
  if (game.rules) { // a classic game: its rules are a named module (src/mods), its cells come from the module's grid
    const mod = makeModule(game.rules.module, game.rules.options);
    return { game, mod, n: mod.cols * mod.rows, classic: true };
  }
  const cells = [];
  const index = new Map();
  if (game.board.shape === "hex") {
    const R = game.board.radius;
    for (let r = -R; r <= R; r++) for (let q = -R; q <= R; q++) if (Math.abs(q + r) <= R) (index.set(`${q},${r}`, cells.length), cells.push({ a: q, b: r }));
  } else {
    for (let y = 0; y < game.board.height; y++) for (let x = 0; x < game.board.width; x++) (index.set(`${x},${y}`, cells.length), cells.push({ a: x, b: y }));
  }
  const cellAt = (a, b) => index.get(`${a},${b}`) ?? -1;
  const inf = game.influence;
  const dirs = inf ? DIRS[inf.directions] : [];
  const maxReach = inf ? (inf.reach === "level" ? game.piece.maxLevel : inf.reach) : 0;
  const rays = cells.map((c) =>
    dirs.map(([da, db]) => {
      const out = [];
      let a = c.a;
      let b = c.b;
      for (let k = 0; k < maxReach; k++) {
        a += da;
        b += db;
        const i = cellAt(a, b);
        if (i < 0) break;
        out.push(i);
      }
      return out;
    }),
  );
  const move = (on) => game.moves.find((m) => m.on === on) || null;
  return { game, cells, n: cells.length, cellAt, dirs, rays, maxLevel: game.piece.maxLevel, plant: move("empty"), raise: move("own"), reach: inf ? inf.reach : 0, blockAny: !inf || inf.blockedBy === "any", scoring: game.scoring.by };
}

export const playerCounts = (game) => {
  const out = [];
  for (let n = game.players.min; n <= game.players.max; n++) out.push(n);
  return out;
};
export const turnsEachOf = (game, n) => (game.rules ? 0 : typeof game.turns.each === "number" ? game.turns.each : game.turns.each[String(n)]);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** New game state for `n` seats. Never mutated: applyMove returns a new one. */
export function newGame(rs, n, seed = 1) {
  const g = rs.game;
  if (rs.mod) return { rs, n: 2, seed: seed >>> 0, turnsEach: 0, turn: 0, core: rs.mod.init(), moves: [] };
  if (n < g.players.min || n > g.players.max) throw new Error(`${g.name} is for ${g.players.min} to ${g.players.max} players`);
  const h = new Array(rs.n).fill(0);
  const o = new Array(rs.n).fill(-1);
  for (const s of g.setup || []) {
    const i = rs.cellAt(s.at[0], s.at[1]);
    if (i >= 0 && s.owner < n) (h[i] = s.level || 1), (o[i] = s.owner);
  }
  return { rs, n, seed: seed >>> 0, turnsEach: turnsEachOf(g, n), turn: 0, h, o, moves: [] };
}

export const totalTurns = (s) => s.n * s.turnsEach;
export const isOver = (s) => (s.core ? !!s.rs.mod.end(s.core) : s.turn >= totalTurns(s));
export const seatToMove = (s) => (isOver(s) ? -1 : s.core ? s.rs.mod.seat(s.core) : s.turn % s.n);

/** The move a cell would be for a seat, or null. */
export function moveAt(s, cell, seat = seatToMove(s)) {
  if (seat < 0 || cell < 0 || cell >= s.rs.n || isOver(s)) return null;
  if (s.h[cell] === 0) return s.rs.plant;
  if (s.o[cell] === seat && s.h[cell] < s.rs.maxLevel) return s.rs.raise;
  return null;
}

/** Legal cells for a seat; [-1] (pass) if none. */
export function legalMoves(s, seat = seatToMove(s)) {
  if (s.core) return s.rs.mod.moves(s.core);
  if (seat < 0 || isOver(s)) return [];
  const out = [];
  for (let i = 0; i < s.rs.n; i++) if (moveAt(s, i, seat)) out.push(i);
  return out.length ? out : [-1];
}
export const isLegal = (s, cell, seat = seatToMove(s)) => (s.core ? s.rs.mod.moves(s.core).some((m) => same(m, cell)) : cell === -1 ? legalMoves(s, seat)[0] === -1 : !!moveAt(s, cell, seat));

export function applyMove(s, cell) {
  if (s.core) return { ...s, core: s.rs.mod.play(s.core, cell), turn: s.turn + 1, moves: [...s.moves, cell] };
  const seat = seatToMove(s);
  if (!isLegal(s, cell, seat)) throw new Error(`illegal move ${cell} for seat ${seat}`);
  const h = s.h.slice();
  const o = s.o.slice();
  if (cell >= 0) {
    const m = moveAt(s, cell, seat);
    h[cell] = m.on === "empty" ? m.level || 1 : Math.min(s.rs.maxLevel, h[cell] + (m.add || 1));
    o[cell] = seat;
  }
  return { ...s, h, o, turn: s.turn + 1, moves: [...s.moves, cell] };
}

export function replay(rs, n, seed, moves) {
  let s = newGame(rs, n, seed);
  for (const m of moves) s = applyMove(s, m);
  return s;
}

/**
 * lit[i][seat] = rays of that seat reaching tile i; ctrl[i] = seat showing on tile i (-1 none);
 * score[seat] by the game's scoring rule; height[seat] = total levels; count[seat] = pieces;
 * rays = [{from, to, seat, d, k}] for drawing.
 */
export function light(s) {
  const { rs } = s;
  const lit = Array.from({ length: rs.n }, () => new Array(s.n).fill(0));
  const rays = [];
  for (let i = 0; i < rs.n; i++) {
    if (!s.h[i]) continue;
    const seat = s.o[i];
    const reach = rs.reach === "level" ? s.h[i] : rs.reach;
    rs.dirs.forEach((_, d) => {
      const path = rs.rays[i][d];
      for (let k = 0; k < reach && k < path.length; k++) {
        const c = path[k];
        if (s.h[c] && rs.blockAny) break;
        lit[c][seat] += 1;
        rays.push({ from: i, to: c, seat, d, k });
      }
    });
  }
  const ctrl = new Array(rs.n).fill(-1);
  const control = new Array(s.n).fill(0);
  const height = new Array(s.n).fill(0);
  const count = new Array(s.n).fill(0);
  for (let i = 0; i < rs.n; i++) {
    if (s.h[i]) {
      ctrl[i] = s.o[i];
      height[s.o[i]] += s.h[i];
      count[s.o[i]]++;
    } else {
      let best = 0;
      let who = -1;
      for (let p = 0; p < s.n; p++) {
        if (lit[i][p] > best) (best = lit[i][p]), (who = p);
        else if (lit[i][p] === best && best > 0) who = -1;
      }
      ctrl[i] = who;
    }
    if (ctrl[i] >= 0) control[ctrl[i]]++;
  }
  const score = rs.scoring === "control" ? control : rs.scoring === "pieces" ? count : height;
  return { lit, ctrl, score, height, count, rays };
}

/** Winners (seat list) of a finished state: top score, then the tiebreaks in order, then shared. */
export function winners(s) {
  if (s.core) return s.rs.mod.end(s.core).winners;
  const L = light(s);
  const top = Math.max(...L.score);
  let w = L.score.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
  for (const t of s.rs.game.win.tiebreak || []) {
    if (w.length < 2) break;
    const arr = t === "levels" ? L.height : L.count;
    const best = Math.max(...w.map((i) => arr[i]));
    w = w.filter((i) => arr[i] === best);
  }
  return w;
}

/** Score change if the seat to move played `cell` (for the preview). */
export function preview(s, cell) {
  const seat = seatToMove(s);
  const before = light(s).score;
  const after = light(applyMove(s, cell)).score;
  return { seat, before, after, delta: after[seat] - before[seat] };
}

/** Small deterministic hash, for AI tie-breaks. */
export function hash32(a, b = 0) {
  let x = (a ^ Math.imul(b + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

/** Elo-style rating update. result: 1 win, 0.5 draw, 0 loss. */
export function rate(rating, opponent, result, k = 32) {
  const expected = 1 / (1 + 10 ** ((opponent - rating) / 400));
  return Math.round(rating + k * (result - expected));
}
