// Phones as hands (docs/decisions/0032-play-together-live.md): what each player's phone shows while the laptop shows the board. Pure: a rules state in, a controller layout out
// (the `layout` of the game.live contract: a `pick` area with one dot per tile, placed where the tile is, in the seat's colour; only the seat to move can tap).
import { legalMoves, seatToMove } from "./rules.js";

/** Where a tile sits in a square from 0 to 1 (hex tiles by their axial q, r; square tiles by column and row), kept off the edge so a dot fits. */
export function spots(rs) {
  const pts = rs.cells.map((c) => (rs.game.board.shape === "hex" ? [Math.sqrt(3) * (c.a + c.b / 2), 1.5 * c.b] : [c.a, c.b]));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], span = Math.max(x1 - x0, y1 - y0) || 1;
  return pts.map(([x, y]) => ({ x: +(0.09 + 0.82 * ((x - x0 + (span - (x1 - x0)) / 2) / span)).toFixed(3), y: +(0.09 + 0.82 * ((y - y0 + (span - (y1 - y0)) / 2) / span)).toFixed(3) }));
}

/** The layout for the phone of `seat`: the map with its legal tiles live when it is that seat's turn, dimmed otherwise. `names[i]` is who sits at seat i. */
export function handLayout(rs, state, seat, names, where = spots(rs)) {
  const turn = seatToMove(state);
  const legal = new Set(turn === seat ? legalMoves(state, seat) : []);
  const title = turn < 0 ? "Game over" : turn === seat ? "Your move: tap a tile, tap it again to confirm" : `Waiting for ${names[turn] ?? "the next player"}`;
  return { title, pick: rs.cells.map((_, i) => ({ id: String(i), ...where[i], label: state.h[i] ? String(state.h[i]) : "", ...(state.h[i] ? { c: state.o[i] } : {}), ...(legal.has(i) ? {} : { off: true }) })) };
}
