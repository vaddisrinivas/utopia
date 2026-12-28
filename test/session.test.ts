import { describe, expect, it } from "vitest";
import { type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check } from "./support/v1";
import { utopiaFunctions } from "@utopia/runtime/functions";
import { fold, ordered, roll, sessionFunctions, sessionProblems, shuffle, type Move, type SessionDef } from "@utopia/runtime/session/session";

const def: SessionDef = { rounds: 2, phases: [{ id: "write", turns: "each" }, { id: "vote", turns: "all" }, { id: "reveal", turns: "one" }] };
const P = ["Ann", "Ben"];
const mv = (n: number, by: string, data = "", type = ""): Move => ({ id: `s1-${n}-${by}`, sid: "s1", n, by, type, data });
// round 1: Ann writes, Ben writes, both vote, anyone reveals; round 2 the same
const game: Move[] = [mv(1, "Ann", "a"), mv(2, "Ben", "b"), mv(3, "Ann", "x"), mv(3, "Ben", "y"), mv(5, "Ann", "ok"), mv(6, "Ann", "w"), mv(7, "Ben", "v"), mv(8, "Ben"), mv(8, "Ann"), mv(10, "Ben")];
const at = (moves = game, upTo?: number) => fold(def, "s1", "seed", P, moves, upTo);

describe("session fold", () => {
  it("walks phases, turns and rounds, then ends", () => {
    expect(at(game, 0)).toMatchObject({ phase: "write", player: "Ann", round: 1, step: 0 });
    expect(at(game, 1)).toMatchObject({ phase: "write", player: "Ben" });
    expect(at(game, 2)).toMatchObject({ phase: "vote", player: "", waiting: ["Ann", "Ben"] });
    expect(at(game, 3).waiting).toEqual(["Ben"]);
    expect(at(game, 5)).toMatchObject({ phase: "write", round: 2, player: "Ann" });
    expect(at()).toMatchObject({ done: true, round: 2, step: 10, rejected: [] });
  });
  it("is the same for any arrival order and any number of replays", () => {
    const shuffled = shuffle("x", "order", game);
    expect(shuffled).not.toEqual(game);
    expect(at(shuffled)).toEqual(at(game));
    expect(at([...game, ...game])).toEqual(at(game)); // the same row twice is one row
  });
  it("keeps what does not fit, with the reason, instead of dropping it", () => {
    const s = at([mv(0, "Ben", "too early"), mv(1, "Zed", "stranger"), ...game]);
    expect(s.rejected.map((r) => [r.by, r.why])).toEqual([["Ben", "it was Ann's turn"], ["Zed", "not a player"]]);
    expect(s.accepted.length).toBe(10);
    expect(fold(def, "s1", "seed", P, [...game, mv(11, "Ann", "more")]).rejected[0].why).toBe("the session is over");
    expect(fold(def, "s1", "seed", P, [mv(1, "Ann"), mv(2, "Ann")]).rejected.map((r) => r.why)).toEqual(["it was Ben's turn"]);
  });
  it("orders by step, player, id on every device, so a move that arrives late reorders but loses nothing", () => {
    expect(ordered([mv(2, "Ben"), mv(1, "Ben"), mv(1, "Ann")]).map((m) => m.id)).toEqual(["s1-1-Ann", "s1-1-Ben", "s1-2-Ben"]);
  });
  it("shows an earlier step without changing anything, and other sessions' moves stay out", () => {
    expect(at(game, 3).step).toBe(3);
    expect(at([...game, { ...mv(1, "Ann"), id: "o", sid: "other" }]).step).toBe(10);
  });
  it("tags count what was chosen", () => expect(at([mv(1, "Ann", "n", "key"), mv(2, "Ben", "n", "key"), mv(3, "Ann", "", "door")]).tags).toEqual({ key: 2, door: 1 }));
});

describe("seeded randomness", () => {
  it("sessionRoll and sessionShuffle give an app that same roll and deal: six sides when none are named, an empty deal for no list", () => {
    const { sessionRoll, sessionShuffle } = sessionFunctions, ctx = {} as never, deck = Array.from({ length: 12 }, (_, i) => i);
    for (let i = 0; i < 20; i++) expect(sessionRoll.run({ seed: "a", label: `d${i}` }, ctx)).toBe(roll("a", `d${i}`, 6));
    expect(sessionRoll.run({ seed: "a", label: "d1", sides: 20 }, ctx)).toBe(roll("a", "d1", 20));
    expect(sessionShuffle.run({ seed: "a", label: "deal", list: deck }, ctx)).toEqual(shuffle("a", "deal", deck));
    expect(deck).toEqual(Array.from({ length: 12 }, (_, i) => i)); // the app's own list is left as it was
    expect(sessionShuffle.run({ seed: "a", label: "deal" }, ctx)).toEqual([]);
  });
  it("rolls and shuffles the same from the same seed, differently from another", () => {
    expect(roll("a", "die1", 6)).toBe(roll("a", "die1", 6));
    expect(Array.from({ length: 40 }, (_, i) => roll("a", `d${i}`, 6)).every((n) => n >= 1 && n <= 6)).toBe(true);
    const deck = Array.from({ length: 20 }, (_, i) => i);
    expect(shuffle("a", "deal", deck)).toEqual(shuffle("a", "deal", deck));
    expect(shuffle("a", "deal", deck)).not.toEqual(shuffle("b", "deal", deck));
    expect([...shuffle("a", "deal", deck)].sort((x, y) => x - y)).toEqual(deck);
  });
});

describe("session functions", () => {
  const ctx = { data: { $session: def } } as never, run = (n: string, a: Record<string, unknown>) => utopiaFunctions[n].run(a as never, ctx) as any;
  it("state, move and gate work from data alone", () => {
    const state = run("sessionState", { session: { id: "s1", seed: "z", players: "Ann, Ben" }, moves: game.slice(0, 1) });
    expect(state.player).toBe("Ben");
    expect(run("sessionMove", { state, by: "Ben", data: "hi" })).toEqual({ id: "s1-2-Ben", sid: "s1", n: 2, by: "Ben", type: "", data: "hi" });
    expect(run("sessionGate", { list: [{ id: 1 }, { id: 2, needs: "key" }, { id: 3, needs: "key,door" }], state: { tags: { key: 1 } } }).map((r: { id: number }) => r.id)).toEqual([1, 2]);
  });
});

describe("check() rules", () => {
  it("accepts a good block and names every mistake", () => {
    expect(sessionProblems(def, {}, true, { sessions: [], moves: [] })).toEqual([]);
    expect(sessionProblems(undefined, {}, true)[0]).toMatch(/need a `utopia.session`/);
    expect(sessionProblems({ phases: [] }, {}, false)[0]).toMatch(/1 to 12 phases/);
    expect(sessionProblems({ phases: [{ id: "A b", turns: "each" }] }, {}, false)[0]).toMatch(/kebab-case/);
    expect(sessionProblems({ phases: [{ id: "a", turns: "some" }, { id: "a", turns: "one" }] }, {}, false).join()).toMatch(/turns must be.*"a" twice/);
    expect(sessionProblems({ ...def, rounds: 0 }, {}, false)[0]).toMatch(/rounds/);
    expect(sessionProblems({ ...def, players: { min: 5, max: 2 } }, {}, false)[0]).toMatch(/players/);
    expect(sessionProblems(def, {}, false, { sessions: [] })[0]).toMatch(/lists "sessions" and "moves"/);
  });
  it("refuses an action that removes, resets or rewrites moves", () => {
    for (const op of [{ remove: "/moves", all: true }, { reset: "/moves" }, { set: "/moves", to: [] }, { patch: "/moves", id: "x", with: {} }])
      expect(sessionProblems(def, { undo: [op] }, false, { sessions: [], moves: [] })[0], JSON.stringify(op)).toMatch(/moves are only added/);
    expect(sessionProblems(def, { go: [{ add: "/moves", item: {} }, { set: "/ui/at", to: 1 }] }, false, { sessions: [], moves: [] })).toEqual([]);
  });
  it("is part of check() for a whole package", () => {
    const pkg = { name: "T", description: "t", messages: [{ version: "v1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1" } }, { version: "v1.0", updateComponents: { surfaceId: "main", components: [{ id: "root", component: "Text", text: "hi" }] } }], utopia: { v: 1, id: "t", session: { phases: [{ id: "x", turns: "bad" }] } } } as unknown as UtopiaPackage;
    expect(check(pkg).join()).toMatch(/turns must be/);
  });
});

describe("gate (not) and branch", () => {
  const run = (n: string, a: Record<string, unknown>) => utopiaFunctions[n].run(a as never, { data: { $session: def } } as never) as any;
  it("not gives the rows the session has not reached", () => {
    expect(run("sessionGate", { list: [{ id: "a" }, { id: "b" }], field: "id", state: { tags: { a: 1 } }, not: true }).map((r: { id: string }) => r.id)).toEqual(["b"]);
  });
  it("branch copies the first moves under a new session id, and the original is untouched", () => {
    const state = at(game, 4), rows = run("sessionBranch", { state, to: "b1", upTo: 3 });
    expect(rows.map((r: Move) => r.id)).toEqual(["b1-1-Ann", "b1-2-Ben", "b1-3-Ann"]);
    expect(fold(def, "b1", "seed", P, rows).step).toBe(3);
    expect(run("sessionBranch", { state, to: "b2" })).toHaveLength(4);
    expect(at(game).step).toBe(10);
  });
});
