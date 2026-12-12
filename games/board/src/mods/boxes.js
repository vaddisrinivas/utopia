// Dots and Boxes. Core: g[] has one slot per grid cell: an edge or a box holds owner+1 once drawn / completed (0 otherwise); s = boxes per seat, r = undrawn edges left.
export default function make({ w = 4, h = 4 } = {}) {
  const cols = 2 * w + 1, rows = 2 * h + 1, N = cols * rows;
  const isEdge = (c) => ((c % cols) + ((c / cols) | 0)) % 2 === 1;
  const edges = [...Array(N).keys()].filter(isEdge);
  const inGrid = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows;
  // the boxes an edge borders, and the four edges around a box
  const around = (c, dx, dy) => [[dx, dy], [-dx, -dy]].map(([a, b]) => [(c % cols) + a, ((c / cols) | 0) + b]).filter(([x, y]) => inGrid(x, y)).map(([x, y]) => y * cols + x);
  const boxesOf = new Map(edges.map((c) => [c, around(c, (c / cols | 0) % 2 === 0 ? 0 : 1, (c / cols | 0) % 2 === 0 ? 1 : 0)]));
  const sides = new Map(edges.flatMap((c) => boxesOf.get(c)).map((b) => [b, [b - cols, b + cols, b - 1, b + 1]]));
  return {
    cols, rows, style: "boxes",
    init: () => ({ g: new Array(N).fill(0), t: 0, s: [0, 0], r: edges.length, last: -1 }),
    seat: (core) => core.t,
    moves: (core) => (core.r ? edges.filter((c) => !core.g[c]).map((c) => [c]) : []),
    play(core, mv) {
      const e = mv[0];
      if (!core.r || !boxesOf.has(e) || core.g[e]) throw new Error("illegal move");
      const g = core.g.slice(), s = core.s.slice();
      g[e] = core.t + 1;
      let got = 0;
      for (const b of boxesOf.get(e)) if (sides.get(b).every((q) => g[q])) { g[b] = core.t + 1; s[core.t]++; got++; }
      return { g, t: got ? core.t : 1 - core.t, s, r: core.r - 1, last: e };
    },
    end(core) {
      if (core.r) return null;
      const [a, b] = core.s;
      return { winners: a > b ? [0] : a < b ? [1] : [0, 1], score: [a, b], why: "boxes" };
    },
    view: (core) => ({
      cells: core.g.map((v, c) => {
        const x = c % cols, y = (c / cols) | 0;
        const cell = { k: x % 2 ? (y % 2 ? "box" : "h") : y % 2 ? "v" : "dot" };
        if (v && cell.k !== "dot") cell.o = v - 1;
        return cell;
      }),
      ...(core.last >= 0 ? { last: [core.last] } : {}),
    }),
    // box lead, plus the boxes with three sides drawn: the seat to move can take them, the other seat's chance to take them is a gift
    eval(core, seat) {
      let three = 0;
      for (const [b, sd] of sides) if (!core.g[b] && sd.reduce((n, q) => n + (core.g[q] ? 1 : 0), 0) === 3) three++;
      return core.s[seat] - core.s[1 - seat] + (core.t === seat ? 0.9 : -0.9) * three;
    },
    text: (_, mv) => `${(mv[0] / cols | 0) % 2 ? "|" : "-"}${mv[0] % cols >> 1},${(mv[0] / cols | 0) >> 1}`,
  };
}
