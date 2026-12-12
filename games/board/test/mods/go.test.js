import { describe, expect, it } from "vitest";
import make from "../../src/mods/go.js";

const at = (x, y) => y * 9 + x;
// 9x9 core from the top rows of ".xo" (x black, o white); the rest empty
const setup = (rows, t = 0, extra = {}) => {
  const g = make({ size: 9 }), core = g.init();
  rows.forEach((r, y) => [...r].forEach((ch, x) => { core.b[y * 9 + x] = ch === "x" ? 1 : ch === "o" ? 2 : 0; }));
  return { g, core: { ...core, t, ...extra } };
};
const hl = (g, core) => g.view(core).cells.flatMap((x, i) => (x.hl ? [i] : []));

describe("go", () => {
  it("constructs 9, 13 and 19 boards", () => {
    for (const size of [9, 13, 19]) {
      const g = make({ size }), c = g.init();
      expect(g.cols).toBe(size);
      expect(g.view(c).cells.length).toBe(size * size);
      expect(g.moves(c).length).toBe(size * size + 1);
      expect(g.ai).toBe("mcts");
    }
  });
  it("marks star points only when empty", () => {
    const g = make({ size: 9 }), c = g.init();
    expect(hl(g, c)).toEqual([at(2, 2), at(6, 2), at(4, 4), at(2, 6), at(6, 6)]);
    expect(hl(g, g.play(c, [at(4, 4)]))).not.toContain(at(4, 4));
    const g13 = make({ size: 13 });
    expect(hl(g13, g13.init()).length).toBe(5);
    const g19 = make({ size: 19 });
    expect(hl(g19, g19.init()).length).toBe(9);
  });
  it("captures a single stone", () => {
    const { g, core } = setup(["...", ".x.", "xo.", ".x."].map((r) => r), 0);
    const n = g.play(core, [at(2, 2)]);
    expect(n.b[at(1, 2)]).toBe(0);
    expect(g.view(n).last).toEqual([at(2, 2)]);
    expect(g.seat(n)).toBe(1);
  });
  it("captures a group", () => {
    const { g, core } = setup(["ox", "ox"], 0);
    const n = g.play(core, [at(0, 2)]);
    expect([n.b[at(0, 0)], n.b[at(0, 1)]]).toEqual([0, 0]);
  });
  it("forbids suicide", () => {
    const { g, core } = setup([".x", "x"], 1);
    expect(g.moves(core).some((m) => m[0] === at(0, 0))).toBe(false);
    expect(() => g.play(core, [at(0, 0)])).toThrow();
  });
  it("forbids immediate ko recapture", () => {
    const { g, core } = setup([".xo", "xo.o", ".xo"], 0);
    const b = g.play(core, [at(2, 1)]);
    expect(b.b[at(1, 1)]).toBe(0);
    expect(b.ko).toBe(at(1, 1));
    expect(g.moves(b).some((m) => m[0] === at(1, 1))).toBe(false);
    expect(() => g.play(b, [at(1, 1)])).toThrow();
    const a = g.play(g.play(b, [at(8, 8)]), [at(8, 7)]);
    expect(g.moves(a).some((m) => m[0] === at(1, 1))).toBe(true);
  });
  it("ends after two consecutive passes", () => {
    const g = make(), c = g.init();
    const p1 = g.play(c, [-1]);
    expect(g.end(p1)).toBe(null);
    expect(g.end(g.play(g.play(p1, [at(0, 0)]), [-1]))).toBe(null);
    const p2 = g.play(p1, [-1]);
    expect(g.end(p2)).toEqual({ winners: [1], score: [0, 6.5], why: "area score" });
    expect(g.moves(p2)).toEqual([]);
  });
  it("scores area with komi", () => {
    // black owns columns 0-3 (36 points), white columns 4-8 (45 points)
    const { g, core } = setup(Array(9).fill("...xo...."), 0, { ps: 2 });
    expect(g.end(core).score).toEqual([36, 51.5]);
    expect(g.end(core).winners).toEqual([1]);
    const g0 = make({ size: 9, komi: 0 });
    expect(g0.end(core).score).toEqual([36, 45]);
    expect(g0.eval(core, 1)).toBe(9);
  });
  it("names moves", () => {
    const g = make();
    expect(g.text(g.init(), [-1])).toBe("pass");
    expect(g.text(g.init(), [at(0, 8)])).toBe("A1");
    expect(g.text(g.init(), [at(8, 0)])).toBe("J9");
  });
  it("quiet() playouts terminate", () => {
    const g = make({ size: 9 });
    let c = g.init(), i = 0, seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    while (!g.end(c)) {
      const q = g.quiet(c);
      c = g.play(c, q[(rnd() * q.length) | 0]);
      i++;
    }
    expect(i).toBeLessThanOrEqual(9 * 9 * 4);
    expect(g.end(c).why).toBe("area score");
    expect(typeof g.eval(c, 0)).toBe("number");
  });
});
