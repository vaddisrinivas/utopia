import { describe, expect, it } from "vitest";
import make from "../../src/mods/mancala.js";

const g = make();
// ring helpers: seat 0 pits 0..5, store0 6, seat 1 pits 7..12, store1 13
const core = (a, t = 0) => ({ a, t, d: 0, last: -1 });
const bottom = (i) => 8 + 1 + i;

describe("mancala", () => {
  it("lays out a 2x8 grid with stores at the ends", () => {
    const c = g.init(), v = g.view(c).cells;
    expect(g.cols).toBe(8);
    expect(g.rows).toBe(2);
    expect(v[0]).toEqual({ k: "store", n: 0, o: 1 });
    expect(v[15]).toEqual({ k: "store", n: 0, o: 0 });
    expect(v[7].k).toBe("hole");
    expect(v[8].k).toBe("hole");
    expect(v.filter((x) => x.k === "pit" && x.n === 4).length).toBe(12);
  });
  it("starts with six moves for each seat", () => {
    const c = g.init();
    expect(g.moves(c)).toHaveLength(6);
    expect(g.moves(g.play(c, [bottom(1)]))).toHaveLength(6);
    expect(g.moves(c).map((m) => g.text(c, m))).toEqual(["1", "2", "3", "4", "5", "6"]);
  });
  it("sows counter-clockwise, left to right on the bottom", () => {
    const n = g.play(g.init(), [bottom(0)]);
    expect(n.a.slice(0, 7)).toEqual([0, 5, 5, 5, 5, 4, 0]);
    expect(g.seat(n)).toBe(1);
  });
  it("gives an extra turn for ending in the own store", () => {
    const n = g.play(g.init(), [bottom(2)]); // pit 3: 4 seeds reach the store exactly
    expect(n.a[6]).toBe(1);
    expect(g.seat(n)).toBe(0);
  });
  it("skips the opponent's store when sowing around", () => {
    const a = Array(14).fill(0);
    a[0] = 15; a[7] = 1;
    const n = g.play(core(a), [bottom(0)]);
    expect(n.a[13]).toBe(0);
    expect(n.a[6]).toBe(1);
  });
  it("captures from an empty own pit opposite a non-empty pit", () => {
    const a = Array(14).fill(0);
    a[0] = 1; a[3] = 2; a[7] = 1;
    a[11] = 5; // pit 0 lands in empty pit 1, opposite it is ring slot 11
    const n = g.play(core(a), [bottom(0)]);
    expect(n.a[6]).toBe(6);
    expect(n.a[1]).toBe(0);
    expect(n.a[11]).toBe(0);
    expect(g.seat(n)).toBe(1);
  });
  it("does not capture when the opposite pit is empty", () => {
    const a = Array(14).fill(0);
    a[0] = 1; a[3] = 2; a[7] = 1;
    const n = g.play(core(a), [bottom(0)]);
    expect(n.a[1]).toBe(1);
    expect(n.a[6]).toBe(0);
  });
  it("sweeps remaining seeds at the end and decides by store", () => {
    const a = Array(14).fill(0);
    a[5] = 1; a[7] = 3; a[8] = 2; a[6] = 10; a[13] = 4;
    const n = g.play(core(a), [bottom(5)]); // last seed lands in store: extra turn, side empty
    expect(g.moves(n)).toEqual([]);
    expect(g.end(n)).toEqual({ winners: [0], score: [11, 9], why: "store count" });
  });
  it("draws on equal stores", () => {
    const a = Array(14).fill(0);
    a[5] = 1; a[7] = 1; a[6] = 4; a[13] = 4;
    const n = g.play(core(a), [bottom(5)]);
    expect(g.end(n)).toMatchObject({ winners: [0, 1], score: [5, 5] });
  });
  it("rejects illegal moves", () => {
    expect(() => g.play(g.init(), [0])).toThrow();
    expect(() => g.play(g.init(), [1])).toThrow();
    expect(() => g.play(g.init(), [8])).toThrow();
  });
  it("random playouts always finish with 48 seeds in the stores", () => {
    for (const opts of [{}, { pits: 4, seeds: 3 }]) {
      const m = make(opts);
      let seed = 3;
      const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
      for (let k = 0; k < 20; k++) {
        let c = m.init(), i = 0;
        while (!m.end(c)) {
          const mv = m.moves(c);
          c = m.play(c, mv[(rnd() * mv.length) | 0]);
          expect(++i).toBeLessThan(500);
        }
        const e = m.end(c);
        expect(e.score[0] + e.score[1]).toBe((opts.pits ?? 6) * (opts.seeds ?? 4) * 2);
        expect(typeof m.eval(c, 0)).toBe("number");
      }
    }
  });
});
