// @vitest-environment jsdom
// SC8 acceptance (ADR 0078, 0067): the Echo game "Hollowtone". What a person can do when it is done:
// open a valid app; send a pulse and see stone flash where the ring crosses it; steer by keys, tilt or stick; clear all four caves (shards open the exit); lose a life to a wraith; get a trophy and
// a spoken result at the end; every screen and button works; the demo track plays over the real screens.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import Ajv2020 from "ajv/dist/2020";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { Game, type GameEvent } from "../packages/blocks/game";
import { gameProblems, type GameDef } from "../packages/blocks/gameDef";
import { AppView } from "../src/renderer/AppView";
import { Replay } from "../src/renderer/Replay";
import { frames, type DemoTrack } from "../src/shell/demoTrack";
import { REDUCE_MOTION_KEY } from "../src/renderer/theme";
import { check, parsePackage, surfaces } from "../packages/runtime/package";
import { AppRuntime } from "../packages/runtime/runtime";
// @ts-expect-error tsx-only script path (a .mts import)
import { COLS, MAPS, TILE, echoGame } from "../scripts/showcase/echo.mts";
import { fakeDevice } from "./fakeDevice";

afterEach(() => { cleanup(); localStorage.clear(); });
type J = Record<string, any>;
const app = JSON.parse(readFileSync("apps/echo-game.utopia.json", "utf8")) as J, pkg = () => parsePackage(app);
const def = () => echoGame() as GameDef & J;

/** Tile path from the start to each goal in order (BFS over floor), as tile centres. */
const route = (map: string[], from: [number, number], to: [number, number]) => {
  const key = (c: number, r: number) => r * COLS + c, prev = new Map<number, number>([[key(...from), -1]]), q = [from];
  while (q.length) {
    const [c, r] = q.shift()!;
    if (c === to[0] && r === to[1]) break;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc, nr = r + dr;
      if (map[nr]?.[nc] && map[nr][nc] !== "#" && !prev.has(key(nc, nr))) { prev.set(key(nc, nr), key(c, r)); q.push([nc, nr]); }
    }
  }
  if (!prev.has(key(...to))) return undefined;
  const out: [number, number][] = [];
  for (let k = key(...to); k !== -1; k = prev.get(k)!) out.unshift([k % COLS, Math.floor(k / COLS)]);
  return out;
};
const find = (map: string[], ch: string) => map.flatMap((l, r) => [...l].flatMap((x, c) => (x === ch ? [[c, r] as [number, number]] : [])));

describe("the caves", () => {
  it("the game passes the game checker and the app passes check()", () => {
    expect(gameProblems(def())).toEqual([]);
    expect(check(app)).toEqual([]);
  });
  it.each(MAPS.map((m) => [m.name, m] as const))("%s: right size, one start, one exit, shards and the start reach everything", (_n, m) => {
    expect(m.map.length).toBe(16);
    for (const l of m.map) expect(l.length).toBe(COLS);
    const [start] = find(m.map, "P"), [exit] = find(m.map, "X"), shards = find(m.map, "o");
    expect([find(m.map, "P").length, find(m.map, "X").length]).toEqual([1, 1]);
    expect(shards.length).toBeGreaterThanOrEqual(m.need);
    for (const g of [exit, ...shards, ...find(m.map, "w")]) expect(route(m.map, start, g), `reach ${g}`).toBeDefined();
  });
});

describe("a pulse", () => {
  it("lights stone where the ring crosses it, then the glints fade away; a pulse costs breath", () => {
    const g = new Game(def()); g.start();
    g.pulse("pad:button:0");
    for (let i = 0; i < 30; i++) g.step();
    const glints = () => [...g.things.values()].filter((t) => t.tags.includes("glint")).length;
    expect(glints()).toBeGreaterThan(3);
    expect(Number(g.values.breath)).toBeLessThan(90);
    expect(g.drain().some((e) => e.k === "sound" && e.name === "ping")).toBe(true);
    for (let i = 0; i < 400; i++) g.step();
    expect(glints()).toBe(0);
    expect(g.values.on).toBe(0);
  });
  it("a quiet pulse is cheaper, reaches less far and does not wake the wraiths", () => {
    const g = new Game(def()); g.start();
    g.pulse("swipe:up");
    for (let i = 0; i < 100; i++) g.step();
    expect(g.values.maxR).toBe(100);
    expect(Number(g.values.breath)).toBeGreaterThan(90);
    expect(g.values.alert).toBe(0);
  });
  it("standing still refills breath faster than moving", () => {
    const rest = (move: boolean) => {
      const g = new Game(def()); g.start(); g.values.breath = 10;
      if (move) g.feed("key:ArrowDown", 1);
      for (let i = 0; i < 120; i++) g.step();
      return Number(g.values.breath);
    };
    expect(rest(false)).toBeGreaterThan(rest(true) + 10);
  });
  it("the exit says which way it is for a screen reader and hums", () => {
    const g = new Game(def()); g.start();
    for (let i = 0; i < 80; i++) g.step();
    expect(g.describe()).toMatch(/hint exit (north|south|east|west)/);
    expect(g.drain().some((e) => e.k === "sound" && /^hum/.test(e.name))).toBe(true);
  });
});

describe("a run", () => {
  /** Walks the player along the route with the arrow keys, tile by tile. */
  const walkTo = (g: Game, path: [number, number][]) => {
    const lv = g.level;
    for (const [c, r] of path.slice(1)) {
      const tx = c * TILE + TILE / 2, ty = r * TILE + TILE / 2;
      for (let i = 0; i < 200; i++) {
        const p = g.things.get("player")!;
        const dx = tx - p.x, dy = ty - p.y;
        g.feed("key:ArrowRight", dx > 3 ? 1 : 0); g.feed("key:ArrowLeft", dx < -3 ? 1 : 0); g.feed("key:ArrowDown", dy > 3 ? 1 : 0); g.feed("key:ArrowUp", dy < -3 ? 1 : 0);
        g.step();
        if (g.status !== "playing" || g.level !== lv || Math.hypot(dx, dy) <= 3) break;
      }
      if (g.status !== "playing" || g.level !== lv) return;
    }
    for (const k of ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"]) g.feed(`key:${k}`, 0);
  };
  it("the exit stays sealed until the shards are in; then all four caves clear and the run is won", () => {
    const d = def();
    for (const l of d.levels!) l.entities = l.entities!.filter((e) => !e.tags?.includes("wraith")); // no wraiths: this tests the shards, the exit and the levels
    const g = new Game(d); g.start();
    const ends: GameEvent[] = [];
    for (let level = 0; level < MAPS.length && g.status === "playing"; level++) {
      const m = MAPS[level], goals = [...find(m.map, "o").slice(0, m.need)];
      expect(g.level).toBe(level);
      if (level === 0) { // straight to the exit first: sealed
        walkTo(g, route(m.map, find(m.map, "P")[0], find(m.map, "X")[0])!);
        expect(g.level).toBe(0);
        expect(g.drain().some((e) => e.k === "sound" && e.name === "locked")).toBe(true);
        expect(g.describe()).toMatch(/exit sealed/);
      }
      let at = find(m.map, "P")[0];
      const p = g.things.get("player")!; at = [Math.floor(p.x / TILE), Math.floor(p.y / TILE)];
      for (const to of [...goals, find(m.map, "X")[0]]) { walkTo(g, route(m.map, at, to)!); at = to; }
      ends.push(...g.drain());
    }
    expect(g.status).toBe("won");
    expect(ends.some((e) => e.k === "end" && e.outcome === "won")).toBe(true);
    expect(g.score).toBeGreaterThan(300);
  }, 180_000);
  it("a wraith costs a life and sends you back to the start; three lives gone ends the run", () => {
    const g = new Game(def()); g.restart(1); g.start();
    const w = [...g.things.values()].find((t) => t.tags.includes("wraith"))!, p = g.things.get("player")!;
    for (let n = 0; n < 3; n++) {
      p.x = w.x; p.y = w.y; (p as any).body?.setPosition({ x: w.x / 50, y: w.y / 50 });
      for (let i = 0; i < 5; i++) g.step();
    }
    expect(g.values.lives).toBe(0);
    expect(g.status).toBe("lost");
  });
});

describe("the app around the game", () => {
  const run = async (event: Record<string, unknown>, speak = true) => {
    const p = pkg(), natives: string[] = [], rt = new AppRuntime(p, undefined, { toast: () => undefined, native: (async (kind: string) => void natives.push(kind)) as never });
    rt.write("/settings/speak", speak);
    await rt.onAction({ action: { name: "end", context: event } } as never);
    return { rt, natives };
  };
  it("a win unlocks trophies, keeps the best score, and buzzes and speaks (audio-first)", async () => {
    const { rt, natives } = await run({ score: 420, outcome: "won", level: 3, time: 200 });
    const d = rt.data as J;
    expect(rt.failures).toEqual([]);
    expect(d.ach).toEqual({ first: true, quick: true, deep: true, sharp: true });
    expect(d.best).toBe(420);
    expect(d.top[0].score).toBe(420);
    expect(natives).toEqual(expect.arrayContaining(["haptic", "speak"]));
    expect(rt.failures).toEqual([]);
  });
  it("a lost early run unlocks nothing and stays quiet when speech is off", async () => {
    const { rt, natives } = await run({ score: 40, outcome: "lost", level: 0, time: 30 }, false);
    expect((rt.data as J).ach).toEqual({ first: false, quick: false, deep: false, sharp: false });
    expect(natives).not.toContain("speak");
  });
  it("the ear lab plays a hum, and tilt calibration reads the motion sensor", async () => {
    const p = pkg(), natives: string[] = [], rt = new AppRuntime(p, undefined, { toast: () => undefined, native: (async (kind: string) => (natives.push(kind), kind === "motion" ? { x: 0, y: 0.1, z: 1 } : undefined)) as never });
    await rt.onAction({ action: { name: "hear_e3", context: {} } } as never);
    await rt.onAction({ action: { name: "calibrate", context: {} } } as never);
    expect(natives).toEqual(expect.arrayContaining(["play", "motion"]));
    expect((rt.data as J).calib).toMatchObject({ y: 0.1 });
  });
  it("every screen renders and every button works", async () => {
    const p = pkg(), toasts: string[] = [], rt = new AppRuntime(p, undefined, { toast: (m) => toasts.push(m), native: fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors).native as never });
    const view = render(<AppView runtime={rt} />);
    let pressed = 0;
    for (const s of surfaces(p)) {
      await act(async () => void (rt.stack = [s], rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: s, path: "/", value: rt.data } })));
      expect(view.container.innerHTML, `screen ${s}`).not.toContain("[unsupported");
      for (const b of [...view.container.querySelectorAll('[role="button"]')]) {
        if (!b.isConnected) continue;
        await act(async () => void fireEvent.click(b));
        await act(() => new Promise((r) => setTimeout(r, 0)));
        pressed++;
        if (rt.current !== s) rt.stack = [s];
      }
    }
    expect(pressed).toBeGreaterThan(8);
    expect(toasts.filter((t) => /Unknown|Bad path|is not available|needs a|No handler/.test(t))).toEqual([]);
    expect(rt.errors).toEqual([]);
    expect(rt.failures).toEqual([]);
  }, 120_000);
});

describe("demo track", () => {
  const t = JSON.parse(readFileSync("apps/demos/echo-game.demo.json", "utf8")) as DemoTrack;
  it("is valid and every step fits the app", () => {
    const ajv = new Ajv2020({ strict: false }).compile(JSON.parse(readFileSync("spec/v3/demo.schema.json", "utf8"))), json = JSON.stringify(app), screens = new Set(app.messages.map((m: J) => m.createSurface.surfaceId));
    expect(ajv(t), JSON.stringify(ajv.errors)).toBe(true);
    for (const s of t.steps) {
      if (s.do === "open") expect(screens.has(s.screen!)).toBe(true);
      if (s.target?.label) expect(json.includes(`"${s.target.label}"`), s.target.label).toBe(true);
    }
  });
  it("plays through in reduced motion over the real app", async () => {
    localStorage.setItem(REDUCE_MOTION_KEY, "on");
    let done = 0;
    const n = frames(t, true).length, { getByText } = render(<Replay pkg={pkg()} track={t} onDone={() => done++} />);
    for (let i = 1; i < n; i++) await act(async () => void fireEvent.click(getByText("Next")));
    await act(async () => void fireEvent.click(getByText("Done")));
    expect(done).toBe(1);
  }, 60_000);
});
