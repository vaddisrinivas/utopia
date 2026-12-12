// Ultimate tic-tac-toe on a 9x9 grid (nine 3x3 sub-boards). Seat 0 = x moves first, seat 1 = o.
// The cell you take inside its sub-board sends the opponent to the sub-board at that position; if that board is won or full they may play in any open board.
// Three in a row wins a sub-board; a full sub-board with no line is dead (counts for nobody). Three won sub-boards in a row win the game (why "line").
// If every sub-board is closed with no such line, the seat with more won sub-boards wins (why "boards"); equal = draw.
// Core: { b: cell -> 0 empty | 1 x | 2 o, w: per sub-board -1 open | 0/1 won by seat | 2 dead, t: seat to move, nx: forced sub-board or -1 (free), g: game winner seat or -1, l: last cell }.
// Move: [cell] with cell = y * 9 + x. view() adds `boards` (= w) and `hl: 1` on every legal target.
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const BD = [], LC = [], CELLS = Array.from({ length: 9 }, () => []);
for (let i = 0; i < 81; i++) {
  const x = i % 9, y = (i / 9) | 0, s = ((y / 3) | 0) * 3 + ((x / 3) | 0);
  BD.push(s); LC.push((y % 3) * 3 + (x % 3)); CELLS[s].push(i);
}
// potential of 3-cell lines over `v(i)` in {0 empty, 1 mine, 2 theirs, 3 blocked}: lone marks count, mixed lines are worth nothing
const pot = (v) => LINES.reduce((s, [a, b, c]) => {
  const x = [v(a), v(b), v(c)], m = x.filter((q) => q === 1).length, o = x.filter((q) => q === 2).length;
  return x.includes(3) || (m && o) ? s : s + m * m - o * o;
}, 0);

export default function make() {
  const targets = (c) => {
    const out = [];
    for (const s of c.nx >= 0 ? [c.nx] : [0, 1, 2, 3, 4, 5, 6, 7, 8]) if (c.w[s] < 0) for (const i of CELLS[s]) if (!c.b[i]) out.push(i);
    return out;
  };
  const won = (w, me) => LINES.some((l) => l.every((s) => w[s] === me));
  return {
    cols: 9, rows: 9, style: "ultimate",
    init: () => ({ b: Array(81).fill(0), w: Array(9).fill(-1), t: 0, nx: -1, g: -1, l: -1 }),
    seat: (c) => c.t,
    moves: (c) => (c.g >= 0 ? [] : targets(c).map((i) => [i])),
    play(c, move) {
      const i = move[0];
      if (c.g >= 0 || !(i >= 0 && i < 81) || c.b[i] || c.w[BD[i]] >= 0 || (c.nx >= 0 && BD[i] !== c.nx)) throw new Error("illegal move");
      const b = c.b.slice(), w = c.w.slice(), me = c.t + 1, s = BD[i];
      b[i] = me;
      if (LINES.some((l) => l.every((k) => b[CELLS[s][k]] === me))) w[s] = c.t;
      else if (CELLS[s].every((k) => b[k])) w[s] = 2;
      return { b, w, t: 1 - c.t, nx: w[LC[i]] < 0 ? LC[i] : -1, g: won(w, c.t) ? c.t : -1, l: i };
    },
    end(c) {
      const score = [c.w.filter((v) => v === 0).length, c.w.filter((v) => v === 1).length];
      if (c.g >= 0) return { winners: [c.g], score, why: "line" };
      if (c.w.some((v) => v < 0)) return null;
      return { winners: score[0] === score[1] ? [0, 1] : [score[0] > score[1] ? 0 : 1], score, why: "boards" };
    },
    view(c) {
      const legal = new Set(c.g >= 0 ? [] : targets(c));
      return {
        cells: c.b.map((v, i) => {
          const cell = { k: "sq", c: (((BD[i] % 3) + ((BD[i] / 3) | 0)) & 1) };
          if (v) cell.p = { s: v - 1, t: v === 1 ? "x" : "o" };
          if (legal.has(i)) cell.hl = 1;
          return cell;
        }),
        boards: c.w.slice(),
        ...(c.l >= 0 ? { last: [c.l] } : {}),
      };
    },
    eval(c, seat) {
      const me = seat, rel = (v) => (v === 2 ? 3 : v < 0 ? 0 : v === me ? 1 : 2);
      let s = 30 * pot((k) => rel(c.w[k]));
      for (let k = 0; k < 9; k++) {
        if (c.w[k] === me) s += 20 + (k === 4 ? 10 : 0);
        else if (c.w[k] >= 0 && c.w[k] < 2) s -= 20 + (k === 4 ? 10 : 0);
        else if (c.w[k] < 0) s += 2 * pot((j) => { const v = c.b[CELLS[k][j]]; return v ? (v === me + 1 ? 1 : 2) : 0; });
      }
      return s;
    },
    text: (c, m) => "abcdefghi"[m[0] % 9] + (9 - ((m[0] / 9) | 0)),
  };
}
