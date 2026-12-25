// @no-shell
// Card and turn games as data (packages/blocks/gamePresets.ts): a memory-pairs game and a sequence-echo game that really play, through taps only.
import { describe, expect, it } from "vitest";
import { Game } from "@utopia/blocks/game";
import { gameProblems, type GameDef } from "@utopia/blocks/gameDef";
import "@utopia/runtime/functions"; // registers the functions the game engine reads through its port (ADR 0097)

const tick = (g: Game, n = 1) => { for (let i = 0; i < n; i++) g.step(); };
const tapAt = (g: Game, x: number, y: number) => { g.pulse("tap", [x, y]); tick(g); };
const SYMS = ["🍎", "🍋", "🍇", "🍒", "🥝", "🍑"];
const pairsDef = { preset: "pairs", symbols: SYMS, seed: 3 } as GameDef;
const thing = (g: Game, id: string) => g.frame().seen.find((t) => t.id === id)!;
const slotOf = (g: Game, i: number) => ({ x: thing(g, `f${i}`).x, y: thing(g, `f${i}`).y });
const glyph = (g: Game, i: number) => (thing(g, `f${i}`).sprite as { glyph: string }).glyph;

describe("preset pairs", () => {
  it("passes the game check and deals a full shuffled grid", () => {
    expect(gameProblems(pairsDef)).toEqual([]);
    const g = new Game(pairsDef); g.start(); tick(g);
    const spots = new Set(Array.from({ length: 12 }, (_, i) => `${slotOf(g, i).x},${slotOf(g, i).y}`));
    expect(spots.size).toBe(12);
  });
  it("flips two, keeps a match, flips a miss back, counts turns, wins when all pairs are found", () => {
    const g = new Game(pairsDef); g.start(); tick(g);
    const mate = (i: number) => (glyph(g, i) === glyph(g, (i + 1) % 12) ? (i + 1) % 12 : [...Array(12).keys()].find((j) => j !== i && glyph(g, j) === glyph(g, i))!);
    const flip = (i: number) => tapAt(g, slotOf(g, i).x, slotOf(g, i).y);
    const wrong = [...Array(12).keys()].find((j) => j !== 0 && glyph(g, j) !== glyph(g, 0))!;
    flip(0); flip(wrong);
    expect(g.score).toBe(1);
    tick(g, 60); // the miss flips back
    expect(thing(g, "c0").w).toBe(52);
    for (let i = 0; i < 12; i++) if (thing(g, `c${i}`).w === 52) { flip(i); flip(mate(i)); tick(g, 60); }
    expect(g.status).toBe("won");
    expect(g.score).toBeLessThan(12);
  });
  it("deals a different board on the next game", () => {
    const g = new Game(pairsDef); g.start(); tick(g);
    const first = JSON.stringify(Array.from({ length: 12 }, (_, i) => slotOf(g, i)));
    g.restart(); g.start(); tick(g);
    expect(JSON.stringify(Array.from({ length: 12 }, (_, i) => slotOf(g, i)))).not.toBe(first);
  });
});

describe("preset echo", () => {
  const def = { preset: "echo", symbols: ["A", "B", "C", "D"], rounds: 3, seed: 5 } as GameDef;
  it("passes the check, plays a growing sequence, scores rounds, loses on a wrong pad", () => {
    expect(gameProblems(def)).toEqual([]);
    const g = new Game(def); g.start();
    const seen: number[] = [], pad = (k: number) => tapAt(g, 30 + 60 * (k % 3), 30 + 60 * Math.floor(k / 3));
    const watch = () => { seen.length = 0; let last = -1; for (let i = 0; i < 600 && !(g as unknown as { values: { phase: number } }).values.phase; i++) { tick(g); const lit = (g as unknown as { values: { lit: number } }).values.lit; if (lit >= 0 && lit !== last) seen.push(lit); last = lit; } };
    for (let round = 1; round <= 2; round++) { watch(); expect(seen.length).toBe(round); seen.forEach(pad); tick(g, 30); expect(g.score).toBe(round); }
    watch(); const wrong = (seen[0] + 1) % 4; pad(wrong);
    expect(g.status).toBe("lost");
  });
});

describe("preset board", () => {
  const def = { preset: "board", cols: 3, win: 3, seed: 2 } as GameDef;
  const v = (g: Game) => (g as unknown as { values: Record<string, number> }).values;
  const cell = (g: Game, i: number) => tapAt(g, 30 + 60 * (i % 3), 30 + 60 * Math.floor(i / 3));
  it("passes the check; every size and win length expands within the kit limits", () => {
    expect(gameProblems(def)).toEqual([]);
    for (const [rows, cols, win] of [[3, 3, 3], [4, 4, 4], [4, 4, 3], [2, 4, 2]]) expect(gameProblems({ preset: "board", rows, cols, win } as GameDef)).toEqual([]);
  });
  it("places a mark, the bot replies, X wins on a line, or the board fills", () => {
    const g = new Game(def); g.start(); tick(g);
    cell(g, 4); tick(g, 3);
    expect(v(g).s4).toBe(1);
    expect(Array.from({ length: 9 }, (_, i) => v(g)[`s${i}`]).filter((x) => x === 2)).toHaveLength(1);
    cell(g, 4); tick(g, 3); // occupied: ignored
    expect(v(g).moves).toBe(2);
  });
  it("two players alternate and a row wins", () => {
    const g = new Game({ ...def, players: "two" } as GameDef); g.start(); tick(g);
    for (const i of [0, 3, 1, 4, 2]) cell(g, i);
    tick(g, 2);
    expect(g.status).toBe("won"); expect(g.score).toBe(3);
  });
  it("a full board with no line is a draw and a diagonal on 3-in-4x4 wins", () => {
    const d = new Game({ ...def, players: "two" } as GameDef); d.start(); tick(d);
    for (const i of [0, 1, 2, 4, 3, 5, 7, 6, 8]) cell(d, i);
    tick(d, 2); expect(d.status).toBe("lost"); expect(d.score).toBe(1);
    const w = new Game({ preset: "board", rows: 4, cols: 4, win: 3, players: "two" } as GameDef); w.start(); tick(w);
    for (const i of [0, 3, 5, 7, 10]) tapAt(w, 30 + 60 * (i % 4), 30 + 60 * Math.floor(i / 4));
    tick(w, 2); expect(w.status).toBe("won");
  });
  it("greedy bot wins when it can, else blocks", () => {
    const set = (g: Game, o: Record<string, number>) => Object.assign(v(g), o);
    const g = new Game({ ...def, bot: "greedy" } as GameDef); g.start(); tick(g);
    set(g, { s0: 1, s1: 1, moves: 2, turn: 2 }); tick(g, 3);
    expect(v(g).s2).toBe(2);
    const h = new Game({ ...def, bot: "greedy" } as GameDef); h.start(); tick(h);
    set(h, { s0: 1, s1: 1, s3: 2, s4: 2, moves: 4, turn: 2 }); tick(h, 3);
    expect(v(h).s5).toBe(2);
    expect(gameProblems({ preset: "board", rows: 4, cols: 4, win: 3, bot: "greedy" } as GameDef)).toEqual([]);
  });
  it("restart clears the board", () => {
    const g = new Game({ ...def, players: "two" } as GameDef); g.start(); tick(g); cell(g, 0); tick(g);
    g.restart(); g.start(); tick(g);
    expect(v(g).s0).toBe(0); expect(v(g).moves).toBe(0);
  });
});

describe("preset game apps", () => {
  it.each(["memory-pairs", "sequence-echo", "tic-tac-toe"])("%s is a valid app (check) with one Game component", async (f) => {
    const { check } = await import("@utopia/runtime/package");
    const app = JSON.parse((await import("node:fs")).readFileSync(`test/fixtures/presets/${f}.utopia.json`, "utf8"));
    expect(check(app)).toEqual([]);
    expect(app.messages[0].createSurface.components.filter((c: { component: string }) => c.component === "Game")).toHaveLength(1);
  });
});

describe("preset tap (whack-a-mole)", () => {
  const def = { preset: "tap", cols: 3, win: 2, seed: 4 } as GameDef;
  it("passes the check; tapping the mole scores and moves it; `win` hits win", () => {
    expect(gameProblems(def)).toEqual([]);
    const g = new Game(def); g.start(); tick(g);
    const mole = () => thing(g, "mole");
    tapAt(g, mole().x, mole().y);
    expect(g.score).toBe(1);
    tapAt(g, mole().x, mole().y);
    expect(g.status).toBe("won");
  });
  it("a tap on an empty hole does not score", () => {
    const g = new Game(def); g.start(); tick(g);
    const m = thing(g, "mole"), far = m.x > 90 ? 30 : 150;
    tapAt(g, far, m.y);
    expect(g.score).toBe(0);
  });
});
