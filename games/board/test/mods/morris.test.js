import { describe, expect, it } from "vitest";
import make from "../../src/mods/morris.js";

const g = make();
const c = (x, y) => y * 7 + x;
// board point order used by the module: rings 0..2, eight points each
const order = [];
for (const d of [0, 1, 2]) for (const [x, y] of [[d, d], [3, d], [6 - d, d], [d, 3], [6 - d, 3], [d, 6 - d], [3, 6 - d], [6 - d, 6 - d]]) order.push(c(x, y));
// a core from lists of [x,y] for black (seat 0) and white (seat 1)
const setup = (blacks, whites, t = 0, h = [0, 0]) => {
  const core = g.init();
  blacks.forEach(([x, y]) => (core.b[order.indexOf(c(x, y))] = 1));
  whites.forEach(([x, y]) => (core.b[order.indexOf(c(x, y))] = 2));
  return { ...core, t, h };
};
const has = (core, mv) => g.moves(core).some((m) => m.join() === mv.join());

describe("morris", () => {
  it("has the 24 points on a 7x7 grid", () => {
    const v = g.view(g.init()).cells;
    expect(v).toHaveLength(49);
    expect(v.filter((x) => x.k === "pt")).toHaveLength(24);
    expect(v.filter((x) => x.k === "hole")).toHaveLength(25);
    expect(v[c(3, 3)].k).toBe("hole");
    expect(v[c(3, 0)].k).toBe("pt");
    expect(g.style).toBe("points");
  });
  it("places 9 men each, one cell per move", () => {
    let core = g.init();
    expect(g.moves(core)).toHaveLength(24);
    core = g.play(core, [c(0, 0)]);
    expect(core.h).toEqual([8, 9]);
    expect(g.seat(core)).toBe(1);
    expect(g.moves(core)).toHaveLength(23);
    expect(g.view(core).cells[c(0, 0)].p).toEqual({ s: 0, t: "man" });
    expect(g.view(core).last).toEqual([c(0, 0)]);
    expect(() => g.play(core, [c(0, 0)])).toThrow();
    expect(() => g.play(core, [c(3, 3)])).toThrow();
  });
  it("a mill lets you remove a man that is not in a mill", () => {
    const core = setup([[0, 0], [3, 0]], [[0, 6], [3, 6], [6, 3], [5, 5]], 0, [7, 5]);
    const ms = g.moves(core).filter((m) => m[0] === c(6, 0));
    expect(ms).toHaveLength(4);
    expect(ms.every((m) => m.length === 2)).toBe(true);
    expect(g.moves(core).filter((m) => m[0] !== c(6, 0) && m.length === 2)).toEqual([]);
    const n = g.play(core, [c(6, 0), c(6, 3)]);
    expect(n.b[order.indexOf(c(6, 3))]).toBe(0);
    expect(() => g.play(core, [c(6, 0)])).toThrow();
    expect(() => g.play(core, [c(6, 0), c(1, 1)])).toThrow();
    expect(g.text(core, [c(6, 0), c(6, 3)])).toBe("g7xg4");
  });
  it("men in mills are protected unless every man is in a mill", () => {
    const prot = setup([[0, 0], [3, 0]], [[0, 6], [3, 6], [6, 6], [6, 3]], 0, [7, 5]);
    const ms = g.moves(prot).filter((m) => m[0] === c(6, 0));
    expect(ms.map((m) => m[1]).sort()).toEqual([c(6, 3)]);
    const all = setup([[0, 0], [3, 0]], [[0, 6], [3, 6], [6, 6]], 0, [7, 5]);
    expect(g.moves(all).filter((m) => m[0] === c(6, 0)).map((m) => m[1]).sort()).toEqual([c(0, 6), c(3, 6), c(6, 6)].sort());
  });
  it("moves one step along lines to empty adjacent points", () => {
    const core = setup([[0, 0], [6, 6], [1, 1], [5, 5]], [[3, 6], [6, 0], [5, 1], [1, 5]], 0);
    const from = g.moves(core).filter((m) => m[0] === c(0, 0)).map((m) => m[1]).sort((a, b) => a - b);
    expect(from).toEqual([c(3, 0), c(0, 3)]);
    expect(g.moves(core).filter((m) => m[0] === c(1, 1)).map((m) => m[1]).sort((a, b) => a - b)).toEqual([c(3, 1), c(1, 3)]);
    expect(() => g.play(core, [c(0, 0), c(1, 1)])).toThrow();
    expect(() => g.play(core, [c(0, 0), c(6, 0)])).toThrow();
    expect(g.play(core, [c(0, 0), c(3, 0)]).b[order.indexOf(c(3, 0))]).toBe(1);
    expect(g.text(core, [c(0, 0), c(3, 0)])).toBe("a7-d7");
  });
  it("flies when a player has exactly three men", () => {
    const core = setup([[0, 0], [6, 6], [3, 6]], [[1, 1], [5, 1], [1, 5], [5, 5]], 0);
    expect(has(core, [c(0, 0), c(3, 0)])).toBe(true);
    expect(has(core, [c(0, 0), c(4, 2)])).toBe(true);
    expect(new Set(g.moves(core).filter((m) => m[0] === c(0, 0)).map((m) => m[1])).size).toBe(24 - 7);
    // the other side (four men) does not fly
    const w = { ...core, t: 1 };
    expect(g.moves(w).some((m) => m[0] === c(1, 1) && m[1] === c(6, 0))).toBe(false);
  });
  it("loses with fewer than three men", () => {
    const core = setup([[1, 1], [5, 5], [3, 5]], [[0, 0], [3, 0], [6, 3]], 1);
    const ms = g.moves(core).filter((m) => m.length === 3);
    expect(ms.length).toBeGreaterThan(0);
    const n = g.play(core, ms[0]);
    expect(g.end(n)).toEqual({ winners: [1], score: [2, 3], why: "fewer than three" });
    expect(g.moves(n)).toEqual([]);
  });
  it("loses when blocked after placement", () => {
    const core = setup([[0, 0], [3, 0], [0, 3], [6, 0]], [[1, 3], [0, 6], [6, 3], [3, 2], [5, 5]], 1);
    const n = g.play(core, [c(3, 2), c(3, 1)]);
    expect(g.end(n)).toMatchObject({ winners: [1], why: "no moves" });
  });
  it("draws after 40 plies without a placement or removal", () => {
    const core = { ...setup([[0, 0], [6, 0], [0, 6], [6, 6]], [[1, 1], [5, 1], [1, 5], [5, 5]], 0), q: 39 };
    expect(g.end(core)).toBe(null);
    expect(g.end(g.play(core, [c(0, 0), c(3, 0)]))).toMatchObject({ winners: [0, 1], why: "draw" });
  });
  it("draws on a threefold repetition", () => {
    let core = setup([[0, 0], [6, 0], [0, 6], [6, 6]], [[1, 1], [5, 1], [1, 5], [5, 5]], 0);
    const cycle = [[c(0, 0), c(3, 0)], [c(1, 1), c(3, 1)], [c(3, 0), c(0, 0)], [c(3, 1), c(1, 1)]];
    let plies = 0;
    while (!g.end(core)) core = g.play(core, cycle[plies++ % 4]);
    expect(plies).toBe(9);
    expect(g.end(core).why).toBe("draw");
  });
  it("random playouts finish", () => {
    let seed = 11;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let k = 0; k < 30; k++) {
      let core = g.init(), n = 0;
      while (!g.end(core)) {
        const ms = g.moves(core);
        expect(ms.length).toBeGreaterThan(0);
        core = g.play(core, ms[(rnd() * ms.length) | 0]);
        expect(++n).toBeLessThan(1000);
      }
      expect(typeof g.eval(core, 0)).toBe("number");
      expect(g.end(core).winners.length).toBeGreaterThan(0);
    }
  });
});
