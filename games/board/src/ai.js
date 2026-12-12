// The AI: deterministic for a given (state, level). Levels: easy, normal, hard.
import { chooseClassic } from "./search.js";
import { applyMove, hash32, legalMoves, light, seatToMove } from "./rules.js";

export const LEVELS = ["easy", "normal", "hard"]; // "normal" is shown as Medium
export const LEVEL_RATING = { easy: 900, normal: 1200, hard: 1500 };

// Margin for `seat`: my tiles minus the best rival's, plus a little reach potential (beacon height).
function evaluate(s, seat) {
  const { score, height } = light(s);
  let rival = -Infinity;
  for (let p = 0; p < s.n; p++) if (p !== seat) rival = Math.max(rival, score[p]);
  const over = s.turn >= s.n * s.turnsEach;
  return score[seat] - rival + (over ? 0 : 0.15 * height[seat]);
}

// Greedy best reply of the next seat to move, by its own margin.
function bestReply(s) {
  const seat = seatToMove(s);
  let best = -Infinity;
  let state = null;
  for (const m of legalMoves(s)) {
    const t = applyMove(s, m);
    const v = evaluate(t, seat);
    if (v > best) {
      best = v;
      state = t;
    }
  }
  return state;
}

/** Choose a move (cell index, or -1 to pass) for the seat to move. */
export function chooseMove(s, level = "normal") {
  if (s.core) return chooseClassic(s, level);
  const seat = seatToMove(s);
  const moves = legalMoves(s);
  if (moves.length === 1) return moves[0];
  const noise = level === "easy" ? 5 : 0;
  let best = -Infinity;
  let pick = moves[0];
  moves.forEach((m, idx) => {
    const t = applyMove(s, m);
    let v;
    if (level === "hard" && t.turn < t.n * t.turnsEach) {
      const r = bestReply(t); // the next seat plays its greedy best, then we judge
      v = evaluate(r || t, seat);
    } else v = evaluate(t, seat);
    // Deterministic tie-break and (for easy) noise from a hash of seed, turn and move.
    const h = hash32(s.seed ^ (s.turn * 2654435761), idx + 1) / 0xffffffff;
    v += h * (noise || 0.001);
    if (v > best) {
      best = v;
      pick = m;
    }
  });
  return pick;
}
