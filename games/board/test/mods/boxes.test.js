import { describe, expect, it } from "vitest";
import make from "../../src/mods/boxes.js";

// 2x2-box game: 5x5 grid. Box (1,1) = cell 6 has sides 1 (top), 11 (left), 13 (right), 21? no: 6 -> 1, 11, 13, 16
const g = make({ w: 2, h: 2 });
const C = 5;
const play = (core, ...cells) => cells.reduce((c, e) => g.play(c, [e]), core);

describe("boxes", () => {
  it("has the right grid and edge counts", () => {
    const m = make(), c = m.init(), v = m.view(c).cells;
    expect([m.cols, m.rows, m.style]).toEqual([9, 9, "boxes"]);
    expect(v.filter((x) => x.k === "dot")).toHaveLength(25);
    expect(v.filter((x) => x.k === "h")).toHaveLength(20);
    expect(v.filter((x) => x.k === "v")).toHaveLength(20);
    expect(v.filter((x) => x.k === "box")).toHaveLength(16);
    expect(m.moves(c)).toHaveLength(40);
    expect(m.view(c).cells[1]).toEqual({ k: "h" });
  });
  it("passes the turn after an ordinary edge and marks its owner", () => {
    const n = g.play(g.init(), [1]);
    expect(g.seat(n)).toBe(1);
    expect(g.view(n).cells[1]).toEqual({ k: "h", o: 0 });
    expect(g.view(n).last).toEqual([1]);
    expect(g.moves(n)).toHaveLength(11);
  });
  it("completing a box gives another move", () => {
    // box 6 has edges 1, 5+1=... top 1, left 5, right 7, bottom 11
    const n = play(g.init(), 1, 5, 7); // seat0, seat1, seat0 -> seat1 to move
    expect(g.seat(n)).toBe(1);
    const m = g.play(n, [11]);
    expect(g.seat(m)).toBe(1);
    expect(m.s).toEqual([0, 1]);
    expect(g.view(m).cells[6]).toEqual({ k: "box", o: 1 });
  });
  it("one edge can complete two boxes", () => {
    // shared edge 7 between box 6 and box 8; draw every other side first
    let c = g.init();
    const others = [1, 5, 11, 3, 9, 13]; // top/left/bottom of box 6; top/right/bottom of box 8
    // keep alternating but only the last matters
    for (const e of [1, 5, 11, 3, 9, 13]) c = g.play(c, [e]);
    const t = g.seat(c);
    const n = g.play(c, [7]);
    expect(n.s[t]).toBe(2);
    expect(g.seat(n)).toBe(t);
    expect(others.length).toBe(6);
  });
  it("ends when every edge is drawn, boxes decide", () => {
    let c = g.init();
    while (!g.end(c)) c = g.play(c, g.moves(c)[0]);
    const e = g.end(c);
    expect(e.why).toBe("boxes");
    expect(e.score[0] + e.score[1]).toBe(4);
    expect(g.moves(c)).toEqual([]);
  });
  it("can end in a draw", () => {
    let c = g.init();
    // seat 0 takes boxes 6 and 8 in one go: 2-2 is reached by playing out random games until a draw shows up
    let seed = 1, found = false;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let k = 0; k < 200 && !found; k++) {
      c = g.init();
      while (!g.end(c)) { const mv = g.moves(c); c = g.play(c, mv[(rnd() * mv.length) | 0]); }
      if (g.end(c).winners.length === 2) found = true;
    }
    expect(found).toBe(true);
  });
  it("rejects drawn edges, dots and boxes", () => {
    const n = g.play(g.init(), [1]);
    expect(() => g.play(n, [1])).toThrow();
    expect(() => g.play(n, [0])).toThrow();
    expect(() => g.play(n, [6])).toThrow();
  });
  it("eval rewards the lead and penalises giving away a third edge", () => {
    const base = play(g.init(), 1, 5); // box 6 has two sides, seat 0 to move
    const gift = g.play(base, [7]); // third edge: seat 1 may now take the box
    expect(g.eval(gift, 0)).toBeLessThan(g.eval(base, 0));
    expect(g.eval(gift, 1)).toBeGreaterThan(0);
    const taken = g.play(gift, [11]);
    expect(g.eval(taken, 1)).toBeGreaterThan(g.eval(gift, 0));
  });
  it("random playouts finish and keep the score consistent", () => {
    const m = make();
    let seed = 5;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let k = 0; k < 10; k++) {
      let c = m.init();
      while (!m.end(c)) { const mv = m.moves(c); c = m.play(c, mv[(rnd() * mv.length) | 0]); }
      expect(m.end(c).score[0] + m.end(c).score[1]).toBe(16);
    }
  });
});
