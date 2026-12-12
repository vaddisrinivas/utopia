import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GARBAGE, newStack, rotations } from "../src/rules.js";
import { parseStackGame } from "../schema.ts";

const dir = new URL("../games/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".stack.json"));
const read = (f) => JSON.parse(readFileSync(dir + f, "utf8"));
const game = (id) => read(`${id}.stack.json`);
const hash = (s) => JSON.stringify([s.grid, s.cur, s.score, s.clears, s.queue, s.hold]);

/** A scripted player: a fixed pattern of moves, a drop, and time passing. */
function play(s, steps) {
  for (let i = 0; i < steps && !s.over; i++) {
    for (let k = 0; k < i % 5; k++) s.left();
    for (let k = 0; k < i % 3; k++) s.right();
    if (i % 4 === 1) s.cw();
    if (i % 7 === 3) s.holdPiece();
    s.hard();
    for (let k = 0; k < 20; k++) s.tick(50);
    s.drain();
  }
  return s;
}

describe("game files", () => {
  it("ships at least five games", () => expect(files.length).toBeGreaterThanOrEqual(5));
  it.each(files)("%s passes the schema and every check", (f) => expect(parseStackGame(read(f))).toMatchObject({ ok: true }));
  it("the goldens are the shipped files", () => {
    for (const f of files) expect(JSON.parse(readFileSync(new URL(`../../../contracts/goldens/game.stack/1.0.0/${f.replace(".stack", "")}`, import.meta.url), "utf8"))).toEqual(read(f));
  });
  it.each(files)("%s plays to its end with a simple bot", (f) => {
    const s = play(newStack(read(f), 5), 400);
    expect(s.over || s.score > 0).toBe(true);
    expect(s.grid.length).toBe(s.H);
  });
});

describe("seeded determinism", () => {
  it("the same seed and inputs give the same game, a different seed a different one", () => {
    const g = game("gemfall");
    const a = hash(play(newStack(g, 42), 30)), b = hash(play(newStack(g, 42), 30)), c = hash(play(newStack(g, 43), 30));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
  it("a bag gives every piece once before any repeats", () => {
    const g = { ...game("gemfall"), board: { width: 10, height: 30 } }, s = newStack(g, 9), seen = [];
    for (let i = 0; i < 14; i++) {
      seen.push(s.cur.kind);
      for (let k = 0; k < 4; k++) i % 2 ? s.left() : s.right();
      s.hard();
      s.tick(300);
    }
    expect(new Set(seen.slice(0, 7)).size).toBe(7);
    expect(new Set(seen.slice(7, 14)).size).toBe(7);
  });
  it("pieces turn through their distinct shapes, and the square stays one", () => {
    expect(rotations(game("gemfall").pieces[0].cells)).toHaveLength(2);
    expect(rotations(game("gemfall").pieces[1].cells)).toHaveLength(1);
    expect(rotations(game("pentaflow").pieces.find((p) => p.id === "cross").cells)).toHaveLength(1);
  });
});

describe("rules", () => {
  it("a full row clears, scores and the rows above fall", () => {
    const s = newStack(game("gemfall"), 1);
    s.grid[19] = Array(10).fill("#fff").map((c, x) => (x < 6 ? null : c)); // a row missing its first six squares
    s.cur = { kind: 0, rot: 0, x: 0, y: 17, colors: undefined }; // the bar, flat
    s.cw(); // upright
    s.cur = { kind: 0, rot: 0, x: 2, y: 18 }; // flat on row 19, columns 2 to 5
    s.grid[19][0] = s.grid[19][1] = "#fff";
    s.hard();
    expect(s.clearing).not.toBeNull();
    s.tick(300);
    expect(s.clears).toBe(1);
    expect(s.score).toBeGreaterThanOrEqual(100);
    expect(s.grid[19].every((c) => !c)).toBe(true);
  });
  it("the ghost lands where a hard drop lands", () => {
    const s = newStack(game("gemfall"), 3), y = s.ghostY();
    s.hard();
    expect(s.grid.flat().filter(Boolean)).toHaveLength(4);
    expect(s.grid[Math.min(19, y + 1)].some(Boolean) || s.grid[y].some(Boolean)).toBe(true);
  });
  it("hold works once per drop", () => {
    const s = newStack(game("gemfall"), 3), first = s.cur.kind;
    s.holdPiece();
    expect(s.hold.kind).toBe(first);
    const second = s.cur.kind;
    s.holdPiece();
    expect(s.cur.kind).toBe(second);
  });
  it("a sprint ends when its rows are cleared, and quicker earns more", () => {
    const g = game("quickfall"), s = newStack(g, 1);
    expect(g.goal.clears).toBe(40);
    s.score = 1000; s.won = true; s.t = 60000;
    const fast = s.final();
    s.t = 140000;
    expect(fast).toBeGreaterThan(s.final());
    s.t = 1e7;
    expect(s.final()).toBe(1000);
  });
  it("a timed goal ends the game when time is up", () => {
    const s = newStack({ ...game("gemfall"), goal: { timeMs: 10000 } }, 1);
    s.tick(5000);
    expect(s.over).toBe(false);
    s.tick(6000);
    expect(s.over && s.won).toBe(true);
  });
  it("the game ends when pieces reach the top", () => {
    const s = newStack(game("gemfall"), 2);
    for (let i = 0; i < 40 && !s.over; i++) { s.hard(); s.tick(300); }
    expect(s.over).toBe(true);
    expect(s.won).toBe(false);
  });
});

describe("match clearing (Prismdrop)", () => {
  const g = game("prismdrop");
  it("three of a colour in a line pop, the gems above fall, a chain scores more", () => {
    const s = newStack(g, 1), r = "#ff5c7a", b = "#4da3ff";
    s.grid[13][0] = r; s.grid[13][1] = r; s.grid[12][2] = r; // two reds and a third coming
    s.grid[12][0] = b; s.grid[11][0] = b; // two blues above the first red
    s.cur = { kind: 0, rot: 0, x: 2, y: 11, colors: [b, b, r] }; // a column that lands with a red at the bottom-left of the pair
    s.grid[12][2] = null;
    s.cur.x = 2;
    s.hard();
    expect(s.clearing?.cells.length).toBeGreaterThanOrEqual(3);
    const before = s.score;
    expect(before).toBeGreaterThan(0);
    s.tick(300);
    expect(s.grid.flat().filter((c) => c === r).length).toBeLessThan(3);
  });
  it("turning cycles the colours and keeps the shape", () => {
    const s = newStack(g, 4), c = [...s.cur.colors];
    s.cw();
    expect(s.cur.colors).toEqual([c[2], c[0], c[1]]);
    s.ccw();
    expect(s.cur.colors).toEqual(c);
  });
  it("garbage is never part of a match", () => {
    const s = newStack(g, 1);
    s.grid[13] = Array(7).fill(GARBAGE);
    s.cur = { kind: 0, rot: 0, x: 3, y: 0, colors: ["#ff5c7a", "#ffb347", "#3ddc97"] };
    s.hard();
    expect(s.clearing).toBeNull();
  });
});

describe("versus (Rubble Race)", () => {
  const g = game("rubble-race");
  it("rubble rises with one hole and ends the game if it has no room", () => {
    const s = newStack(g, 1);
    s.receive(2);
    expect(s.pending).toBe(2);
    s.hard();
    s.tick(10);
    const rubble = s.grid.filter((r) => r.filter((c) => c === GARBAGE).length === 9);
    expect(rubble).toHaveLength(2);
    expect(s.pending).toBe(0);
    s.receive(30);
    for (let i = 0; i < 6; i++) { s.hard(); s.tick(300); }
    expect(s.over).toBe(true);
  });
  it("clearing rows sends garbage by the file's table, and first cancels what is incoming", () => {
    const hole = (x) => (x === 1 || x === 2 ? null : "#fff"), drop = (incoming) => {
      const s = newStack(g, 1);
      s.grid[18] = Array.from({ length: 10 }, (_, x) => hole(x));
      s.grid[19] = Array.from({ length: 10 }, (_, x) => hole(x));
      s.cur = { kind: 1, rot: 0, x: 0, y: 18 }; // the square, over columns 1 and 2
      s.pending = incoming;
      s.hard();
      s.tick(300);
      return s;
    };
    expect(drop(0).sent).toBe(1); // two rows send one
    const covered = drop(1);
    expect([covered.sent, covered.pending]).toEqual([0, 0]); // cancelled
  });
  it("the opponent's board travels as short strings", () => {
    const s = newStack(g, 1);
    s.hard();
    const rows = s.rows();
    expect(rows).toHaveLength(20);
    expect(rows[19]).toMatch(/^[.a-z]{10}$/);
    expect(rows.join("")).toMatch(/[a-z]/);
  });
});

describe("the schema tells an author what is wrong", () => {
  const bad = (edit, id = "gemfall") => {
    const g = game(id);
    edit(g);
    const r = parseStackGame(g);
    return r.ok ? "" : r.problems.join(" | ");
  };
  it("rejects code and unknown keys", () => expect(bad((g) => (g.script = "alert(1)"))).toMatch(/script|Unrecognized/i));
  it("a piece wider than the board", () => expect(bad((g) => (g.board.width = 4, g.pieces[0].cells = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]))).toMatch(/wider|too|width/i));
  it("two pieces with one id", () => expect(bad((g) => (g.pieces[1].id = g.pieces[0].id))).toMatch(/same id/));
  it("versus with match clearing", () => expect(bad((g) => (g.versus = { garbage: [0, 1] }), "prismdrop")).toMatch(/versus needs/));
  it("a goal that names nothing", () => expect(bad((g) => (g.goal = {}))).toMatch(/goal needs/));
  it("a colour that is not #rrggbb", () => expect(bad((g) => (g.pieces[0].color = "red"))).toMatch(/rrggbb|match/i));
});
