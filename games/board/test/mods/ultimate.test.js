import { describe, expect, it } from "vitest";
import make from "../../src/mods/ultimate.js";

const rng = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
const u = make();
// cell index of local position `loc` (0-8) inside sub-board `bd` (0-8)
const cell = (bd, loc) => (((bd / 3) | 0) * 3 + ((loc / 3) | 0)) * 9 + (bd % 3) * 3 + (loc % 3);
const core = (marks = {}, o = {}) => {
  const c = { ...u.init(), ...o };
  for (const [k, v] of Object.entries(marks)) c.b[k] = v;
  return c;
};
const boardOf = (i) => ((i / 27) | 0) * 3 + (((i % 9) / 3) | 0);

describe("ultimate tic-tac-toe", () => {
  it("is a 9x9 'ultimate' board with 81 opening moves", () => {
    const c = u.init(), v = u.view(c);
    expect([u.cols, u.rows, u.style]).toEqual([9, 9, "ultimate"]);
    expect(u.moves(c).length).toBe(81);
    expect(v.cells.length).toBe(81);
    expect(v.boards).toEqual(Array(9).fill(-1));
    expect(v.cells.every((x) => x.hl === 1 && x.k === "sq")).toBe(true);
    expect(u.end(c)).toBeNull();
  });

  it("sends the opponent to the sub-board matching the cell played", () => {
    const n = u.play(u.init(), [cell(0, 4)]);
    expect(n.nx).toBe(4);
    const ms = u.moves(n);
    expect(ms.length).toBe(9);
    expect(ms.every((m) => boardOf(m[0]) === 4)).toBe(true);
    const v = u.view(n);
    expect(v.cells[cell(0, 4)].p).toEqual({ s: 0, t: "x" });
    expect(v.last).toEqual([cell(0, 4)]);
    expect(v.cells.filter((x) => x.hl).length).toBe(9);
    expect(() => u.play(n, [cell(0, 0)])).toThrow();
    expect(() => u.play(u.init(), [-1])).toThrow();
    expect(u.text(n, [cell(0, 0)])).toBe("a9");
  });

  it("gives a free move when the target board is won or dead", () => {
    const won = core({ [cell(4, 3)]: 1, [cell(4, 4)]: 1, [cell(4, 5)]: 1 }, { w: [-1, -1, -1, -1, 0, -1, -1, -1, -1] });
    const n = u.play(won, [cell(0, 4)]);
    expect(n.nx).toBe(-1);
    expect(u.moves(n).length).toBe(8 * 9 - 1);
    const dead = core({}, { w: [-1, -1, -1, -1, 2, -1, -1, -1, -1] });
    expect(u.play(dead, [cell(8, 4)]).nx).toBe(-1);
    expect(() => u.play(n, [cell(4, 0)])).toThrow();
  });

  it("wins a sub-board with three in a row", () => {
    const c = core({ [cell(0, 0)]: 1, [cell(0, 1)]: 1 }, { nx: 0 });
    const n = u.play(c, [cell(0, 2)]);
    expect(n.w[0]).toBe(0);
    expect(n.nx).toBe(2);
    expect(u.view(n).boards[0]).toBe(0);
    expect(u.moves(n).every((m) => boardOf(m[0]) === 2)).toBe(true);
    expect(u.end(n)).toBeNull();
    const p = u.play(n, [cell(2, 0)]);
    expect(p.nx).toBe(-1); // sent to the won board 0: free choice
    expect(u.moves(p).some((m) => boardOf(m[0]) === 0)).toBe(false);
  });

  it("a full sub-board without a line is dead", () => {
    const x = [1, 2, 1, 1, 2, 2, 2, 1, 1];
    const c = core(Object.fromEntries(x.slice(0, 8).map((v, l) => [cell(0, l), v])), { nx: 0 });
    const n = u.play(c, [cell(0, 8)]);
    expect(n.w[0]).toBe(2);
    expect(n.nx).toBe(8);
    expect(n.g).toBe(-1);
  });

  it("three won sub-boards in a row win the game", () => {
    const c = core({ [cell(2, 0)]: 1, [cell(2, 1)]: 1 }, { nx: 2, w: [0, 0, -1, -1, -1, -1, -1, -1, -1] });
    const n = u.play(c, [cell(2, 2)]);
    expect(u.end(n)).toEqual({ winners: [0], score: [3, 0], why: "line" });
    expect(u.moves(n)).toEqual([]);
    expect(u.view(n).cells.some((x) => x.hl)).toBe(false);
    expect(() => u.play(n, [cell(5, 5)])).toThrow();
  });

  it("dead boards count for nobody toward a line", () => {
    const c = core({ [cell(2, 0)]: 1, [cell(2, 1)]: 1 }, { nx: 2, w: [0, 2, -1, -1, -1, -1, -1, -1, -1] });
    expect(u.end(u.play(c, [cell(2, 2)]))).toBeNull();
  });

  it("finishes on sub-board count when every board is closed", () => {
    const base = (w) => core({}, { w });
    expect(u.end(base([0, 0, 1, 1, 2, 2, 0, 1, 2]))).toEqual({ winners: [0, 1], score: [3, 3], why: "boards" });
    expect(u.end(base([0, 0, 1, 1, 2, 2, 0, 1, 0]))).toMatchObject({ winners: [0], score: [4, 3], why: "boards" });
  });

  it("eval favours the seat that owns sub-boards; input is never mutated", () => {
    const c = core({}, { w: [0, -1, -1, -1, 0, -1, -1, -1, -1] });
    expect(u.eval(c, 0)).toBeGreaterThan(0);
    expect(u.eval(c, 1)).toBeLessThan(0);
    const snap = JSON.stringify(c);
    u.play(c, [cell(1, 1)]);
    expect(JSON.stringify(c)).toBe(snap);
  });

  it("random playouts obey the send rule and end", () => {
    const r = rng(9);
    for (let g = 0; g < 30; g++) {
      let c = u.init(), plies = 0;
      while (!u.end(c)) {
        const ms = u.moves(c);
        expect(ms.length).toBeGreaterThan(0);
        const m = ms[(r() * ms.length) | 0];
        if (c.nx >= 0) expect(boardOf(m[0])).toBe(c.nx);
        else expect(c.w[boardOf(m[0])]).toBe(-1);
        c = u.play(c, m);
        plies++;
      }
      expect(plies).toBeLessThanOrEqual(81);
      expect(u.end(c).why).toMatch(/line|boards/);
    }
  });
});
