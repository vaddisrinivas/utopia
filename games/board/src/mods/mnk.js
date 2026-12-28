// m,n,k game: w x h grid, first to get k in a row (horizontal, vertical or diagonal) wins. Options: w=3, h=3, k=3, gravity=false.
// (3,3,3) = tic-tac-toe, (7,6,4,gravity) = connect four, (15,15,5) = gomoku. Pieces: gravity "disc"; else "x" (seat 0) / "o" (seat 1) on tiny boards (w*h <= 9), else "stone".
// Core: { b: cell -> 0 empty | 1 seat 0 | 2 seat 1, t: seat to move, n: pieces placed, l: cell of the last piece (-1 none), wl: winning run of cells (or []) }.
// Move: [cell] on an empty cell; with gravity the move is [top-row cell of a column] (play accepts any cell of the column) and the piece falls to the lowest free cell.
const AX = [[1, 0], [0, 1], [1, 1], [1, -1]];

export default function make({ w = 3, h = 3, k = 3, gravity = false } = {}) {
  const N = w * h, kinds = gravity ? ["disc", "disc"] : N <= 9 ? ["x", "o"] : ["stone", "stone"];
  // every window of k cells on a line, for the heuristic
  const wins = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (const [dx, dy] of AX) {
    const ex = x + dx * (k - 1), ey = y + dy * (k - 1);
    if (ex >= 0 && ex < w && ey >= 0 && ey < h) wins.push(Array.from({ length: k }, (_, i) => (y + dy * i) * w + x + dx * i));
  }
  const weight = Array.from({ length: k + 1 }, (_, i) => 4 ** i);
  const landing = (b, col) => { for (let y = h - 1; y >= 0; y--) if (!b[y * w + col]) return y * w + col; return -1; };
  const run = (b, i, me) => {
    const x = i % w, y = (i / w) | 0;
    for (const [dx, dy] of AX) {
      const cells = [i];
      for (const s of [1, -1]) for (let cx = x + s * dx, cy = y + s * dy; cx >= 0 && cy >= 0 && cx < w && cy < h && b[cy * w + cx] === me; cx += s * dx, cy += s * dy) cells.push(cy * w + cx);
      if (cells.length >= k) return cells;
    }
    return [];
  };
  return {
    cols: w, rows: h, style: "squares",
    init: () => ({ b: Array(N).fill(0), t: 0, n: 0, l: -1, wl: [] }),
    seat: (c) => c.t,
    tap: (i) => (gravity ? i % w : i), // with gravity a tap anywhere in a column is that column's move
    moves(c) {
      if (c.wl.length || c.n === N) return [];
      const out = [];
      if (gravity) { for (let x = 0; x < w; x++) if (!c.b[x]) out.push([x]); } else c.b.forEach((v, i) => { if (!v) out.push([i]); });
      return out;
    },
    play(c, move) {
      if (c.wl.length) throw new Error("game over");
      const i = gravity ? landing(c.b, move[0] % w) : move[0];
      if (i < 0 || c.b[i] || !(i < N)) throw new Error("illegal move");
      const b = c.b.slice(), me = c.t + 1;
      b[i] = me;
      return { b, t: 1 - c.t, n: c.n + 1, l: i, wl: run(b, i, me) };
    },
    end(c) {
      if (c.wl.length) return { winners: [1 - c.t], score: c.t ? [1, 0] : [0, 1], why: "line" };
      return c.n === N ? { winners: [0, 1], score: [0, 0], why: "full" } : null;
    },
    view(c) {
      const hl = new Set(c.wl);
      return {
        cells: c.b.map((v, i) => {
          const cell = { k: "sq", c: 0 };
          if (v) cell.p = { s: v - 1, t: kinds[v - 1] };
          if (hl.has(i)) cell.hl = 1;
          return cell;
        }),
        ...(c.l >= 0 ? { last: [c.l] } : {}),
      };
    },
    eval(c, seat) {
      const me = seat + 1;
      let s = 0;
      for (const win of wins) {
        let a = 0, o = 0;
        for (const i of win) { const v = c.b[i]; if (v === me) a++; else if (v) o++; }
        if (!o) s += weight[a]; else if (!a) s -= weight[o];
      }
      return s;
    },
    text: (c, m) => (gravity ? `col ${(m[0] % w) + 1}` : `${"abcdefghijklmnopqrstuvwxyz"[m[0] % w] ?? m[0] % w}${h - ((m[0] / w) | 0)}`),
  };
}
