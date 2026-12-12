// Reversi / Othello. Options: size (even, default 8). Seat 0 = black (moves first), seat 1 = white.
// Start (standard): black on d5 and e4, white on d4 and e5 (rank 1 at the bottom), i.e. 8x8 cells 27 and 36 black, 28 and 35 white; other sizes use their centre 2x2 the same way.
// Core: { b: cell -> 0 empty | 1 black | 2 white, t: seat to move, l: last placed cell }. A move is [cell]; a pass is [-1] (only when the mover has no placement but the opponent has one).
const DIRS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

export default function make({ size = 8 } = {}) {
  const n = size, N = n * n;
  // cells flipped by `me` placing at i (empty array = illegal)
  const flips = (b, i, me) => {
    const x = i % n, y = (i / n) | 0, out = [];
    if (b[i]) return out;
    for (const [dx, dy] of DIRS) {
      let cx = x + dx, cy = y + dy, run = [];
      while (cx >= 0 && cy >= 0 && cx < n && cy < n && b[cy * n + cx] === 3 - me) { run.push(cy * n + cx); cx += dx; cy += dy; }
      if (run.length && cx >= 0 && cy >= 0 && cx < n && cy < n && b[cy * n + cx] === me) out.push(...run);
    }
    return out;
  };
  const place = (b, me) => { const out = []; for (let i = 0; i < N; i++) if (!b[i] && flips(b, i, me).length) out.push(i); return out; };
  const count = (b, me) => { let c = 0; for (let i = 0; i < N; i++) if (b[i] === me) c++; return c; };
  const corners = [0, n - 1, N - n, N - 1];
  const moves = (c) => {
    const me = c.t + 1, mine = place(c.b, me);
    if (mine.length) return mine.map((i) => [i]);
    return place(c.b, 3 - me).length ? [[-1]] : [];
  };
  return {
    cols: n, rows: n, style: "squares",
    init() {
      const b = Array(N).fill(0), h = n / 2;
      b[(h - 1) * n + h - 1] = b[h * n + h] = 1;
      b[(h - 1) * n + h] = b[h * n + h - 1] = 2;
      return { b, t: 0, l: -1 };
    },
    seat: (c) => c.t,
    moves,
    play(c, move) {
      const i = move[0], me = c.t + 1, b = c.b.slice();
      if (i === -1) {
        if (moves(c)[0]?.[0] !== -1) throw new Error("illegal pass");
        return { b, t: 1 - c.t, l: -1 };
      }
      const f = flips(b, i, me);
      if (!f.length) throw new Error("illegal move");
      b[i] = me;
      for (const k of f) b[k] = me;
      return { b, t: 1 - c.t, l: i };
    },
    end(c) {
      if (moves(c).length) return null;
      const score = [count(c.b, 1), count(c.b, 2)];
      return { winners: score[0] === score[1] ? [0, 1] : [score[0] > score[1] ? 0 : 1], score, why: score[0] + score[1] === N ? "full" : "no moves" };
    },
    view: (c) => ({
      cells: c.b.map((v) => (v ? { k: "sq", c: 0, p: { s: v - 1, t: "disc" } } : { k: "sq", c: 0 })),
      ...(c.l >= 0 ? { last: [c.l] } : {}),
    }),
    eval(c, seat) {
      const me = seat + 1, b = c.b;
      let s = count(b, me) - count(b, 3 - me);
      for (const k of corners) s += b[k] === me ? 25 : b[k] ? -25 : 0;
      return s + 3 * (place(b, me).length - place(b, 3 - me).length);
    },
    text: (c, m) => (m[0] < 0 ? "pass" : "abcdefghijkl"[m[0] % n] + (n - ((m[0] / n) | 0))),
  };
}
