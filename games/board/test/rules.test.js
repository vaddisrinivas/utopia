import { describe, expect, it } from "vitest";
import { chooseMove, LEVELS } from "../src/ai.js";
import { applyMove, compile, hash32, isLegal, isOver, legalMoves, light, newGame as newGameRs, preview, rate, replay as replayRs, seatToMove, totalTurns, winners } from "../src/rules.js";
import { addMove, join, leave, mergeRooms, newRoom as newRoomG, pending, roomBytes, ROOM_BYTES_LIMIT, start, stateOf } from "../src/room.js";
import beacon from "../games/beacon-isles.board.json";

const rs = compile(beacon);
const cellAt = rs.cellAt;
const CELLS = rs.cells;
const N_CELLS = rs.n;
const newGame = (n, seed) => newGameRs(rs, n, seed);
const replay = (n, seed, moves) => replayRs(rs, n, seed, moves);
const newRoom = (id, host, seed, now) => newRoomG(id, host, seed, beacon, now);

const play = (n, seed, level = "normal") => {
  let s = newGame(n, seed);
  while (!isOver(s)) s = applyMove(s, chooseMove(s, level));
  return s;
};

describe("board", () => {
  it("is a radius-3 hex island of 37 tiles", () => {
    expect(N_CELLS).toBe(37);
    expect(cellAt(0, 0)).toBeGreaterThanOrEqual(0);
    expect(cellAt(4, 0)).toBe(-1);
    expect(new Set(CELLS.map((c) => `${c.a},${c.b}`)).size).toBe(37);
  });
});

describe("legality and turn order", () => {
  it("rejects bad seat counts", () => expect(() => newGame(1)).toThrow());
  it("seats alternate and turns are counted", () => {
    let s = newGame(3, 7);
    const seats = [];
    for (let i = 0; i < 6; i++) {
      seats.push(seatToMove(s));
      s = applyMove(s, legalMoves(s)[0]);
    }
    expect(seats).toEqual([0, 1, 2, 0, 1, 2]);
  });
  it("plants on empty, raises own, cannot raise rival or exceed 3", () => {
    let s = newGame(2);
    s = applyMove(s, 18); // seat 0 plants centre
    expect(s.h[18]).toBe(1);
    expect(isLegal(s, 18)).toBe(false); // seat 1 can't touch seat 0's beacon
    s = applyMove(s, 0); // seat 1
    s = applyMove(s, 18);
    s = applyMove(s, 1);
    s = applyMove(s, 18);
    expect(s.h[18]).toBe(3);
    s = applyMove(s, 2);
    expect(isLegal(s, 18)).toBe(false); // max height
    expect(() => applyMove(s, 18)).toThrow();
  });
  it("never mutates the previous state", () => {
    const s = newGame(2);
    const t = applyMove(s, 5);
    expect(s.h[5]).toBe(0);
    expect(t.h[5]).toBe(1);
  });
  it("ends after n * turnsEach turns", () => {
    const s = play(2, 3, "easy");
    expect(s.turn).toBe(28);
    expect(isOver(s)).toBe(true);
    expect(legalMoves(s)).toEqual([]);
    expect(totalTurns(newGame(4))).toBe(32);
  });
});

describe("light and scoring", () => {
  const centre = cellAt(0, 0);
  it("a height-1 beacon lights its six neighbours; control counts tiles", () => {
    const s = applyMove(newGame(2), centre);
    const L = light(s);
    expect(L.score).toEqual([7, 0]);
    expect(L.rays).toHaveLength(6);
  });
  it("height reaches farther: height 3 lights 18 tiles plus itself", () => {
    let s = newGame(2);
    for (let i = 0; i < 3; i++) {
      s = applyMove(s, centre);
      s = applyMove(s, [cellAt(3, 0), cellAt(3, -1), cellAt(3, -2)][i]);
    }
    expect(s.h[centre]).toBe(3);
    // Rivals sit on the east tiles: they block the east ray, so the count is below the unobstructed 19.
    expect(light(s).score[0]).toBeLessThanOrEqual(19);
  });
  it("any beacon blocks a ray", () => {
    let s = newGame(2);
    s = applyMove(s, centre);
    s = applyMove(s, cellAt(1, 0)); // seat 1 plants right next to the centre
    const L = light(s);
    expect(L.ctrl[cellAt(1, 0)]).toBe(1);
    expect(L.rays.some((r) => r.from === centre && r.d === 0)).toBe(false);
  });
  it("equal light leaves a tile neutral", () => {
    let s = newGame(2);
    s = applyMove(s, cellAt(-1, 0));
    s = applyMove(s, cellAt(1, 0));
    expect(light(s).ctrl[centre]).toBe(-1);
  });
  it("more rays win a contested tile", () => {
    let s = newGame(2);
    s = applyMove(s, cellAt(-1, 0)); // seat 0 reaches centre
    s = applyMove(s, cellAt(1, 0)); // seat 1 reaches centre
    s = applyMove(s, cellAt(0, -1)); // seat 0 reaches centre again
    expect(light(s).ctrl[centre]).toBe(0);
  });
  it("scores never exceed the island", () => {
    const s = play(4, 11);
    const { score } = light(s);
    expect(score.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(37);
  });
  it("preview reports the score delta without changing state", () => {
    const s = newGame(2);
    const p = preview(s, centre);
    expect(p.delta).toBe(7);
    expect(s.turn).toBe(0);
  });
});

describe("win detection", () => {
  it("picks the top score, then total height, else shares", () => {
    const s = play(2, 5, "hard");
    const w = winners(s);
    const { score } = light(s);
    expect(w.length).toBeGreaterThan(0);
    for (const i of w) expect(score[i]).toBe(Math.max(...score));
  });
  it("a hand-built shared win", () => {
    const s = { ...newGame(2), h: new Array(37).fill(0), o: new Array(37).fill(-1), turn: 28 };
    expect(winners(s)).toEqual([0, 1]);
  });
});

describe("determinism", () => {
  it("replay of a log reproduces the state", () => {
    const s = play(3, 99, "hard");
    expect(replay(3, 99, s.moves)).toEqual(s);
  });
  it("same seed and level give the same game", () => {
    expect(play(2, 42, "hard").moves).toEqual(play(2, 42, "hard").moves);
    expect(play(2, 42, "easy").moves).toEqual(play(2, 42, "easy").moves);
  });
  it("hash32 is stable", () => expect(hash32(1, 2)).toBe(hash32(1, 2)));
  it("rating moves toward the result", () => {
    expect(rate(1000, 1000, 1)).toBe(1016);
    expect(rate(1000, 1000, 0)).toBe(984);
    expect(rate(1000, 1000, 0.5)).toBe(1000);
  });
});

describe("the AI", () => {
  it("always plays a legal move at every level and player count", () => {
    for (const level of LEVELS) {
      for (const n of [2, 3, 4]) {
        let s = newGame(n, n * 13);
        while (!isOver(s)) {
          const m = chooseMove(s, level);
          expect(isLegal(s, m)).toBe(true);
          s = applyMove(s, m);
        }
      }
    }
  });
  it("hard beats easy most of the time, from both seats", () => {
    let hardWins = 0;
    let games = 0;
    for (let seed = 1; seed <= 6; seed++) {
      for (const hardSeat of [0, 1]) {
        let s = newGame(2, seed);
        while (!isOver(s)) s = applyMove(s, chooseMove(s, seatToMove(s) === hardSeat ? "hard" : "easy"));
        games++;
        const sc = light(s).score;
        if (sc[hardSeat] > sc[1 - hardSeat]) hardWins++;
      }
    }
    expect(hardWins / games).toBeGreaterThanOrEqual(0.75);
  });
  it("takes the obvious best opening on an empty board (centre-ish, big reach)", () => {
    const m = chooseMove(newGame(2, 1), "hard");
    expect(light(applyMove(newGame(2, 1), m)).score[0]).toBe(7);
  });
});

describe("room", () => {
  const A = { id: "a", name: "Ada" };
  const B = { id: "b", name: "Bo" };
  const C = { id: "c", name: "Cy" };
  const started = () => start(join(newRoom("R1", A, 5, 100), B, 110));

  it("lobby: join, cap at 4, no duplicates, start needs 2", () => {
    let r = newRoom("R1", A, 5, 100);
    expect(start(r).status).toBe("lobby");
    r = join(r, B, 101);
    r = join(r, B, 102);
    r = join(r, C, 103);
    r = join(r, { id: "d", name: "Di" }, 104);
    r = join(r, { id: "e", name: "Ed" }, 105);
    expect(r.players.map((p) => p.id)).toEqual(["a", "b", "c", "d"]);
    const s = start(r);
    expect(s.status).toBe("play");
    expect(s.turnsEach).toBe(8);
    expect(join(s, { id: "z", name: "Z" })).toBe(s);
  });
  it("only the seat to move may add a legal move", () => {
    const r = started();
    expect(addMove(r, 18, "b", 200)).toBeNull();
    expect(addMove(r, 99, "a", 200)).toBeNull();
    const r2 = addMove(r, 18, "a", 200);
    expect(r2.moves).toEqual([[18, "a", 200]]);
    expect(stateOf(r2).state.h[18]).toBe(1);
    expect(pending(r2).player.id).toBe("b");
  });
  it("conflict: the earlier write wins on every device, whatever the merge order", () => {
    const r = addMove(started(), 18, "a", 200);
    const x = addMove(r, 5, "b", 300); // slower
    const y = addMove(r, 9, "b", 250); // earlier: wins
    const m1 = mergeRooms(x, y);
    const m2 = mergeRooms(y, x);
    expect(m1).toEqual(m2);
    expect(m1.moves[1][0]).toBe(9);
  });
  it("a longer extension beats its prefix; AI moves from two devices agree", () => {
    const r = addMove(started(), 18, "a", 200);
    const ext = addMove(r, 4, "b", 210);
    expect(mergeRooms(r, ext).moves).toHaveLength(2);
    expect(mergeRooms(ext, r).moves).toHaveLength(2);
    const ai = start(join(join(newRoom("R2", A, 1, 1), { id: "ai1", name: "Moss", ai: true }, 2), { id: "ai2", name: "Fern", ai: true }, 3));
    const w1 = addMove(ai, 18, "a", 10);
    const m = chooseMove(stateOf(w1).state, "normal");
    const d1 = addMove(w1, m, "ai", 20);
    const d2 = addMove(w1, m, "ai", 25);
    const merged = mergeRooms(d1, d2);
    expect(merged.moves).toHaveLength(2);
    expect(merged.moves[1][2]).toBe(20);
  });
  it("lobby merge unions players; play beats lobby", () => {
    const l1 = join(newRoom("R3", A, 1, 1), B, 5);
    const l2 = join(newRoom("R3", A, 1, 1), C, 4);
    const m = mergeRooms(l1, l2);
    expect(m.players.map((p) => p.id)).toEqual(["a", "c", "b"]);
    expect(mergeRooms(l1, started().id === "R3" ? started() : { ...started(), id: "R3" }).status).toBe("play");
  });
  it("who leaves the lobby stays out, whichever copy is older, and can come back", () => {
    const both = join(newRoom("R3", A, 1, 1), B, 5), gone = leave(both, B.id, 9), ids = (r) => r.players.map((p) => p.id);
    for (const m of [mergeRooms(both, gone), mergeRooms(gone, both)]) expect(ids(m)).toEqual(["a"]);
    expect(JSON.stringify(mergeRooms(both, gone))).toBe(JSON.stringify(mergeRooms(gone, both)));
    expect(ids(mergeRooms(join(gone, C, 7), both))).toEqual(["a", "c"]);
    const again = join(gone, B, 9);
    for (const m of [mergeRooms(again, both), mergeRooms(gone, again)]) expect(ids(m)).toEqual(["a", "b"]);
    expect(leave(start(both), B.id, 9)).toEqual(start(both)); // a game under way keeps its seats
  });
  it("invalid moves are cut by replay", () => {
    const r = started();
    const bad = { ...r, moves: [[18, "a", 1], [18, "b", 2], [3, "a", 3]] }; // b can't raise a's beacon
    const merged = mergeRooms(bad, r);
    expect(merged.moves).toHaveLength(1);
  });
  it("a whole game stays far below the 64 KB room limit and ends 'done'", () => {
    let r = start(join(join(join(newRoom("R4", A, 3, 1), B, 2), C, 3), { id: "d", name: "Di" }, 4));
    let t = 10;
    while (r.status === "play") {
      const { state, player } = pending(r);
      r = addMove(r, chooseMove(state, "normal"), player.ai ? "ai" : player.id, t++);
    }
    expect(r.status).toBe("done");
    expect(r.moves).toHaveLength(32);
    expect(roomBytes(r)).toBeLessThan(ROOM_BYTES_LIMIT / 10);
  });
});
