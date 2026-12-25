// Nine Men's Morris. Core: b[24] holds 0 empty / 1 / 2 (seat+1) per point; h = men still in hand; q = plies since the last placement or removal;
// hs = positions seen since then (3 repeats = draw); e = 0 while playing, else the result { w: winners, why }.
const PTS = [];
for (const d of [0, 1, 2]) for (const [x, y] of [[d, d], [3, d], [6 - d, d], [d, 3], [6 - d, 3], [d, 6 - d], [3, 6 - d], [6 - d, 6 - d]]) PTS.push([x, y]);
const id = (x, y) => PTS.findIndex((p) => p[0] === x && p[1] === y);
// every line of three: the three squares' sides, then the four spokes
const LINES = [];
for (const d of [0, 1, 2]) {
  const lo = d, hi = 6 - d;
  LINES.push([id(lo, lo), id(3, lo), id(hi, lo)], [id(lo, hi), id(3, hi), id(hi, hi)], [id(lo, lo), id(lo, 3), id(lo, hi)], [id(hi, lo), id(hi, 3), id(hi, hi)]);
}
for (const [x, y, dx, dy] of [[3, 0, 0, 1], [3, 4, 0, 1], [0, 3, 1, 0], [4, 3, 1, 0]]) LINES.push([0, 1, 2].map((i) => id(x + i * dx, y + i * dy)));
const MILLS = PTS.map((_, p) => LINES.filter((l) => l.includes(p)));
const ADJ = PTS.map((_, p) => [...new Set(MILLS[p].flatMap((l) => (l.indexOf(p) === 1 ? [l[0], l[2]] : [l[1]])))]);
const CELL = PTS.map(([x, y]) => y * 7 + x);
const POINT = new Map(CELL.map((c, p) => [c, p]));
const inMill = (b, p) => MILLS[p].some((l) => b[l[0]] === b[p] && b[l[1]] === b[p] && b[l[2]] === b[p]);
const count = (b, v) => b.reduce((n, x) => n + (x === v ? 1 : 0), 0);
const name = (c) => "abcdefg"[c % 7] + (7 - ((c / 7) | 0));

export default function make() {
  // the men of seat o that a mill may remove (not in a mill, unless all are)
  const removable = (b, o) => {
    const all = [], free = [];
    for (let p = 0; p < 24; p++) if (b[p] === o + 1) { all.push(p); if (!inMill(b, p)) free.push(p); }
    return free.length ? free : all;
  };
  const targets = (b, p, fly) => (fly ? PTS.map((_, q) => q).filter((q) => !b[q]) : ADJ[p].filter((q) => !b[q]));
  const canMove = (b, s) => {
    const fly = count(b, s + 1) === 3;
    for (let p = 0; p < 24; p++) if (b[p] === s + 1 && targets(b, p, fly).length) return true;
    return false;
  };
  const result = (b, h, s, q, hs) => {
    const o = 1 - s;
    if (count(b, o + 1) + h[o] < 3) return { w: [s], why: "fewer than three" };
    if (!h[o] && !canMove(b, o)) return { w: [s], why: "no moves" };
    if (q >= 40 || hs.filter((k) => k === hs[hs.length - 1]).length >= 3) return { w: [0, 1], why: "draw" };
    return 0;
  };
  const bad = () => { throw new Error("illegal move"); };
  // a man put down or moved to an empty point; moving is to a neighbour, or anywhere with three men left
  const step = (core, b, from, to) => {
    const s = core.t, placing = core.h[s] > 0;
    if (core.e || to === undefined || from === undefined || b[to]) bad();
    if (!placing && (b[from] !== s + 1 || (count(b, s + 1) > 3 && !ADJ[from].includes(to)))) bad();
    if (!placing) b[from] = 0;
    b[to] = s + 1;
  };
  const take = (b, r, o) => {
    if (r === undefined || !removable(b, o).includes(r)) bad();
    b[r] = 0;
  };
  return {
    cols: 7, rows: 7, style: "points",
    init: () => ({ b: new Array(24).fill(0), t: 0, h: [9, 9], q: 0, hs: [], e: 0, last: [] }),
    seat: (core) => core.t,
    moves(core) {
      if (core.e) return [];
      const s = core.t, b = core.b.slice(), out = [], placing = core.h[s] > 0;
      const fly = !placing && count(b, s + 1) === 3;
      const add = (from, to) => {
        const base = from < 0 ? [CELL[to]] : [CELL[from], CELL[to]];
        if (from >= 0) b[from] = 0;
        b[to] = s + 1;
        if (inMill(b, to)) for (const r of removable(b, 1 - s)) out.push([...base, CELL[r]]);
        else out.push(base);
        b[to] = 0;
        if (from >= 0) b[from] = s + 1;
      };
      if (placing) { for (let p = 0; p < 24; p++) if (!b[p]) add(-1, p); }
      else for (let p = 0; p < 24; p++) if (b[p] === s + 1) for (const q of targets(b, p, fly)) add(p, q);
      return out;
    },
    play(core, mv) {
      const s = core.t, placing = core.h[s] > 0, base = placing ? 1 : 2;
      const to = POINT.get(mv[base - 1]), from = placing ? -1 : POINT.get(mv[0]), b = core.b.slice(), h = core.h.slice();
      step(core, b, from, to);
      if (placing) h[s]--;
      const mill = inMill(b, to);
      if (mv.length !== base + (mill ? 1 : 0)) bad();
      if (mill) take(b, POINT.get(mv[base]), 1 - s);
      const irrev = placing || mill, key = b.join("") + (1 - s);
      const hs = irrev ? [key] : [...core.hs, key], q = irrev ? 0 : core.q + 1;
      return { b, t: 1 - s, h, q, hs, e: result(b, h, s, q, hs), last: mv.slice() };
    },
    end(core) {
      if (!core.e) return null;
      return { winners: core.e.w, score: [0, 1].map((s) => count(core.b, s + 1) + core.h[s]), why: core.e.why };
    },
    view: (core) => {
      const cells = Array.from({ length: 49 }, () => ({ k: "hole" }));
      core.b.forEach((v, p) => { cells[CELL[p]] = v ? { k: "pt", p: { s: v - 1, t: "man" } } : { k: "pt" }; });
      return { cells, ...(core.last.length ? { last: core.last } : {}) };
    },
    // men (board + hand) matter most, then men that can step, then two-in-a-line threats
    eval(core, seat) {
      const side = (s) => {
        const b = core.b, v = s + 1;
        let mob = 0, pairs = 0;
        for (let p = 0; p < 24; p++) if (b[p] === v) for (const q of ADJ[p]) if (!b[q]) mob++;
        for (const l of LINES) {
          const mine = (b[l[0]] === v) + (b[l[1]] === v) + (b[l[2]] === v), free = (!b[l[0]]) + (!b[l[1]]) + (!b[l[2]]);
          if (mine === 2 && free === 1) pairs++;
        }
        return 10 * (count(b, v) + core.h[s]) + 0.5 * mob + 2 * pairs;
      };
      return side(seat) - side(1 - seat);
    },
    text(core, mv) {
      const move = core.h[core.t] > 0 ? [mv[0]] : mv.slice(0, 2), x = mv.length > move.length ? "x" + name(mv[mv.length - 1]) : "";
      return move.map(name).join("-") + x;
    },
  };
}
