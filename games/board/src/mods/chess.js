// Chess (public domain rules). Core: { b: 64 ints (0 empty, else color*8 + 1..6 = P N B R Q K; cell = y*8+x, y 0 = rank 8), side, castle: [wK,wQ,bK,bQ], ep: cell | -1, half, full, hist: position keys, last }.
const KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]], DG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], OR = [[1, 0], [-1, 0], [0, 1], [0, -1]], KG = [...DG, ...OR];
const SL = { 3: DG, 4: OR, 5: KG }, VAL = [0, 100, 320, 330, 500, 900, 0], PROMO = [5, 4, 3, 2], LET = "PNBRQK", CK = [[60, 63], [60, 56], [4, 7], [4, 0]];
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const inb = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8;
const name = (i) => "abcdefgh"[i & 7] + (8 - (i >> 3));

const attacked = (b, s, by) => {
  const x = s & 7, y = s >> 3, o = by << 3, dy = by ? -1 : 1;
  for (const dx of [-1, 1]) if (inb(x + dx, y + dy) && b[(y + dy) * 8 + x + dx] === o + 1) return true;
  for (const [dx, dy2] of KN) if (inb(x + dx, y + dy2) && b[(y + dy2) * 8 + x + dx] === o + 2) return true;
  for (const [dx, dy2] of KG) if (inb(x + dx, y + dy2) && b[(y + dy2) * 8 + x + dx] === o + 6) return true;
  for (const ds of [DG, OR]) for (const [dx, dy2] of ds) for (let nx = x + dx, ny = y + dy2; inb(nx, ny); nx += dx, ny += dy2) {
    const q = b[ny * 8 + nx];
    if (q) { if (q >> 3 === by && ((q & 7) === 5 || (q & 7) === (ds === DG ? 3 : 4))) return true; break; }
  }
  return false;
};

// Apply a (pseudo-legal) move to board `b` in place: en passant, castling rook, promotion.
const mv = (b, f, t, pr) => {
  const p = b[f], ty = p & 7;
  if (ty === 1 && !b[t] && (f & 7) !== (t & 7)) b[(f >> 3) * 8 + (t & 7)] = 0;
  if (ty === 6 && Math.abs(t - f) === 2) { if (t > f) { b[f + 1] = b[f + 3]; b[f + 3] = 0; } else { b[f - 1] = b[f - 4]; b[f - 4] = 0; } }
  b[t] = pr == null ? p : (p & 8) | PROMO[pr];
  b[f] = 0;
};

const pseudo = (b, side, cs, ep) => {
  const out = [];
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p || p >> 3 !== side) continue;
    const ty = p & 7, x = i & 7, y = i >> 3;
    if (ty === 1) {
      const d = side ? 1 : -1, y1 = y + d;
      if (y1 < 0 || y1 > 7) continue;
      const add = (to) => { if (y1 === 0 || y1 === 7) for (let k = 0; k < 4; k++) out.push([i, to, k]); else out.push([i, to]); };
      if (!b[y1 * 8 + x]) { add(y1 * 8 + x); if (y === (side ? 1 : 6) && !b[(y1 + d) * 8 + x]) out.push([i, (y1 + d) * 8 + x]); }
      for (const dx of [-1, 1]) if (x + dx >= 0 && x + dx < 8) { const to = y1 * 8 + x + dx, q = b[to]; if ((q && q >> 3 !== side) || to === ep) add(to); }
    } else if (ty === 2 || ty === 6) {
      for (const [dx, dy] of ty === 2 ? KN : KG) if (inb(x + dx, y + dy)) { const to = (y + dy) * 8 + x + dx, q = b[to]; if (!q || q >> 3 !== side) out.push([i, to]); }
      if (ty === 6 && i === (side ? 4 : 60) && (cs[side * 2] || cs[side * 2 + 1]) && !attacked(b, i, 1 - side)) {
        const r = side * 8 + 4, e = 1 - side;
        if (cs[side * 2] && !b[i + 1] && !b[i + 2] && b[i + 3] === r && !attacked(b, i + 1, e)) out.push([i, i + 2]);
        if (cs[side * 2 + 1] && !b[i - 1] && !b[i - 2] && !b[i - 3] && b[i - 4] === r && !attacked(b, i - 1, e)) out.push([i, i - 2]);
      }
    } else {
      for (const [dx, dy] of SL[ty]) for (let nx = x + dx, ny = y + dy; inb(nx, ny); nx += dx, ny += dy) {
        const to = ny * 8 + nx, q = b[to];
        if (!q) { out.push([i, to]); continue; }
        if (q >> 3 !== side) out.push([i, to]);
        break;
      }
    }
  }
  return out;
};

const key = (c) => String.fromCharCode(...c.b, c.side, c.castle[0] | (c.castle[1] << 1) | (c.castle[2] << 2) | (c.castle[3] << 3), c.ep + 1);

// FEN -> core (handy for tests and puzzles).
export const fromFen = (fen) => {
  const [pl, sd, ca, ep, hm, fm] = fen.trim().split(/\s+/), b = [];
  for (const ch of pl.replace(/\//g, "")) { if (/\d/.test(ch)) for (let k = +ch; k--;) b.push(0); else b.push(LET.indexOf(ch.toUpperCase()) + 1 + (ch === ch.toLowerCase() ? 8 : 0)); }
  const core = { b, side: sd === "b" ? 1 : 0, castle: ["K", "Q", "k", "q"].map((c) => ((ca || "").includes(c) ? 1 : 0)), ep: !ep || ep === "-" ? -1 : (8 - +ep[1]) * 8 + "abcdefgh".indexOf(ep[0]), half: +(hm || 0), full: +(fm || 1) };
  core.hist = [key(core)];
  return core;
};

const insufficient = (b) => {
  const rest = [];
  b.forEach((p, i) => { if (p && (p & 7) !== 6) rest.push([p & 7, ((i & 7) + (i >> 3)) & 1]); });
  return !rest.length || (rest.length === 1 && (rest[0][0] === 2 || rest[0][0] === 3)) || rest.every(([t, s]) => t === 3 && s === rest[0][1]);
};

export default function make() {
  const cache = new WeakMap();
  const info = (core) => {
    let r = cache.get(core);
    if (r) return r;
    const { b, side, castle, ep } = core, own = side << 3;
    const l = pseudo(b, side, castle, ep).filter((m) => { const c = b.slice(); mv(c, m[0], m[1], m[2]); return !attacked(c, c.indexOf(own + 6), 1 - side); });
    cache.set(core, r = { l, ck: attacked(b, b.indexOf(own + 6), 1 - side) });
    return r;
  };
  const moves = (core) => info(core).l;
  const same = (m, a) => m[0] === a[0] && m[1] === a[1] && m[2] === a[2];

  return {
    cols: 8, rows: 8, style: "squares",
    init: () => fromFen(START),
    seat: (core) => core.side,
    moves,
    play(core, move) {
      if (!moves(core).some((m) => same(m, move))) throw new Error("illegal move " + move);
      const [f, t, pr] = move, b = core.b.slice(), p = b[f], ty = p & 7, cap = b[t] || (ty === 1 && (f & 7) !== (t & 7));
      mv(b, f, t, pr);
      const castle = core.castle.map((v, i) => (v && !CK[i].includes(f) && !CK[i].includes(t) ? 1 : 0));
      const half = ty === 1 || cap ? 0 : core.half + 1;
      const n = { b, side: 1 - core.side, castle, ep: ty === 1 && Math.abs(t - f) === 16 ? (f + t) / 2 : -1, half, full: core.full + core.side, last: [f, t] };
      n.hist = half ? core.hist.concat(key(n)) : [key(n)];
      return n;
    },
    end(core) {
      const { l, ck } = info(core), done = (winners, score, why) => ({ winners, score, why });
      if (!l.length) return ck ? done([1 - core.side], core.side ? [1, 0] : [0, 1], "checkmate") : done([0, 1], [0.5, 0.5], "stalemate");
      if (insufficient(core.b)) return done([0, 1], [0.5, 0.5], "insufficient material");
      if (core.half >= 100) return done([0, 1], [0.5, 0.5], "fifty-move rule");
      const k = core.hist[core.hist.length - 1];
      if (core.hist.filter((h) => h === k).length >= 3) return done([0, 1], [0.5, 0.5], "repetition");
      return null;
    },
    view(core) {
      const cells = core.b.map((p, i) => { const c = { k: "sq", c: ((i & 7) + (i >> 3)) & 1 ? 0 : 1 }; if (p) c.p = { s: p >> 3, t: LET[(p & 7) - 1] }; return c; });
      const v = { cells };
      if (core.last) v.last = core.last;
      if (info(core).ck) v.check = core.b.indexOf((core.side << 3) + 6);
      return v;
    },
    eval(core, seat) {
      let s = 0;
      core.b.forEach((p, i) => {
        if (!p) return;
        const ty = p & 7, c = p >> 3, x = i & 7, y = i >> 3, cen = 3.5 - Math.max(Math.abs(x - 3.5), Math.abs(y - 3.5));
        const v = VAL[ty] + (ty === 1 ? (c ? y - 1 : 6 - y) * 6 + cen * 3 : ty === 2 ? cen * 10 : ty === 3 ? cen * 5 : 0);
        s += c === seat ? v : -v;
      });
      return s + (core.side === seat ? 1 : -1) * 2 * moves(core).length;
    },
    text(core, m) {
      const ty = core.b[m[0]] & 7;
      if (ty === 6 && Math.abs(m[1] - m[0]) === 2) return m[1] > m[0] ? "O-O" : "O-O-O";
      return name(m[0]) + (core.b[m[1]] || (ty === 1 && (m[0] & 7) !== (m[1] & 7)) ? "x" : "-") + name(m[1]) + (m[2] != null ? "=" + "QRBN"[m[2]] : "");
    },
    pick: (core, prefix) => (prefix.length === 2 && moves(core).some((m) => m.length === 3 && m[0] === prefix[0] && m[1] === prefix[1]) ? ["Queen", "Rook", "Bishop", "Knight"] : null),
  };
}
