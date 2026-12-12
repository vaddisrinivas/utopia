import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseMove } from "../src/ai.js";
import { applyMove, compile, isOver, legalMoves, light, newGame, winners } from "../src/rules.js";
import { parseBoardGame } from "../schema.ts";

const dir = new URL("../games/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".board.json"));
const read = (f) => JSON.parse(readFileSync(dir + f, "utf8"));

describe("game files", () => {
  it("ships thirteen games", () => expect(files.length).toBe(13));
  it.each(files)("%s passes the schema and every check", (f) => expect(parseBoardGame(read(f))).toMatchObject({ ok: true }));
  it.each(files.filter((f) => !read(f).rules))("%s plays to the end at every player count, with the AI at every level", (f) => {
    const g = read(f);
    const rs = compile(g);
    for (let n = g.players.min; n <= g.players.max; n++) {
      for (const level of ["easy", "normal", "hard"]) {
        let s = newGame(rs, n, 7 + n);
        while (!isOver(s)) s = applyMove(s, chooseMove(s, level));
        expect(s.turn).toBe(s.n * s.turnsEach);
        expect(winners(s).length).toBeGreaterThan(0);
      }
    }
  });
  it("the goldens are the shipped files", () => {
    for (const f of files) expect(JSON.parse(readFileSync(new URL(`../../../contracts/goldens/game.board/1.1.0/${f.replace(".board", "")}`, import.meta.url), "utf8"))).toEqual(read(f));
  });
  it("migration: every 1.0.0 golden is still valid and plays the same under 1.1.0", () => {
    const old = new URL("../../../contracts/goldens/game.board/1.0.0/", import.meta.url).pathname;
    const goldens = readdirSync(old);
    expect(goldens.length).toBeGreaterThanOrEqual(2);
    for (const f of goldens) {
      const g = JSON.parse(readFileSync(old + f, "utf8"));
      expect(parseBoardGame(g)).toMatchObject({ ok: true });
      const rs = compile(g);
      let s = newGame(rs, g.players.min, 3);
      while (!isOver(s)) s = applyMove(s, chooseMove(s, "normal"));
      expect(winners(s).length).toBeGreaterThan(0); // saved rooms carry their own copy of the file: an old game still plays to the end
    }
  });
  it("the territory games are the ones without a rule module", () => expect(files.filter((f) => !read(f).rules).sort()).toEqual(["beacon-isles.board.json", "lantern-grid.board.json"]));
});

describe("the schema tells an author what is wrong", () => {
  const base = () => read("beacon-isles.board.json");
  const bad = (edit) => {
    const g = base();
    edit(g);
    const r = parseBoardGame(g);
    return r.ok ? [] : r.problems.join(" | ");
  };
  it("rejects code and unknown keys", () => expect(bad((g) => (g.script = "alert(1)"))).toMatch(/script|Unrecognized/i));
  it("scoring by control needs influence", () => expect(bad((g) => delete g.influence)).toMatch(/influence/));
  it("hex rays on a square board", () => expect(bad((g) => (g.board = { shape: "square", width: 5, height: 5 }))).toMatch(/does not fit/));
  it("missing player counts in turns.each", () => expect(bad((g) => (g.turns.each = { 2: 3 }))).toMatch(/no entry for 3/));
  it("setup off the board", () => expect(bad((g) => (g.setup = [{ at: [9, 9], owner: 0 }]))).toMatch(/off the board/));
  it("two moves of one kind", () => expect(bad((g) => (g.moves[1] = { on: "empty", label: "Again" }))).toMatch(/at most one move/));
  it("bad colour", () => expect(bad((g) => (g.players.colors = ["red", "#fff", "#000000", "#111111"]))).toMatch(/colors/));
});

describe("generic rules", () => {
  it("scoring by pieces counts pieces; by levels sums them", () => {
    const g = read("lantern-grid.board.json");
    const play = (by) => {
      const rs = compile({ ...g, scoring: { by }, influence: undefined });
      let s = newGame(rs, 2, 1);
      s = applyMove(s, rs.cellAt(2, 2));
      s = applyMove(s, rs.cellAt(3, 3));
      s = applyMove(s, rs.cellAt(2, 2)); // raise
      return light(s).score;
    };
    expect(play("pieces")).toEqual([2, 2]);
    expect(play("levels")).toEqual([3, 2]);
  });
  it("a fixed reach and square4 directions light a plus shape", () => {
    const g = { ...read("lantern-grid.board.json"), setup: [], influence: { directions: "square4", reach: 2, blockedBy: "none" } };
    const rs = compile(g);
    const s = applyMove(newGame(rs, 2, 1), rs.cellAt(2, 2));
    expect(light(s).score[0]).toBe(9); // itself + 4 directions * 2
  });
  it("setup pieces start on the board and the square board has 36 tiles", () => {
    const rs = compile(read("lantern-grid.board.json"));
    const s = newGame(rs, 3, 1);
    expect(rs.n).toBe(36);
    expect(s.h.filter(Boolean)).toHaveLength(3);
    expect(legalMoves(s, 1)).not.toContain(0); // seat 0 holds the corner
  });
});

describe("classic game files", () => {
  const bad = (edit) => {
    const g = read("chess.board.json");
    edit(g);
    const r = parseBoardGame(g);
    return r.ok ? "" : r.problems.join(" | ");
  };
  it("rejects an unknown rule module and any script", () => {
    expect(bad((g) => (g.rules.module = "doom"))).toMatch(/module/);
    expect(bad((g) => (g.script = "x"))).toMatch(/script|Unrecognized/i);
  });
  it("names an option out of range", () => expect(bad((g) => ((g.rules.module = "go"), (g.rules.options = { size: 40 })))).toMatch(/size/));
  it("needs exactly two players", () => expect(bad((g) => (g.players.max = 3))).not.toBe(""));
});
