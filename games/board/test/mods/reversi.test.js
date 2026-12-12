import { describe, expect, it } from "vitest";
import make from "../../src/mods/reversi.js";

const rng = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
const at = (x, y) => y * 8 + x;
const put = (pieces, t = 0, fill = 0) => {
  const b = Array(64).fill(fill);
  for (const [k, v] of Object.entries(pieces)) b[k] = v;
  return { b, t, l: -1 };
};
const r = make();

describe("reversi", () => {
  it("opens with four moves for black", () => {
    const c = r.init();
    expect(r.moves(c).map((m) => m[0]).sort((a, b) => a - b)).toEqual([at(4, 2), at(5, 3), at(2, 4), at(3, 5)]);
    expect(c.b.filter((v) => v === 1).length).toBe(2);
    expect(r.view(c).cells[at(3, 3)]).toEqual({ k: "sq", c: 0, p: { s: 0, t: "disc" } });
    expect(r.end(c)).toBeNull();
  });

  it("plays and flips, input untouched", () => {
    const c = r.init(), snap = JSON.stringify(c), n = r.play(c, [at(4, 2)]);
    expect(JSON.stringify(c)).toBe(snap);
    expect(n.b.filter((v) => v === 1).length).toBe(4);
    expect(n.b[at(4, 3)]).toBe(1);
    expect(n.t).toBe(1);
    expect(r.view(n).last).toEqual([at(4, 2)]);
    expect(() => r.play(c, [0])).toThrow();
    expect(() => r.play(c, [-1])).toThrow();
  });

  it("flips in several directions at once", () => {
    const c = put({ [at(4, 3)]: 2, [at(3, 4)]: 2, [at(4, 4)]: 2, [at(5, 3)]: 1, [at(3, 5)]: 1, [at(5, 5)]: 1, [at(3, 3)]: 0 });
    const n = r.play(c, [at(3, 3)]);
    for (const [x, y] of [[3, 3], [4, 3], [3, 4], [4, 4], [5, 3], [3, 5], [5, 5]]) expect(n.b[at(x, y)]).toBe(1);
    expect(n.b.filter((v) => v === 2).length).toBe(0);
  });

  it("passes when only the opponent can move, then ends when neither can", () => {
    const c = put({ 0: 2, 1: 1 });
    expect(r.moves(c)).toEqual([[-1]]);
    expect(r.end(c)).toBeNull();
    const p = r.play(c, [-1]);
    expect(p.t).toBe(1);
    expect(r.moves(p)).toEqual([[2]]);
    const n = r.play(p, [2]);
    expect(r.moves(n)).toEqual([]);
    expect(r.end(n)).toEqual({ winners: [1], score: [0, 3], why: "no moves" });
  });

  it("a full board ends on disc count; equal is a draw", () => {
    const c = put({ 0: 0, 1: 2 }, 0, 1);
    const n = r.play(c, [0]);
    expect(r.end(n)).toEqual({ winners: [0], score: [64, 0], why: "full" });
    const half = put({}, 0, 1);
    for (let i = 0; i < 64; i++) if (i % 8 >= 4) half.b[i] = 2;
    expect(r.end(half)).toEqual({ winners: [0, 1], score: [32, 32], why: "full" });
  });

  it("eval likes corners and discs", () => {
    const base = put({ [at(3, 3)]: 1, [at(4, 3)]: 2 });
    const corner = put({ [at(3, 3)]: 1, [at(4, 3)]: 2, 0: 1 });
    expect(r.eval(corner, 0)).toBeGreaterThan(r.eval(base, 0));
    expect(r.eval(corner, 1)).toBeLessThan(r.eval(base, 1));
    expect(r.text(r.init(), [at(3, 2)])).toBe("d6");
    expect(r.text(r.init(), [-1])).toBe("pass");
  });

  it.each([8, 6])("random playouts finish (size %i)", (size) => {
    const mod = make({ size }), rnd = rng(3);
    for (let g = 0; g < 10; g++) {
      let c = mod.init(), plies = 0;
      while (!mod.end(c)) {
        const ms = mod.moves(c);
        expect(ms.length).toBeGreaterThan(0);
        c = mod.play(c, ms[(rnd() * ms.length) | 0]);
        expect(++plies).toBeLessThan(size * size * 2);
      }
      const e = mod.end(c);
      expect(e.score[0] + e.score[1]).toBeLessThanOrEqual(size * size);
    }
  });
});
