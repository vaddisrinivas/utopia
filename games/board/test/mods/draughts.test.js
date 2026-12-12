import { describe, expect, it } from "vitest";
import make from "../../src/mods/draughts.js";

const rng = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
const at = (x, y) => y * 8 + x;
// build a core from { cell: piece }
const put = (pieces, t = 0) => {
  const b = Array(64).fill(0);
  for (const [k, v] of Object.entries(pieces)) b[k] = v;
  return { b, t, q: 0, h: [], l: null };
};
const m8 = make();
const sorted = (ms) => ms.map((m) => m.join()).sort();

describe("draughts", () => {
  it("English start: 12 men each and 7 opening moves", () => {
    const c = m8.init(), v = m8.view(c);
    expect(c.b.filter((x) => x === 1).length).toBe(12);
    expect(c.b.filter((x) => x === 2).length).toBe(12);
    expect(m8.moves(c).length).toBe(7);
    expect(v.cells.length).toBe(64);
    expect(v.cells[at(0, 7)]).toEqual({ k: "sq", c: 0, p: { s: 0, t: "man" } });
    expect(m8.end(c)).toBeNull();
    expect(make({ size: 10 }).init().b.filter((x) => x === 1).length).toBe(20);
  });

  it("capture is mandatory", () => {
    const c = put({ [at(3, 4)]: 1, [at(4, 3)]: 2, [at(0, 7)]: 1 });
    expect(m8.moves(c)).toEqual([[at(3, 4), at(5, 2)]]);
  });

  it("multi-jumps must be completed and remove every jumped man", () => {
    const c = put({ [at(1, 6)]: 1, [at(2, 5)]: 2, [at(4, 3)]: 2 });
    expect(m8.moves(c)).toEqual([[at(1, 6), at(3, 4), at(5, 2)]]);
    const n = m8.play(c, [at(1, 6), at(3, 4), at(5, 2)]);
    expect(n.b[at(2, 5)] + n.b[at(4, 3)]).toBe(0);
    expect(n.b[at(5, 2)]).toBe(1);
    expect(m8.end(n)).toMatchObject({ winners: [0], why: "no moves", score: [1, 0] });
    expect(m8.view(n).last).toEqual([at(1, 6), at(3, 4), at(5, 2)]);
  });

  it("kings move and capture both ways; men do not capture backwards", () => {
    const k = put({ [at(3, 4)]: 3, [at(0, 1)]: 2 });
    expect(m8.moves(k).length).toBe(4);
    const back = put({ [at(3, 4)]: 1, [at(4, 5)]: 2 });
    expect(sorted(m8.moves(back))).toEqual(sorted([[at(3, 4), at(2, 3)], [at(3, 4), at(4, 3)]]));
    expect(m8.moves(put({ [at(3, 4)]: 3, [at(4, 5)]: 2 }))).toEqual([[at(3, 4), at(5, 6)]]);
    expect(make({ menBackward: true }).moves(back)).toEqual([[at(3, 4), at(5, 6)]]);
  });

  it("flying kings slide and capture from a distance", () => {
    const f = make({ flying: true });
    expect(f.moves(put({ [at(0, 7)]: 3, [at(7, 0)]: 2 })).length).toBe(6);
    expect(f.moves(put({ [at(0, 7)]: 3, [at(4, 3)]: 2 })).map((m) => m.join())).toEqual([[at(0, 7), at(5, 2)].join(), [at(0, 7), at(6, 1)].join(), [at(0, 7), at(7, 0)].join()]);
  });

  it("crowns on the far row and a capture ends on crowning", () => {
    const c = put({ [at(2, 1)]: 1, [at(7, 4)]: 2 });
    expect(m8.play(c, [at(2, 1), at(3, 0)]).b[at(3, 0)]).toBe(3);
    const j = put({ [at(5, 2)]: 1, [at(4, 1)]: 2, [at(2, 1)]: 2 });
    expect(m8.moves(j)).toEqual([[at(5, 2), at(3, 0)]]);
    expect(m8.play(j, [at(5, 2), at(3, 0)]).b[at(3, 0)]).toBe(3);
  });

  it("no moves loses; illegal moves throw; input is never mutated", () => {
    const c = put({ [at(0, 7)]: 1, [at(1, 6)]: 2, [at(2, 5)]: 2 });
    expect(m8.moves(c)).toEqual([]);
    expect(m8.end(c)).toMatchObject({ winners: [1], why: "no moves" });
    const s = m8.init(), snap = JSON.stringify(s);
    expect(() => m8.play(s, [0, 1])).toThrow();
    m8.play(s, m8.moves(s)[0]);
    expect(JSON.stringify(s)).toBe(snap);
  });

  it("draws after 40 quiet plies or by repetition", () => {
    const d = { ...put({ [at(0, 7)]: 3, [at(7, 0)]: 4 }), q: 40 };
    expect(m8.end(d)).toMatchObject({ why: "draw", winners: [0, 1] });
    expect(m8.moves(d)).toEqual([]);
    let c = put({ [at(0, 7)]: 3, [at(7, 0)]: 4 });
    const cyc = [[at(0, 7), at(1, 6)], [at(7, 0), at(6, 1)], [at(1, 6), at(0, 7)], [at(6, 1), at(7, 0)]];
    for (const m of [...cyc, ...cyc]) c = m8.play(c, m);
    expect(m8.end(c)).toBeNull();
    for (const m of cyc) c = m8.play(c, m);
    expect(m8.end(c)).toMatchObject({ why: "draw" });
  });

  it("text and eval", () => {
    const s = m8.init();
    expect(m8.text(s, [at(1, 5), at(0, 4)])).toBe("b3-a4");
    expect(m8.text(put({ [at(3, 4)]: 1, [at(4, 3)]: 2 }), [at(3, 4), at(5, 2)])).toBe("d4xf6");
    expect(m8.eval(s, 0)).toBe(m8.eval(s, 1));
    expect(m8.eval(put({ [at(1, 6)]: 3, [at(4, 3)]: 2 }), 0)).toBeGreaterThan(0);
  });

  it.each([{}, { size: 10 }, { flying: true }, { menBackward: true }])("random playouts end: %j", (o) => {
    const mod = make(o), r = rng(7);
    for (let g = 0; g < 5; g++) {
      let c = mod.init(), plies = 0;
      while (!mod.end(c) && plies < 1500) {
        const ms = mod.moves(c);
        expect(ms.length).toBeGreaterThan(0);
        c = mod.play(c, ms[(r() * ms.length) | 0]);
        plies++;
      }
      expect(mod.end(c)).not.toBeNull();
    }
  });
});
