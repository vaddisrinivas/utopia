import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildChart, LEVELS, newRun, perfectPlayer } from "../src/chart.js";
import { parseMoveRoutine } from "../schema.ts";

const dir = new URL("../games/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".move.json"));
const read = (f) => JSON.parse(readFileSync(dir + f, "utf8"));
const routine = (id) => read(`${id}.move.json`);

describe("routine files", () => {
  it("ships at least five routines, covering each kind", () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
    expect(new Set(files.map((f) => read(f).kind))).toEqual(new Set(["cardio", "warmup", "boxing", "dance", "stretch"]));
  });
  it.each(files)("%s passes the schema", (f) => expect(parseMoveRoutine(read(f))).toMatchObject({ ok: true }));
  it("the goldens are the shipped files", () => {
    for (const f of files) expect(JSON.parse(readFileSync(new URL(`../../../contracts/goldens/game.move/1.0.0/${f.replace(".move", "")}`, import.meta.url), "utf8"))).toEqual(read(f));
  });
});

describe("the chart", () => {
  it.each(files)("%s has targets at every difficulty, easy gentler than hard", (f) => {
    const r = read(f), [easy, normal, hard] = LEVELS.map((l) => buildChart(r, l));
    for (const c of [easy, normal, hard]) { expect(c.notes.length).toBeGreaterThan(20); expect(c.notes.every((n) => r.lanes.some((l) => l.id === n.lane))).toBe(true); }
    expect(easy.notes.length / easy.end).toBeLessThan(normal.notes.length / normal.end); // fewer targets a second
    expect(easy.bars.length).toBe(0);
    expect(hard.beat).toBeLessThan(normal.beat);
    expect(easy.window.good).toBeGreaterThan(hard.window.good);
  });
  it("no target hides under a duck bar", () => {
    const c = buildChart(routine("pulse-run"), "normal");
    for (const b of c.bars) expect(c.notes.some((n) => Math.abs(n.at - b.at) < c.beat * 0.75)).toBe(false);
  });
  it("is the same every time", () => expect(JSON.stringify(buildChart(routine("jabline"), "hard"))).toBe(JSON.stringify(buildChart(routine("jabline"), "hard"))));
  it("a double asks for both hands at once", () => {
    const c = buildChart(routine("pulse-run"), "normal"), r = routine("pulse-run"), hand = (id) => r.lanes.find((l) => l.id === id).hand;
    const at = new Map();
    for (const n of c.notes) at.set(n.at, [...(at.get(n.at) || []), hand(n.lane)]);
    expect([...at.values()].some((x) => x.includes("left") && x.includes("right"))).toBe(true);
  });
});

describe("a run", () => {
  const r = routine("pulse-run");
  it("starts at nothing", () => expect(newRun(r)).toMatchObject({ score: 0, combo: 0, hits: 0, misses: 0, done: false }));
  it("a perfect player hits everything and builds the multiplier", () => {
    const run = perfectPlayer(newRun(r));
    expect(run.misses).toBe(0);
    expect(run.hits).toBe(run.notes.length);
    expect(run.perfects).toBe(run.hits);
    expect(run.best).toBe(run.hits);
    expect(run.done).toBe(true);
    expect(run.score).toBeGreaterThan(run.hits * r.scoring.perfect);
    expect(run.mult()).toBe(r.scoring.comboMax);
  });
  it("hits are judged by distance: perfect, good, or not at all", () => {
    const run = newRun(r), n = run.notes[0];
    expect(run.strike(n.lane, n.at + 0.2 * 2)).toBe(false); // outside the window
    expect(run.strike(n.lane, n.at + (run.window.perfect + 5) / 1000)).toBe(true);
    expect(run.perfects).toBe(0);
    expect(run.score).toBe(r.scoring.good);
    const m = run.notes[1];
    run.strike(m.lane, m.at + 0.01);
    expect(run.perfects).toBe(1);
  });
  it("a target that gets past is a miss and breaks the streak", () => {
    const run = newRun(r);
    run.strike(run.notes[0].lane, run.notes[0].at);
    expect(run.combo).toBe(1);
    run.tick(run.notes[1].at + 1);
    expect(run.misses).toBeGreaterThan(0);
    expect(run.combo).toBe(0);
    expect(run.best).toBe(1);
  });
  it("a duck bar needs ducking", () => {
    const hi = newRun(r), lo = newRun(r), b = hi.bars[0];
    hi.ducking = true;
    hi.tick(b.at + 0.01);
    lo.tick(b.at + 0.01);
    expect(hi.ducks).toBe(1);
    expect(lo.ducks).toBe(0);
  });
  it("one strike takes one target, never two", () => {
    const run = newRun(r), n = run.notes[0];
    expect(run.strike(n.lane, n.at)).toBe(true);
    expect(run.strike(n.lane, n.at)).toBe(false);
    expect(run.hits).toBe(1);
  });
  it("the calorie figure is an estimate that rises with intensity", () => {
    const warm = newRun(routine("ember-start")).kcal(), box = newRun(routine("jabline")).kcal();
    expect(box).toBeGreaterThan(warm);
    expect(box).toBeLessThan(600);
  });
  it("names the section it is in", () => {
    const run = newRun(r);
    expect(run.section()).toBe("Get ready");
    run.tick(run.sections[1].at + 0.5);
    expect(run.section()).toBe(r.sections[1].name);
  });
});

describe("the schema tells an author what is wrong", () => {
  const bad = (edit) => { const g = routine("pulse-run"); edit(g); const r = parseMoveRoutine(g); return r.ok ? "" : r.problems.join(" | "); };
  it("rejects code", () => expect(bad((g) => (g.script = "x"))).toMatch(/Unrecognized|script/i));
  it("a pattern naming a lane that does not exist", () => expect(bad((g) => (g.sections[0].pattern = ["ZZ"]))).toMatch(/not a lane/));
  it("two lanes on one key", () => expect(bad((g) => (g.lanes[1].key = g.lanes[0].key))).toMatch(/same key/));
  it("one hand only", () => expect(bad((g) => g.lanes.forEach((l) => (l.hand = "left")))).toMatch(/left and one right/));
  it("a missing difficulty", () => expect(bad((g) => delete g.levels.hard)).toMatch(/levels/));
  it("a window that is the wrong way round", () => expect(bad((g) => (g.scoring.windowMs = { perfect: 300, good: 100 }))).toMatch(/wider/));
});
