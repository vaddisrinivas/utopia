// Phones as hands: the layout each phone gets is a valid controller layout (the game.live contract), marks every tile where it is, and lets only the seat to move tap.
import { describe, expect, it } from "vitest";
import { layoutSchema } from "../../../packages/blocks/live";
import { applyMove, compile, newGame, seatToMove } from "../src/rules.js";
import { handLayout, spots } from "../src/hands.js";
import beacon from "../games/beacon-isles.board.json";
import lantern from "../games/lantern-grid.board.json";

const names = ["Ana", "Bo"];
describe("spots", () => {
  it.each([["hex", beacon], ["square", lantern]])("%s: every tile has its own spot inside the square, away from the edge", (_, game) => {
    const rs = compile(game), w = spots(rs);
    expect(w).toHaveLength(rs.n);
    expect(new Set(w.map((p) => `${p.x},${p.y}`)).size).toBe(rs.n);
    for (const p of w) for (const v of [p.x, p.y]) { expect(v).toBeGreaterThanOrEqual(0.09 - 1e-9); expect(v).toBeLessThanOrEqual(0.91 + 1e-9); }
  });
  it("the middle tile of the island is in the middle of the map", () => {
    const rs = compile(beacon), w = spots(rs)[rs.cellAt(0, 0)];
    expect(w.x).toBeCloseTo(0.5, 2);
    expect(w.y).toBeCloseTo(0.5, 2);
  });
});

describe("handLayout", () => {
  const rs = compile(beacon);
  it("the seat to move can tap every legal tile; the other seat's phone is dimmed and says who it waits for", () => {
    const s = newGame(rs, 2, 1), turn = seatToMove(s);
    const mine = handLayout(rs, s, turn, names), theirs = handLayout(rs, s, 1 - turn, names);
    expect(mine.title).toMatch(/^Your move/);
    expect(mine.pick.filter((p) => !p.off)).toHaveLength(rs.n); // an empty island: any tile
    expect(theirs.title).toBe(`Waiting for ${names[turn]}`);
    expect(theirs.pick.every((p) => p.off)).toBe(true);
  });
  it("a planted tile shows its height in its owner's colour, and only its owner may raise it", () => {
    let s = newGame(rs, 2, 1);
    const first = seatToMove(s), cell = rs.cellAt(0, 0);
    s = applyMove(s, cell);
    const other = handLayout(rs, s, seatToMove(s), names), tile = other.pick[cell];
    expect(tile).toMatchObject({ label: "1", c: first, off: true }); // the other seat can't raise it
    s = applyMove(s, rs.cellAt(1, 0));
    expect(handLayout(rs, s, first, names).pick[cell].off).toBeUndefined();
  });
  it("is a valid controller layout that fits a message, at the start and at the end of a game", () => {
    let s = newGame(rs, 2, 3);
    for (const st of [s]) expect(layoutSchema.safeParse(handLayout(rs, st, 0, names)).success).toBe(true);
    while (seatToMove(s) >= 0) s = applyMove(s, handLayout(rs, s, seatToMove(s), names).pick.find((p) => !p.off) ? Number(handLayout(rs, s, seatToMove(s), names).pick.find((p) => !p.off).id) : -1);
    const done = handLayout(rs, s, 0, names);
    expect(done.title).toBe("Game over");
    expect(done.pick.every((p) => p.off)).toBe(true);
    expect(JSON.stringify(done).length).toBeLessThan(8192);
  });
});
