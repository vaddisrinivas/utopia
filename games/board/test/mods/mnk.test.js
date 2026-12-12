import { describe, expect, it } from "vitest";
import make from "../../src/mods/mnk.js";

const rng = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
const run = (mod, seq) => seq.reduce((c, i) => mod.play(c, [i]), mod.init());
const ttt = make();
const c4 = make({ w: 7, h: 6, k: 4, gravity: true });

describe("mnk tic-tac-toe", () => {
  it("starts empty with 9 moves", () => {
    const c = ttt.init();
    expect(ttt.moves(c).length).toBe(9);
    expect(ttt.seat(c)).toBe(0);
    expect(ttt.end(c)).toBeNull();
    expect(ttt.cols * ttt.rows).toBe(9);
  });

  it.each([
    ["row", [0, 3, 1, 4, 2], [0, 1, 2]],
    ["column", [0, 1, 3, 4, 6], [0, 3, 6]],
    ["diagonal", [0, 1, 4, 2, 8], [0, 4, 8]],
    ["anti-diagonal", [2, 0, 4, 1, 6], [2, 4, 6]],
  ])("wins by %s and marks the line", (_, seq, line) => {
    const c = run(ttt, seq), v = ttt.view(c);
    expect(ttt.end(c)).toEqual({ winners: [0], score: [1, 0], why: "line" });
    expect(ttt.moves(c)).toEqual([]);
    expect(v.cells.flatMap((x, i) => (x.hl ? [i] : []))).toEqual(line);
    expect(v.last).toEqual([seq[seq.length - 1]]);
    expect(v.cells[seq[0]].p).toEqual({ s: 0, t: "x" });
  });

  it("seat 1 can win; a full board without a line is a draw", () => {
    expect(ttt.end(run(ttt, [0, 3, 1, 4, 8, 5]))).toMatchObject({ winners: [1], why: "line", score: [0, 1] });
    const d = run(ttt, [0, 1, 2, 4, 3, 5, 7, 6, 8]);
    expect(ttt.end(d)).toEqual({ winners: [0, 1], score: [0, 0], why: "full" });
    expect(ttt.view(d).cells.some((x) => x.hl)).toBe(false);
  });

  it("rejects illegal moves and never mutates", () => {
    const c = run(ttt, [4]), snap = JSON.stringify(c);
    expect(() => ttt.play(c, [4])).toThrow();
    expect(() => ttt.play(c, [9])).toThrow();
    ttt.play(c, [0]);
    expect(JSON.stringify(c)).toBe(snap);
    expect(() => ttt.play(run(ttt, [0, 3, 1, 4, 2]), [5])).toThrow();
  });

  it("eval prefers the centre; text names cells", () => {
    expect(ttt.eval(run(ttt, [4]), 0)).toBeGreaterThan(ttt.eval(run(ttt, [1]), 0));
    expect(ttt.eval(run(ttt, [4]), 1)).toBeLessThan(0);
    expect(ttt.text(ttt.init(), [0])).toBe("a3");
  });

  it("random playouts end", () => {
    const r = rng(5);
    for (let g = 0; g < 50; g++) {
      let c = ttt.init();
      while (!ttt.end(c)) { const ms = ttt.moves(c); c = ttt.play(c, ms[(r() * ms.length) | 0]); }
      expect(ttt.end(c).why).toMatch(/line|full/);
    }
  });
});

describe("mnk gravity 7x6 k=4", () => {
  const cols = (seq) => seq.reduce((c, x) => c4.play(c, [x]), c4.init());

  it("offers one move per non-full column using the top-row cell", () => {
    expect(c4.moves(c4.init())).toEqual([0, 1, 2, 3, 4, 5, 6].map((x) => [x]));
    expect(c4.cols).toBe(7);
    expect(c4.rows).toBe(6);
  });

  it("drops to the lowest free cell and takes any cell of the column", () => {
    const c = cols([3, 3]);
    expect(c.b[38]).toBe(1);
    expect(c.b[31]).toBe(2);
    expect(c4.view(c).last).toEqual([31]);
    expect(c4.play(c4.init(), [20]).b[41]).toBe(1);
    expect(c4.view(c).cells[38].p).toEqual({ s: 0, t: "disc" });
  });

  it("a full column is no longer offered or playable", () => {
    const c = cols([0, 0, 0, 0, 0, 0]);
    expect(c.b[0]).toBe(2);
    expect(c4.moves(c).map((m) => m[0])).toEqual([1, 2, 3, 4, 5, 6]);
    expect(() => c4.play(c, [0])).toThrow();
    expect(() => c4.play(c, [35])).toThrow();
  });

  it.each([
    ["vertical", [0, 1, 0, 1, 0, 1, 0], [14, 21, 28, 35]],
    ["horizontal", [0, 0, 1, 1, 2, 2, 3], [35, 36, 37, 38]],
    ["diagonal", [0, 1, 1, 2, 3, 2, 2, 3, 6, 3, 3], [35, 29, 23, 17]],
    ["anti-diagonal", [3, 2, 2, 1, 0, 1, 1, 0, 6, 0, 0], [38, 30, 22, 14]],
  ])("%s four wins", (_, seq, line) => {
    const c = cols(seq);
    expect(c4.end(c)).toMatchObject({ winners: [0], why: "line" });
    expect(c4.moves(c)).toEqual([]);
    expect(c4.view(c).cells.flatMap((x, i) => (x.hl ? [i] : [])).sort((a, b) => a - b)).toEqual(line.sort((a, b) => a - b));
  });

  it("three in a row is not yet a win", () => {
    expect(c4.end(cols([0, 6, 1, 6, 2]))).toBeNull();
  });

  it("a full board without four is a draw", () => {
    const b = Array.from({ length: 42 }, (_, i) => 1 + ((((i % 7) >> 1) + ((i / 7) | 0)) & 1));
    b[6] = 0;
    const c = { b, t: 1, n: 41, l: -1, wl: [] };
    expect(c4.moves(c)).toEqual([[6]]);
    expect(c4.end(c4.play(c, [6]))).toEqual({ winners: [0, 1], score: [0, 0], why: "full" });
  });

  it("eval likes the centre column", () => {
    expect(c4.eval(cols([3]), 0)).toBeGreaterThan(c4.eval(cols([0]), 0));
  });

  it("random playouts end with a consistent result", () => {
    const r = rng(11);
    for (let g = 0; g < 40; g++) {
      let c = c4.init(), plies = 0;
      while (!c4.end(c)) { const ms = c4.moves(c); c = c4.play(c, ms[(r() * ms.length) | 0]); plies++; }
      const e = c4.end(c);
      expect(plies).toBeLessThanOrEqual(42);
      if (e.why === "line") expect(c.wl.length).toBeGreaterThanOrEqual(4);
      else expect(plies).toBe(42);
    }
  });
});

describe("mnk gomoku-sized", () => {
  it("uses stones on large boards", () => {
    const g = make({ w: 9, h: 9, k: 5 });
    expect(g.view(g.play(g.init(), [0])).cells[0].p).toEqual({ s: 0, t: "stone" });
  });
});
