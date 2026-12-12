import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseMove } from "../src/ai.js";
import { applyMove, compile, isLegal, isOver, newGame, winners } from "../src/rules.js";
import { parseBoardGame } from "../schema.ts";

const dir = new URL("../games/", import.meta.url).pathname;
const classic = readdirSync(dir).filter((f) => f.endsWith(".board.json")).map((f) => JSON.parse(readFileSync(dir + f, "utf8"))).filter((g) => g.rules);
const finish = (g, level, cap = 600) => {
  let s = newGame(compile(g), 2, 5);
  let n = 0;
  while (!isOver(s) && n++ < cap) {
    const m = chooseMove(s, level);
    expect(isLegal(s, m)).toBe(true);
    s = applyMove(s, m);
  }
  return s;
};

describe("classic games", () => {
  it("ships the eleven classic games", () => expect(classic.map((g) => g.id).sort()).toEqual(["checkers", "chess", "dots-and-boxes", "four-in-a-row", "go-13", "go-9", "kalah", "nine-mens-morris", "reversi", "tic-tac-toe", "ultimate-tic-tac-toe"]));
  it.each(classic.map((g) => [g.id, g]))("%s passes the schema", (_, g) => expect(parseBoardGame(g)).toMatchObject({ ok: true }));
  it.each(classic.filter((g) => g.id !== "chess" && !g.id.startsWith("go")).map((g) => [g.id, g]))("%s: the AI plays legal moves to the end at every level", (_, g) => {
    for (const level of ["easy", "normal", "hard"]) {
      const s = finish(g, level);
      expect(isOver(s)).toBe(true);
      expect(winners(s).length).toBeGreaterThan(0);
    }
  }, 120000);
  it("chess and go: the AI plays legal moves at every level", () => {
    for (const g of classic.filter((x) => x.id === "chess" || x.id === "go-9")) for (const level of ["easy", "normal", "hard"]) finish(g, level, 14);
  }, 120000);
  it("is deterministic: the same position gives the same move", () => {
    for (const g of classic) {
      const s = applyMove(newGame(compile(g), 2, 9), chooseMove(newGame(compile(g), 2, 9), "easy"));
      expect(chooseMove(s, "normal")).toEqual(chooseMove(s, "normal"));
    }
  }, 60000);
  it("harder levels beat easier ones in four in a row and tic-tac-toe never loses at hard", () => {
    const g = classic.find((x) => x.id === "four-in-a-row");
    let hardWins = 0;
    for (let seed = 1; seed <= 4; seed++) {
      let s = newGame(compile(g), 2, seed);
      const hardSeat = seed % 2;
      while (!isOver(s)) s = applyMove(s, chooseMove(s, s.core.t === hardSeat || s.rs.mod.seat(s.core) === hardSeat ? "hard" : "easy"));
      if (winners(s).length === 1 && winners(s)[0] === hardSeat) hardWins++;
    }
    expect(hardWins).toBeGreaterThanOrEqual(3);
    const t = classic.find((x) => x.id === "tic-tac-toe");
    let s = newGame(compile(t), 2, 1);
    while (!isOver(s)) s = applyMove(s, chooseMove(s, "hard"));
    expect(winners(s)).toEqual([0, 1]); // perfect play draws
  }, 120000);
});
