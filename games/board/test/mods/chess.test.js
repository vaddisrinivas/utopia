import { describe, expect, it } from "vitest";
import make, { fromFen } from "../../src/mods/chess.js";

const m = make();
const sq = (s) => (8 - +s[1]) * 8 + "abcdefgh".indexOf(s[0]);
const mvOf = (s) => (s.length > 4 ? [sq(s.slice(0, 2)), sq(s.slice(2, 4)), "QRBN".indexOf(s[4].toUpperCase())] : [sq(s.slice(0, 2)), sq(s.slice(2, 4))]);
const run = (core, ...ms) => ms.reduce((c, s) => m.play(c, mvOf(s)), core);
const perft = (c, d) => (d === 1 ? m.moves(c).length : m.moves(c).reduce((n, x) => n + perft(m.play(c, x), d - 1), 0));
const KIWI = "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1";
const has = (core, s) => m.moves(core).some((x) => x[0] === mvOf(s)[0] && x[1] === mvOf(s)[1]);

describe("chess", () => {
  it("perft start", () => { const c = m.init(); expect([1, 2, 3].map((d) => perft(c, d))).toEqual([20, 400, 8902]); });
  it("perft kiwipete", () => { const c = fromFen(KIWI); expect([1, 2, 3].map((d) => perft(c, d))).toEqual([48, 2039, 97862]); });
  it("fool's mate", () => {
    const c = run(m.init(), "f2f3", "e7e5", "g2g4", "d8h4");
    expect(m.end(c)).toEqual({ winners: [1], score: [0, 1], why: "checkmate" });
    expect(m.moves(c)).toEqual([]);
    expect(m.view(c).check).toBe(sq("e1"));
    expect(m.view(c).last).toEqual([sq("d8"), sq("h4")]);
    expect(() => m.play(c, mvOf("a2a3"))).toThrow();
  });
  it("castles both sides", () => {
    const c = fromFen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    expect(has(c, "e1g1") && has(c, "e1c1")).toBe(true);
    const k = m.play(c, mvOf("e1g1"));
    expect([k.b[sq("f1")], k.b[sq("g1")], k.b[sq("h1")]]).toEqual([4, 6, 0]);
    expect(k.castle).toEqual([0, 0, 1, 1]);
    expect(m.text(c, mvOf("e1g1"))).toBe("O-O");
    const a2 = m.play(c, mvOf("a1a2"));
    const q = m.play(a2, mvOf("e8c8"));
    expect([q.b[sq("d8")], q.b[sq("c8")]]).toEqual([12, 14]);
    expect(m.text(a2, mvOf("e8c8"))).toBe("O-O-O");
    expect(a2.castle).toEqual([1, 0, 1, 1]);
    expect(run(c, "e1e2").castle).toEqual([0, 0, 1, 1]);
  });
  it("no castling through, out of, or into check", () => {
    const thru = fromFen("5r1k/8/8/8/8/8/8/R3K2R w KQ - 0 1");
    expect(has(thru, "e1g1")).toBe(false);
    expect(has(thru, "e1c1")).toBe(true);
    expect(has(fromFen("4r2k/8/8/8/8/8/8/R3K2R w KQ - 0 1"), "e1g1")).toBe(false);
    expect(has(fromFen("6rk/8/8/8/8/8/8/R3K2R w KQ - 0 1"), "e1g1")).toBe(false);
    expect(has(fromFen("1r5k/8/8/8/8/8/8/R3K2R w KQ - 0 1"), "e1c1")).toBe(true);
  });
  it("capturing a rook loses that right", () => {
    const c = fromFen("r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1");
    expect(run(c, "a8a1").castle).toEqual([1, 0, 1, 0]);
  });
  it("en passant", () => {
    const c = run(fromFen("4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1"), "e2e4");
    expect(c.ep).toBe(sq("e3"));
    expect(m.text(c, mvOf("d4e3"))).toBe("d4xe3");
    const d = m.play(c, mvOf("d4e3"));
    expect(d.b[sq("e4")]).toBe(0);
    expect(d.b[sq("e3")]).toBe(9);
    expect(d.ep).toBe(-1);
  });
  it("promotion with pick", () => {
    const c = fromFen("8/P6k/8/8/8/8/8/K7 w - - 0 1");
    expect(m.pick(c, [sq("a7"), sq("a8")])).toEqual(["Queen", "Rook", "Bishop", "Knight"]);
    expect(m.pick(c, [sq("a7")])).toBeNull();
    expect(m.pick(c, [sq("a1"), sq("a2")])).toBeNull();
    expect(() => m.play(c, mvOf("a7a8"))).toThrow();
    expect(m.play(c, [sq("a7"), sq("a8"), 3]).b[sq("a8")]).toBe(2);
    expect(m.text(c, [sq("a7"), sq("a8"), 0])).toBe("a7-a8=Q");
    expect(m.play(c, [sq("a7"), sq("a8"), 0]).b[sq("a8")]).toBe(5);
  });
  it("stalemate", () => {
    expect(m.end(fromFen("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"))).toEqual({ winners: [0, 1], score: [0.5, 0.5], why: "stalemate" });
  });
  it("insufficient material", () => {
    expect(m.end(fromFen("8/8/4k3/8/8/3K4/8/6B1 w - - 0 1")).why).toBe("insufficient material");
    expect(m.end(fromFen("8/8/4k3/8/8/3K4/8/6R1 w - - 0 1"))).toBeNull();
  });
  it("fifty-move rule", () => {
    expect(m.end(fromFen("4k3/8/8/8/8/8/8/R3K3 w - - 100 80")).why).toBe("fifty-move rule");
    expect(m.end(fromFen("4k3/8/8/8/8/8/8/R3K3 w - - 99 80"))).toBeNull();
  });
  it("threefold repetition", () => {
    const c = run(m.init(), "g1f3", "g8f6", "f3g1", "f6g8");
    expect(m.end(c)).toBeNull();
    expect(m.end(run(c, "g1f3", "g8f6", "f3g1", "f6g8")).why).toBe("repetition");
  });
  it("random playouts terminate without throwing", () => {
    let seed = 7;
    const rnd = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
    for (let g = 0; g < 4; g++) {
      let c = m.init(), n = 0;
      while (!m.end(c) && n++ < 1500) { const ms = m.moves(c); c = m.play(c, ms[rnd(ms.length)]); expect(Number.isFinite(m.eval(c, 0))).toBe(true); m.view(c); }
      expect(m.end(c)).not.toBeNull();
    }
  });
});
