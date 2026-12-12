// Go: area (Chinese) scoring, simple ko, suicide illegal, two passes end it. Board b[] holds 0 empty, 1 black (seat 0), 2 white (seat 1).
// quiet(core) is moves() minus own-eye fills (and minus pass unless nothing else): the MCTS uses it for playouts.
const LETTERS = "ABCDEFGHJKLMNOPQRST";
const stars = (n) => {
  if (n === 9) return [[2, 2], [2, 6], [4, 4], [6, 2], [6, 6]];
  const a = 3, m = n >> 1, z = n - 1 - a;
  return n === 13 ? [[a, a], [a, z], [m, m], [z, a], [z, z]] : [a, m, z].flatMap((y) => [a, m, z].map((x) => [x, y]));
};

export default function make({ size: n = 9, komi = 6.5 } = {}) {
  const N = n * n;
  const nb = Array.from({ length: N }, (_, c) => {
    const x = c % n, y = (c / n) | 0, o = [];
    if (y > 0) o.push(c - n);
    if (x > 0) o.push(c - 1);
    if (x < n - 1) o.push(c + 1);
    if (y < n - 1) o.push(c + n);
    return o;
  });
  const star = new Set(stars(n).map(([x, y]) => y * n + x));
  const limit = N * 4; // a safety cap so no game runs forever

  // the group holding c: its stones and its liberty count
  const group = (b, c) => {
    const col = b[c], seen = [c], st = [c], libs = new Set();
    while (st.length) for (const q of nb[st.pop()]) {
      if (b[q] === 0) libs.add(q);
      else if (b[q] === col && !seen.includes(q)) { seen.push(q); st.push(q); }
    }
    return [seen, libs.size];
  };
  // try a stone of seat s at c: { b, ko } or null when illegal
  const attempt = (core, c, s) => {
    const b = core.b;
    if (b[c] !== 0 || c === core.ko) return null;
    const nbd = b.slice(), me = s + 1, you = 2 - s;
    nbd[c] = me;
    let cap = 0, capAt = -1;
    for (const q of nb[c]) if (nbd[q] === you) {
      const [g, l] = group(nbd, q);
      if (l === 0) { for (const k of g) nbd[k] = 0; cap += g.length; capAt = g[0]; }
    }
    const [g, l] = group(nbd, c);
    if (l === 0) return null;
    return { b: nbd, ko: cap === 1 && g.length === 1 && l === 1 ? capAt : -1 };
  };
  const score = (b) => {
    const t = [0, 0, 0], seen = new Uint8Array(N);
    for (let c = 0; c < N; c++) {
      if (b[c]) t[b[c]]++;
      else if (!seen[c]) {
        let borders = 0, size = 0;
        const st = [c];
        seen[c] = 1;
        while (st.length) {
          const p = st.pop();
          size++;
          for (const q of nb[p]) {
            if (b[q]) borders |= b[q];
            else if (!seen[q]) { seen[q] = 1; st.push(q); }
          }
        }
        if (borders === 1 || borders === 2) t[borders] += size;
      }
    }
    return [t[1], t[2] + komi];
  };
  const over = (core) => core.ps >= 2 || core.m >= limit;
  return {
    cols: n, rows: n, style: "points", ai: "mcts",
    init: () => ({ b: new Array(N).fill(0), t: 0, ps: 0, ko: -1, m: 0, last: -1 }),
    seat: (core) => core.t,
    moves(core) {
      if (over(core)) return [];
      const out = [];
      for (let c = 0; c < N; c++) if (core.b[c] === 0 && attempt(core, c, core.t)) out.push([c]);
      out.push([-1]);
      return out;
    },
    quiet(core) {
      if (over(core)) return [];
      const me = core.t + 1, out = [];
      for (let c = 0; c < N; c++) {
        if (core.b[c] !== 0 || nb[c].every((q) => core.b[q] === me) || !attempt(core, c, core.t)) continue;
        out.push([c]);
      }
      return out.length ? out : [[-1]];
    },
    play(core, mv) {
      const c = mv[0];
      if (over(core)) throw new Error("game over");
      const next = { t: 1 - core.t, m: core.m + 1 };
      if (c === -1) return { ...core, ...next, ps: core.ps + 1, ko: -1, last: -1 };
      const r = c >= 0 && c < N && attempt(core, c, core.t);
      if (!r) throw new Error("illegal move");
      return { b: r.b, ps: 0, ko: r.ko, last: c, ...next };
    },
    end(core) {
      if (!over(core)) return null;
      const sc = score(core.b);
      return { winners: sc[0] > sc[1] ? [0] : sc[0] < sc[1] ? [1] : [0, 1], score: sc, why: "area score" };
    },
    view: (core) => ({
      cells: core.b.map((v, c) => {
        const cell = { k: "pt" };
        if (v) cell.p = { s: v - 1, t: "stone" };
        else if (star.has(c)) cell.hl = 1;
        return cell;
      }),
      ...(core.last >= 0 ? { last: [core.last] } : {}),
    }),
    eval(core, seat) {
      const [a, b] = score(core.b);
      return seat === 0 ? a - b : b - a;
    },
    text: (_, mv) => (mv[0] < 0 ? "pass" : LETTERS[mv[0] % n] + (n - ((mv[0] / n) | 0))),
  };
}
