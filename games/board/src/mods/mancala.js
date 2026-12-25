// Kalah. The core keeps the seeds as a ring a[] sown counter-clockwise: seat s owns ring slots s*(P+1) .. s*(P+1)+P-1 (its pits) and s*(P+1)+P (its store).
// Seat 0's pits run left to right along the bottom row into its store at the right end; seat 1's run right to left along the top row into its store at the left end.
export default function make({ pits: P = 6, seeds = 4 } = {}) {
  const R = 2 * P + 2, cols = P + 2, W = P + 1;
  const store = (s) => s * W + P;
  // ring slot -> cell index, and back
  const cellOf = Array.from({ length: R }, (_, r) => (r < P ? cols + r + 1 : r === P ? cols + P + 1 : r < R - 1 ? R - 1 - r : 0));
  const slotOf = new Map(cellOf.map((c, r) => [c, r]));
  // a side with no seeds in its pits: sweep the rest into the stores, game over
  const side = (a, s) => a.slice(s * W, s * W + P).reduce((x, y) => x + y, 0);
  // one seed a slot counter-clockwise from r, past the other store; returns where the last one fell
  const sow = (a, r, skip) => {
    let n = a[r], p = r;
    a[r] = 0;
    while (n > 0) {
      p = (p + 1) % R;
      if (p === skip) continue;
      a[p]++;
      n--;
    }
    return p;
  };
  // the last seed in an empty pit of your own takes it and what faces it
  const capture = (a, p, s) => {
    if (p < s * W || p >= s * W + P || a[p] !== 1) return;
    const o = (1 - s) * W + P - 1 - (p - s * W);
    if (a[o] > 0) { a[store(s)] += a[o] + 1; a[o] = a[p] = 0; }
  };
  const sweep = (a) => { for (const q of [0, 1]) for (let i = 0; i < P; i++) { a[store(q)] += a[q * W + i]; a[q * W + i] = 0; } };
  const playable = (core, r) => !core.d && r !== undefined && r >= core.t * W && r < core.t * W + P && core.a[r] !== 0;
  return {
    cols, rows: 2, style: "pits",
    init: () => ({ a: Array.from({ length: R }, (_, r) => (r % W === P ? 0 : seeds)), t: 0, d: 0, last: -1 }),
    seat: (core) => core.t,
    moves(core) {
      if (core.d) return [];
      const out = [];
      for (let i = 0; i < P; i++) if (core.a[core.t * W + i] > 0) out.push([cellOf[core.t * W + i]]);
      return out;
    },
    play(core, mv) {
      const r = slotOf.get(mv[0]), s = core.t;
      if (!playable(core, r)) throw new Error("illegal move");
      const a = core.a.slice(), p = sow(a, r, store(1 - s)), again = p === store(s);
      if (!again) capture(a, p, s);
      const d = side(a, 0) === 0 || side(a, 1) === 0 ? 1 : 0;
      if (d) sweep(a);
      return { a, t: again ? s : 1 - s, d, last: mv[0] };
    },
    end(core) {
      if (!core.d) return null;
      const sc = [core.a[store(0)], core.a[store(1)]];
      return { winners: sc[0] > sc[1] ? [0] : sc[0] < sc[1] ? [1] : [0, 1], score: sc, why: "store count" };
    },
    view: (core) => {
      const cells = Array.from({ length: cols * 2 }, () => ({ k: "hole" }));
      core.a.forEach((n, r) => { cells[cellOf[r]] = r % W === P ? { k: "store", n, o: (r / W) | 0 } : { k: "pit", n }; });
      return { cells, ...(core.last >= 0 ? { last: [core.last] } : {}) };
    },
    eval(core, seat) {
      const o = 1 - seat;
      return core.a[store(seat)] - core.a[store(o)] + 0.5 * (side(core.a, seat) - side(core.a, o));
    },
    text: (_, mv) => String((slotOf.get(mv[0]) % W) + 1),
  };
}
