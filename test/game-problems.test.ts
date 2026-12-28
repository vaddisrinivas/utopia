// What each game schema cannot say (games/<id>/schema.ts): every problem, from a game that shows it, and the words it is told in.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { boardGameProblems, classicProblems } from "../games/board/schema";
import { buildKitProblems } from "../games/build/schema";
import { stackGameProblems } from "../games/stack/schema";
import { tapGameProblems } from "../games/tap/schema";

type J = any;
const game = (p: string): J => JSON.parse(readFileSync(`games/${p}`, "utf8"));
/** What `problems` says about a shipped game after `change`. */
const after = (problems: (g: J) => string[], file: string, change: (g: J) => void = () => {}) => { const g = game(file); change(g); return problems(g); };

describe("tap", () => {
  const tap = (change?: (g: J) => void, file = "slab-spire") => after(tapGameProblems, `tap/games/${file}.tap.json`, change);
  const as = (mode: string, play: J, more: J = {}) => tap((g) => Object.assign(g, { mode, play }, more));
  it("finds nothing in the shipped games", () => {
    for (const f of ["kite-gust", "lane-lynx", "lumen-keys", "moonvine", "plink-hoops", "prism-gates", "slab-spire", "whirlspire"]) expect(tap(undefined, f), f).toEqual([]);
  });
  it("speed, scoring and colours", () => {
    expect(tap((g) => { g.speed = { start: 2, max: 1, ramp: 9 }; g.scoring = { hit: 3, perfect: 2 }; })).toEqual(["speed.max is below speed.start: the game would slow down", "scoring.perfect is below scoring.hit"]);
    const few = "theme.colors has fewer colours than the gates need (play.colors)";
    expect(tap((g) => { g.theme = { dark: { colors: ["a", "b"] } }; })).toEqual([few]);
    expect(as("gate", { colors: 4 }, { theme: { dark: { colors: ["a", "b", "c"] }, light: { colors: ["a", "b", "c"] } } })).toEqual([few, few]);
    expect(as("gate", {}, { theme: { dark: { colors: ["a", "b", "c"] } } })).toEqual([]);
    expect(tap((g) => { g.theme = { dark: { colors: [1, 2, 3] }, light: { colors: [1, 2, 3, 4] } }; })).toEqual(["theme.light.colors and theme.dark.colors must have the same number of colours"]);
  });
  it.each([
    ["stack", { tol: 1.5 }, "play.tol is as large as half the block: every drop would be perfect"],
    ["stack", { tol: 0.5, w: 1 }, "play.tol is as large as half the block: every drop would be perfect"],
    ["stack", {}, ""],
    ["swing", { dx: [6, 5] }, "play.dx is [least, most]: the first number is above the second"],
    ["swing", { dx: [5, 6] }, ""],
    ["swing", {}, ""],
    ["drop", { hmin: 3 }, "play.hmin must be below play.hmax"],
    ["drop", { hmax: 1 }, "play.hmin must be below play.hmax"],
    ["drop", {}, ""],
    ["helix", { segs: 6 }, "play.gap plus play.haz leaves fewer than 2 solid segments in a ring"],
    ["helix", { gap: 6, haz: 5 }, "play.gap plus play.haz leaves fewer than 2 solid segments in a ring"],
    ["helix", {}, ""],
    ["beat", { perfect: 0.3, good: 0.2 }, "play.perfect must be a tighter window than play.good"],
    ["beat", {}, ""],
    ["flap", {}, ""],
    ["lanes", {}, ""],
  ])("%s %o", (mode, play, said) => expect(as(mode, play)).toEqual(said ? [said] : []));
});

describe("board", () => {
  const board = (change?: (g: J) => void, file = "beacon-isles") => after(boardGameProblems, `board/games/${file}.board.json`, change);
  const hexGame = (more: J) => board((g) => Object.assign(g, { board: { shape: "hex", radius: 1 }, players: { min: 2, max: 2 }, setup: [], turns: { each: 2 }, moves: [{ on: "empty", label: "Plant" }], piece: { name: "p", maxLevel: 2 }, scoring: { by: "pieces" }, influence: undefined }, more));
  it("finds nothing in the shipped territory games", () => {
    for (const f of ["beacon-isles", "lantern-grid"]) expect(board(undefined, f), f).toEqual([]);
    expect(hexGame({})).toEqual([]);
  });
  it("players, moves, rays and turns", () => {
    expect(hexGame({ players: { min: 3, max: 2 } })).toEqual(["players.min is above players.max"]);
    expect(hexGame({ moves: [{ on: "empty", label: "a" }, { on: "empty", label: "b" }] })).toEqual(["moves: at most one move per `on` (empty, own)"]);
    expect(hexGame({ scoring: { by: "control" } })).toEqual(["scoring.by control needs an `influence` block: without rays no empty tile is ever controlled"]);
    expect(hexGame({ influence: { directions: "square4" } })).toEqual(["influence.directions square4 does not fit a hex board (hex6 for hex, square4 or square8 for square)"]);
    expect(hexGame({ influence: { directions: "hex6" } })).toEqual([]);
    expect(hexGame({ board: { shape: "square", width: 3, height: 3 }, influence: { directions: "hex6" } })).toEqual(["influence.directions hex6 does not fit a square board (hex6 for hex, square4 or square8 for square)"]);
    expect(hexGame({ players: { min: 2, max: 4 }, turns: { each: { "3": 1 } } })).toEqual(["turns.each has no entry for 2 players", "turns.each has no entry for 4 players"]);
    expect(hexGame({ moves: [{ on: "own", label: "Up" }] })).toEqual(["nothing can ever be placed: add a move on `empty` or a `setup`"]);
    expect(hexGame({ moves: [{ on: "own", label: "Up" }], setup: [{ at: [0, 0], owner: 0 }] })).toEqual([]);
    const full = "more turns than tiles: with only an `empty` move the board fills up; add a raise move or lower turns.each";
    expect(hexGame({ turns: { each: 4 } })).toEqual([full]);
    expect(hexGame({ turns: { each: { "2": 4 } } })).toEqual([full]);
    expect(hexGame({ turns: { each: 4 }, moves: [{ on: "empty", label: "a" }, { on: "own", label: "b" }] })).toEqual([]);
    expect(hexGame({ board: { shape: "square", width: 3, height: 3 }, turns: { each: 5 } })).toEqual([full]);
  });
  it("draughts and reversi need an even board", () => {
    const sized = (file: string, size: number) => after(classicProblems, `board/games/${file}.board.json`, (g) => { g.rules.options = { ...g.rules.options, size }; });
    for (const file of ["checkers", "reversi"]) {
      expect(sized(file, 9), file).toEqual(["rules.options.size must be an even number"]);
      expect(sized(file, 8), file).toEqual([]);
    }
    expect(sized("go-9", 9)).toEqual([]);
  });
  it("the pieces on the board, seat colours and levels", () => {
    expect(hexGame({ setup: [{ at: [1, 1], owner: 2, level: 3 }] })).toEqual(["setup: [1, 1] is off the board", "setup: owner 2 is above the largest player count", "setup: level above piece.maxLevel at [1, 1]"]);
    for (const at of [[2, 0], [0, 2], [-1, -1]]) expect(hexGame({ setup: [{ at, owner: 0 }] }), String(at)).toEqual([`setup: [${at[0]}, ${at[1]}] is off the board`]);
    for (const at of [[-1, 0], [0, -1], [3, 0], [0, 3]]) expect(hexGame({ board: { shape: "square", width: 3, height: 3 }, setup: [{ at, owner: 0 }] }), String(at)).toEqual([`setup: [${at[0]}, ${at[1]}] is off the board`]);
    expect(hexGame({ board: { shape: "square", width: 3, height: 3 }, setup: [{ at: [2, 2], owner: 1, level: 2 }] })).toEqual([]);
    expect(hexGame({ players: { min: 2, max: 2, colors: ["#000000"] } })).toEqual(["players.colors needs one colour per seat"]);
    expect(hexGame({ moves: [{ on: "empty", label: "Plant", level: 3 }] })).toEqual(["move Plant: level above piece.maxLevel"]);
  });
});

describe("stack", () => {
  const stack = (change?: (g: J) => void, file = "quickfall") => after(stackGameProblems, `stack/games/${file}.stack.json`, change);
  const bare = (more: J) => stack((g) => Object.assign(g, { board: { width: 4, height: 8 }, pieces: [{ id: "a", cells: [[0, 0], [1, 0], [2, 0]] }], clear: { kind: "rows" }, scoring: {}, versus: undefined, goal: undefined, speed: { startMs: 500, minMs: 100 } }, more));
  it("finds nothing in the shipped games", () => {
    for (const f of ["gemfall", "pentaflow", "prismdrop", "quickfall", "rubble-race"]) expect(stack(undefined, f), f).toEqual([]);
    expect(bare({})).toEqual([]);
  });
  it("pieces", () => {
    expect(bare({ pieces: [{ id: "a", cells: [[0, 0]] }, { id: "a", cells: [[4, 0], [4, 0]] }] })).toEqual(["pieces: two pieces have the same id", "piece a is wider than the board", "piece a lists a square twice"]);
  });
  it("clearing, versus, goals and speed", () => {
    expect(bare({ clear: { kind: "match" }, pieces: [{ id: "a", cells: [[0, 0]] }], versus: {} })).toEqual(["match clearing: a piece of fewer than 3 gems is too small to play; use 3 or more", "versus needs clear.kind rows: garbage is sent by clearing rows"]);
    expect(bare({ clear: { kind: "match" }, scoring: { gem: 1 } })).toEqual([]);
    expect(bare({ scoring: { gem: 1 } })).toEqual(["scoring.gem only applies to match clearing"]);
    expect(bare({ versus: {}, goal: { clears: 1 } })).toEqual(["versus has no goal: the first to top out loses"]);
    expect(bare({ goal: {} })).toEqual(["goal needs `clears` or `timeMs`"]);
    expect(bare({ goal: { timeMs: 9, parMs: 9 } })).toEqual(["goal.parMs only applies with goal.clears"]);
    expect(bare({ goal: { clears: 3, parMs: 9 } })).toEqual([]);
    expect(bare({ speed: { startMs: 100, minMs: 500 } })).toEqual(["speed.minMs is above speed.startMs"]);
  });
});

describe("build", () => {
  const build = (change?: (g: J) => void, file = "brickyard") => after(buildKitProblems, `build/games/${file}.build.json`, change);
  const bare = (more: J) => build((g) => Object.assign(g, { baseplate: { size: 4 }, bricks: { plank: { size: [2, 1] } }, palette: { red: "#ff0000" }, materials: undefined, zones: undefined, build: [], challenge: { checks: [] } }, more));
  it("finds nothing in the shipped kits", () => {
    for (const f of ["brickyard", "keepfall", "open-yard", "spanwright", "starhopper"]) expect(build(undefined, f), f).toEqual([]);
    expect(bare({ build: undefined })).toEqual([]);
  });
  it("bricks, colours and the edges of the plate", () => {
    expect(bare({ build: [{ brick: "nope", color: "blue", x: 0, z: 0 }] })).toEqual(['brick "nope" is not in the bricks', 'colour "blue" is not in the palette']);
    expect(bare({ build: [{ brick: "plank", color: "red", x: 0, z: 1 }] })).toEqual([]);
    expect(bare({ build: [{ brick: "plank", color: "red", x: 0, z: 1, rot: 90 }] })).toEqual(["build: a plank at [0, 1] is off the baseplate"]);
    for (const [x, z] of [[-3, 0], [0, -3], [1, 0], [0, 2]]) expect(bare({ build: [{ brick: "plank", color: "red", x, z }] }), `${x},${z}`).toEqual([`build: a plank at [${x}, ${z}] is off the baseplate`]);
    expect(bare({ materials: { red: {}, blue: {} } })).toEqual(['materials: "blue" is not a palette colour']);
    expect(bare({ palette: {} })).toEqual(["palette is empty"]);
  });
  it("the challenge's checks", () => {
    expect(bare({ challenge: { checks: [{ kind: "count", brick: "x", color: "y" }, { kind: "count" }, { kind: "height" }] } })).toEqual(['brick "x" is not in the bricks', 'colour "y" is not in the palette']);
    expect(bare({ zones: [{ id: "a" }], challenge: { checks: [{ kind: "link", from: "a", to: "b" }], test: {} } })).toEqual(['challenge: zone "b" is not in zones']);
    expect(bare({ challenge: { checks: [{ kind: "count" }], test: {} } })).toEqual(["challenge.test needs a link check: a load test needs something to carry across"]);
  });
});
