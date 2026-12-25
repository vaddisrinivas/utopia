// The classic rule modules (games/board/src/mods/), move for move: seeded games, every move list, position, result and score folded into one fingerprint per setup.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import chess, { fromFen } from "../games/board/src/mods/chess.js";
import draughts from "../games/board/src/mods/draughts.js";
import mancala from "../games/board/src/mods/mancala.js";
import morris from "../games/board/src/mods/morris.js";

type Mod = any;
function fingerprint(mod: Mod, games: number, plies: number, start?: () => unknown) {
  const h = createHash("sha1");
  let seed = 7;
  const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let g = 0; g < games; g++) {
    let core: Mod = start ? start() : mod.init();
    for (let i = 0; i < plies; i++) {
      const end = mod.end(core), moves = mod.moves(core);
      h.update(JSON.stringify([moves, mod.view(core), end, mod.seat(core), mod.eval(core, 0), mod.eval(core, 1)]));
      if (end || !moves.length) break;
      // prefer the longer move (a jump chain, a mill's removal) half the time, so the rare branches are reached
      const long = moves.filter((m: number[]) => m.length > moves[0].length || m.length > 2);
      const m = long.length && rand(2) ? long[rand(long.length)] : moves[rand(moves.length)];
      h.update(mod.text(core, m));
      core = mod.play(core, m);
    }
  }
  return h.digest("hex").slice(0, 16);
}
const fen = (s: string) => () => fromFen(s);

describe("rules give the same games", () => {
  it.each([
    ["chess", () => fingerprint(chess(), 12, 200)],
    ["chess, castling both ways", () => fingerprint(chess(), 40, 40, fen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1"))],
    ["chess, castling through and out of check", () => fingerprint(chess(), 40, 20, fen("r3k2r/8/1b4b1/8/8/1B4B1/8/R3K2R w KQkq - 0 1"))],
    ["chess, promotion and en passant", () => fingerprint(chess(), 40, 40, fen("4k3/1P4P1/8/2pP4/4Pp2/8/1p4p1/4K3 w - c6 0 1"))],
    ["chess, a tangle", () => fingerprint(chess(), 20, 60, fen("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1"))],
    ["draughts", () => fingerprint(draughts(), 60, 150)],
    ["draughts, international", () => fingerprint(draughts({ size: 10, flying: true, menBackward: true }), 40, 150)],
    ["draughts, flying on eight", () => fingerprint(draughts({ flying: true }), 40, 150)],
    ["mancala", () => fingerprint(mancala(), 80, 100)],
    ["mancala, small", () => fingerprint(mancala({ pits: 3, seeds: 6 }), 80, 100)],
    ["morris", () => fingerprint(morris(), 120, 200)],
  ])("%s", (_name, play) => {
    expect(play()).toMatchSnapshot();
  }, 120_000);
  it("refuses what is not a move", () => {
    const k = mancala(), m = morris(), at = (mod: Mod, core: unknown, mv: number[]) => () => mod.play(core, mv);
    for (const mv of [[0], [17], [99]]) expect(at(k, k.init(), mv), String(mv)).toThrow("illegal move");
    expect(at(k, { ...k.init(), d: 1 }, [9])).toThrow("illegal move");
    const s = m.init();
    for (const mv of [[99], [0, 1]]) expect(at(m, s, mv), String(mv)).toThrow("illegal move");
    expect(at(m, m.play(s, [0]), [0])).toThrow("illegal move");
    const b = Array(24).fill(0); b[0] = b[1] = 1; b[9] = b[10] = 2;
    const mill = { ...s, b, h: [7, 7] };
    const corner = [...m.moves(mill)].find((mv: number[]) => mv.length === 2)!;
    expect(at(m, mill, [corner[0]])).toThrow("illegal move");
    expect(at(m, mill, [corner[0], 999])).toThrow("illegal move");
    const moving = { ...s, b: [1, 1, 0, 0, 1, 0, 0, 0, 0, 2, 2, 2, 0, 2, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], h: [0, 0] };
    expect(at(m, moving, [48, 6])).toThrow("illegal move");
    expect(at(m, moving, [0, 48])).toThrow("illegal move");
  });
});
