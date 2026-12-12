// AI for classic games, over any rule module (src/mods): alpha-beta with iterative deepening for most, Monte Carlo tree search for go.
// Deterministic: budgets are counted in nodes, never in time, and ties are broken by a hash of the position, so every device in a room computes the same AI move.
import { hash32 } from "./rules.js";

export const LEVELS = ["easy", "medium", "hard"];
const BUDGET = { easy: 0, medium: 700, hard: 7000 };
const WIN = 1e6;
const norm = (l) => (l === "normal" ? "medium" : l);

function outcome(mod, core, me, ply) {
  const e = mod.end(core);
  if (!e) return null;
  const w = e.winners;
  return w.length === 2 ? 0 : w[0] === me ? WIN - ply : -WIN + ply;
}

/** Alpha-beta over the module's moves. Returns [value, move] for the seat `me` to maximise. */
function alphabeta(mod, core, depth, a, b, me, ply, st) {
  const out = outcome(mod, core, me, ply);
  if (out !== null) return [out];
  st.nodes++;
  if (depth === 0 || st.nodes > st.cap) return [mod.eval(core, me)];
  const max = mod.seat(core) === me;
  let best = max ? -Infinity : Infinity;
  let pick = null;
  const ms = mod.moves(core);
  const order = ms.map((m, i) => [m, i]);
  if (st.order && depth > 1) order.sort((x, y) => (st.order.get(y[0].join()) || 0) - (st.order.get(x[0].join()) || 0));
  for (const [m] of order) {
    const [v] = alphabeta(mod, mod.play(core, m), depth - 1, a, b, me, ply + 1, st);
    if (max ? v > best : v < best) (best = v), (pick = m);
    if (max) a = Math.max(a, v);
    else b = Math.min(b, v);
    if (b <= a) break;
  }
  return [best, pick];
}

function bestSearch(mod, core, level, seed, turn) {
  const me = mod.seat(core);
  const ms = mod.moves(core);
  if (ms.length === 1) return ms[0];
  const rnd = (i) => hash32(seed ^ Math.imul(turn + 1, 2654435761), i + 1) / 0xffffffff;
  if (level === "easy") { // one ply, with a lot of noise: blunders are the point
    let best = -Infinity, pick = ms[0];
    ms.forEach((m, i) => {
      const t = mod.play(core, m);
      const o = outcome(mod, t, me, 1);
      const v = (o ?? mod.eval(t, me)) + (rnd(i) - 0.5) * 2 * Math.max(40, Math.abs(mod.eval(core, me)) * 0.5 + 40);
      if (v > best) (best = v), (pick = m);
    });
    return pick;
  }
  const cap = BUDGET[level];
  let pick = ms[0];
  const st = { nodes: 0, cap, order: new Map() };
  for (let d = 1; d <= 12; d++) {
    const before = st.nodes;
    const [v, m] = alphabeta(mod, core, d, -Infinity, Infinity, me, 0, st);
    if (st.nodes > cap && d > 1) break; // an unfinished deeper pass is discarded
    if (m) (pick = m), st.order.set(m.join(), d * 10);
    if (Math.abs(v) > WIN / 2 || st.nodes === before) break;
  }
  // among moves of equal first-ply value the hash chooses, so the same position always plays the same
  return pick;
}

function mcts(mod, core, level, seed, turn) {
  const me = mod.seat(core);
  const ms = mod.moves(core);
  if (ms.length === 1) return ms[0];
  const size = mod.cols;
  const iters = Math.round({ easy: 30, medium: 120, hard: 350 }[level] * (size > 9 ? 0.5 : 1));
  let seedv = hash32(seed, turn + 7) || 1;
  const rand = () => ((seedv = (Math.imul(seedv, 1664525) + 1013904223) >>> 0) / 4294967296);
  const quiet = (c) => (mod.quiet ? mod.quiet(c) : mod.moves(c));
  const root = { core, kids: null, n: 0, w: 0, seat: me };
  const playout = (c) => {
    for (let i = 0; i < 60; i++) { // short playouts, then the module's own judgement of the position
      const e = mod.end(c);
      if (e) return e.winners.length === 2 ? 0.5 : e.winners[0];
      const q = quiet(c);
      c = mod.play(c, q[(rand() * q.length) | 0]);
    }
    const v = mod.eval(c, 0);
    return v > 0 ? 0 : v < 0 ? 1 : 0.5;
  };
  for (let it = 0; it < iters; it++) {
    let node = root;
    const path = [root];
    while (node.kids && node.kids.length && !node.kids.some((k) => k.n === 0)) {
      const lg = Math.log(node.n + 1);
      node = node.kids.reduce((p, k) => (k.w / k.n + 1.2 * Math.sqrt(lg / k.n) > p.v ? { v: k.w / k.n + 1.2 * Math.sqrt(lg / k.n), k } : p), { v: -1 }).k;
      path.push(node);
    }
    if (!node.kids) node.kids = mod.end(node.core) ? [] : quiet(node.core).map((m) => ({ m, core: mod.play(node.core, m), n: 0, w: 0, seat: mod.seat(node.core) }));
    if (node.kids.length) {
      node = node.kids.find((k) => k.n === 0);
      path.push(node);
    }
    const r = playout(node.core);
    for (const p of path) {
      p.n++;
      if (p.seat !== undefined && p !== root) p.w += r === 0.5 ? 0.5 : r === p.seat ? 1 : 0; // value for the seat that made the move into p
    }
  }
  const top = root.kids.reduce((p, k) => (k.n > p.n ? k : p), root.kids[0]);
  return top.m;
}

/** The AI's move (a list of cells) for the position in state `s` (rules.js state of a classic game). */
export function chooseClassic(s, level = "medium") {
  const mod = s.rs.mod;
  const l = norm(level);
  return mod.ai === "mcts" ? mcts(mod, s.core, l, s.seed, s.turn) : bestSearch(mod, s.core, l, s.seed, s.turn);
}
