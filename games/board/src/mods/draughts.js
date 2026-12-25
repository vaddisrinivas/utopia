// Draughts / checkers. Options: size (8 or 10), flying (kings slide any distance), menBackward (men may also capture backwards).
// Default = English checkers: dark squares only ((x+y) odd), seat 0 at the bottom moves up, capture is mandatory and a jump chain must be finished
// (not necessarily the longest), a capture chain ends on crowning (when !flying), no moves = loss, 40 plies without a capture or a man move = draw (or 3x repetition).
// Core: { b: cell -> 0 empty | 1 man s0 | 2 man s1 | 3 king s0 | 4 king s1, t: seat to move, q: quiet plies, h: position hashes since the last irreversible move, l: last move }.
// A move is its whole path [from, land1, ...]; captured pieces are the enemies lying between consecutive points.
const DIRS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
const hash = (b, t) => b.reduce((a, v) => (Math.imul(a, 33) + v) | 0, t + 1);

export default function make({ size = 8, flying = false, menBackward = false } = {}) {
  const n = size, rowsEach = n / 2 - 1, owner = (v) => (v - 1) & 1, inb = (x, y) => x >= 0 && y >= 0 && x < n && y < n, crownRow = (s) => (s ? n - 1 : 0);
  const memo = new WeakMap();
  // cells strictly between two points on one diagonal
  const between = (a, z) => {
    const st = Math.sign(((z / n) | 0) - ((a / n) | 0)) * n + Math.sign((z % n) - (a % n)), out = [];
    for (let k = a + st; k !== z; k += st) out.push(k);
    return out;
  };
  // the enemy a piece at (x, y) would jump going (dx, dy): the next cell, or for a flying king the first piece down the line
  const victim = (b, t, x, y, dx, dy, far) => {
    let cx = x + dx, cy = y + dy;
    if (far) while (inb(cx, cy) && !b[cy * n + cx]) { cx += dx; cy += dy; }
    if (!inb(cx, cy)) return null;
    const v = b[cy * n + cx];
    return v && v <= 4 && owner(v) !== t ? [cx, cy] : null;
  };
  const steps = (b, i, king, fwd, out) => {
    const x = i % n, y = (i / n) | 0;
    for (const [dx, dy] of DIRS) {
      if (!king && dy !== fwd) continue;
      for (let sx = x + dx, sy = y + dy; inb(sx, sy) && !b[sy * n + sx]; sx += dx, sy += dy) {
        out.push([i, sy * n + sx]);
        if (!(king && flying)) break;
      }
    }
  };
  const gen = (core) => {
    let out = memo.get(core);
    if (out) return out;
    const b = core.b.slice(), t = core.t, fwd = t ? 1 : -1, caps = [], quiet = [];
    const jump = (x, y, king, path) => {
      let any = false;
      for (const [dx, dy] of DIRS) {
        if (!king && !menBackward && dy !== fwd) continue;
        const at = victim(b, t, x, y, dx, dy, king && flying);
        if (!at) continue;
        const [cx, cy] = at, e = cy * n + cx, v = b[e];
        const crown = !king && cy + dy === crownRow(t);
        for (let lx = cx + dx, ly = cy + dy; inb(lx, ly) && !b[ly * n + lx]; lx += dx, ly += dy) {
          b[e] = 5; any = true; // 5 = captured, still blocks until the chain is over
          const p = [...path, ly * n + lx];
          if ((crown && !flying) || !jump(lx, ly, king, p)) caps.push(p);
          b[e] = v;
          if (!(king && flying)) break;
        }
      }
      return any;
    };
    for (let i = 0; i < n * n; i++) {
      const v = b[i];
      if (!v || v > 4 || owner(v) !== t) continue;
      const king = v > 2;
      b[i] = 0; jump(i % n, (i / n) | 0, king, [i]); b[i] = v;
      if (!caps.length) steps(b, i, king, fwd, quiet);
    }
    out = caps.length ? caps : quiet;
    memo.set(core, out);
    return out;
  };
  const drawn = (c) => c.q >= 40 || c.h.filter((x) => x === c.h[c.h.length - 1]).length >= 3;
  const sq = (i) => "abcdefghij"[i % n] + (n - ((i / n) | 0));
  return {
    cols: n, rows: n, style: "squares",
    init() {
      const b = Array(n * n).fill(0);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if ((x + y) & 1) b[y * n + x] = y < rowsEach ? 2 : y >= n - rowsEach ? 1 : 0;
      return { b, t: 0, q: 0, h: [hash(b, 0)], l: null };
    },
    seat: (c) => c.t,
    moves: (c) => (drawn(c) ? [] : gen(c)),
    play(c, move) {
      const key = move.join();
      if (!gen(c).some((m) => m.join() === key)) throw new Error("illegal move");
      const b = c.b.slice(), from = move[0], to = move[move.length - 1];
      let v = b[from], cap = false;
      b[from] = 0;
      for (let i = 1; i < move.length; i++) for (const k of between(move[i - 1], move[i])) if (b[k]) { b[k] = 0; cap = true; }
      const man = v < 3;
      if (man && ((to / n) | 0) === crownRow(owner(v))) v += 2;
      b[to] = v;
      const reset = cap || man, t = 1 - c.t;
      return { b, t, q: reset ? 0 : c.q + 1, h: reset ? [hash(b, t)] : [...c.h, hash(b, t)], l: move };
    },
    end(c) {
      const score = [0, 0];
      for (const v of c.b) if (v) score[owner(v)]++;
      if (!gen(c).length) return { winners: [1 - c.t], score, why: "no moves" };
      return drawn(c) ? { winners: [0, 1], score, why: "draw" } : null;
    },
    view: (c) => ({
      cells: c.b.map((v, i) => {
        const cell = { k: "sq", c: ((i % n) + ((i / n) | 0)) & 1 ? 0 : 1 };
        if (v) cell.p = { s: owner(v), t: v > 2 ? "king" : "man" };
        return cell;
      }),
      ...(c.l ? { last: c.l } : {}),
    }),
    eval(c, seat) {
      let s = 0;
      c.b.forEach((v, i) => {
        if (!v) return;
        const o = owner(v), adv = o ? (i / n) | 0 : n - 1 - ((i / n) | 0);
        s += (o === seat ? 1 : -1) * (v > 2 ? 180 : 100 + 2 * adv);
      });
      return s;
    },
    text: (c, m) => m.map(sq).join(between(m[0], m[1]).some((k) => c.b[k]) ? "x" : "-"),
  };
}
