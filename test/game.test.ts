// @no-shell
// The Game kit (packages/blocks/game.ts, gameDef.ts): rules, collisions (real planck), scoring, input mapping, the fixed timestep, the fix-it errors the assistant repairs from, and that game JSON can't run code.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DT, Game } from "@utopia/blocks/game";
import { frameCmds, gameProblems, gesture, toneUri, type GameDef } from "@utopia/blocks/gameDef";
import { check } from "@utopia/runtime/package";
// @ts-expect-error tsx-only script path
import { runCases } from "../scripts/devkit.mts";

const P = (path: string) => ({ "@path": path });
const C = (name: string, args: object) => ({ "@call": name, args });
const ticks = (g: Game, n: number) => { for (let i = 0; i < n; i++) g.step(); };
const play = (def: GameDef) => { const g = new Game(def); g.start(); return g; };
const ball = (extra: object = {}) => ({ id: "ball", tags: ["ball"], x: 100, y: 10, w: 20, sprite: { shape: "circle" }, body: { type: "dynamic" }, ...extra });
const floor = { id: "floor", tags: ["floor"], x: 100, y: 200, w: 300, h: 20, body: { type: "static" } };
const games = readdirSync("test/fixtures/games").filter((f) => f.endsWith(".utopia.json")).map((f) => [f, JSON.parse(readFileSync(`test/fixtures/games/${f}`, "utf8"))] as const);
const gameOf = (app: { messages: { createSurface: { components: { component: string; game?: GameDef }[] } }[] }) => app.messages[0].createSurface.components.find((c) => c.component === "Game")!.game!;

describe("the fixed timestep", () => {
  it("runs whole 1/60 s ticks, whatever the frame time", () => {
    const g = play({ rules: [{ every: "tick", then: [{ inc: "/score" }] }] } as GameDef);
    expect(g.advance(DT * 3 + 0.001)).toBe(3);
    expect(g.tick).toBe(3);
    expect(g.advance(0.001)).toBe(0); // the leftover waits for the next frame
    expect(g.advance(DT - 0.001 + 0.0001)).toBe(1);
  });
  it("catches up after a stall, but only so far", () => {
    const g = play({});
    expect(g.advance(30)).toBeLessThanOrEqual(8);
  });
  it("is the same every run (same game, seed and input)", () => {
    const run = () => { const g = play(gameOf(games.find(([f]) => f.startsWith("drift"))![1])); g.feed("key:ArrowLeft", 1); ticks(g, 300); return JSON.stringify(g.frame()); };
    expect(run()).toBe(run());
  });
  it("does nothing while paused, ready or over", () => {
    const g = new Game({ rules: [{ every: "tick", then: [{ inc: "/score" }] }] });
    expect(g.advance(1)).toBe(0);
    g.start(); ticks(g, 2); g.pause(); expect(g.advance(1)).toBe(0); expect(g.score).toBe(2);
  });
});

describe("rules", () => {
  it("every tick for a tag sets entity fields; a value is read by path", () => {
    const g = play({ values: { speed: 60 }, entities: [{ id: "a", tags: ["mover"], x: 0, y: 0 }], rules: [{ every: "tick", for: "mover", then: [{ set: "/self/vx", to: P("/v/speed") }] }] });
    ticks(g, 60);
    expect(g.things.get("a")!.x).toBeCloseTo(60, 0);
  });
  it("every N seconds fires on the interval", () => {
    const g = play({ templates: { p: { tags: ["p"] } }, rules: [{ every: 0.5, then: [{ spawn: "p" }] }] });
    ticks(g, 120);
    expect(g.things.size).toBe(4);
  });
  it("when fires as the condition turns true, not on every tick it stays true", () => {
    const g = play({ rules: [{ when: C("gt", { a: P("/time"), b: 0.5 }), then: [{ inc: "/score" }] }] });
    ticks(g, 120);
    expect(g.score).toBe(1);
  });
  it("if and else, set and inc on values, remove, level and win", () => {
    const g = play({ values: { n: 0 }, levels: [{ name: "a" }, { name: "b" }], entities: [{ id: "x", tags: ["x"] }],
      rules: [{ every: "tick", then: [{ inc: "/v/n" }, { if: C("gte", { a: P("/v/n"), b: 3 }), then: [{ remove: { tag: "x" } }, { level: "next" }], else: [{ set: "/score", to: P("/v/n") }] }] }, { when: C("eq", { a: P("/level"), b: 1 }), then: [{ win: true }] }] });
    ticks(g, 5);
    expect(g.status).toBe("won");
    expect(g.level).toBe(1);
  });
  it("rand is seeded: the same seed gives the same game, another seed another", () => {
    const def = (seed: number): GameDef => ({ seed, entities: [{ id: "a", x: C("randInt", { min: 0, max: 1000 }) }] });
    expect(new Game(def(5)).things.get("a")!.x).toBe(new Game(def(5)).things.get("a")!.x);
    expect(new Game(def(5)).things.get("a")!.x).not.toBe(new Game(def(6)).things.get("a")!.x);
  });
  it("the game's own functions use the same evaluator", () => {
    const g = play({ functions: { twice: { params: ["n"], body: C("mul", { a: P("/$arg/n"), b: 2 }) } }, rules: [{ every: "tick", then: [{ set: "/score", to: C("twice", { n: 21 }) }] }] });
    ticks(g, 1);
    expect(g.score).toBe(42);
  });
});

describe("collisions and scoring", () => {
  const def = (extra: Partial<GameDef> = {}): GameDef => ({ world: { w: 200, h: 240, gravity: [0, 900] }, entities: [ball(), floor], sounds: { thud: { hz: 200, ms: 50 } },
    rules: [{ on: "collide", tags: ["ball", "floor"], then: [{ score: 10 }, { sound: "thud" }, { remove: "a" }] }], ...extra });
  it("a falling ball hits the floor once: the rule scores, plays the sound and removes it", () => {
    const g = play(def());
    ticks(g, 120);
    expect(g.score).toBe(10);
    expect(g.things.has("ball")).toBe(false);
    expect(g.drain()).toEqual(expect.arrayContaining([{ k: "sound", name: "thud" }, { k: "score", score: 10 }]));
  });
  it("tags may come in either order, and /a and /b follow the order the rule names", () => {
    const g = play(def({ rules: [{ on: "collide", tags: ["floor", "ball"], then: [{ set: "/v/who", to: P("/a/id") }, { lose: true }] }], values: { who: "" } }));
    ticks(g, 120);
    expect(g.values.who).toBe("floor");
    expect(g.status).toBe("lost");
  });
  it("physics is the real thing: a ball falls under gravity and a static floor holds a box", () => {
    const g = play({ world: { gravity: [0, 900] }, entities: [ball({ y: 100 }), { ...floor, y: 400 }, { id: "box", x: 100, y: 380, w: 20, h: 20, body: { type: "dynamic" } }] });
    ticks(g, 180);
    expect(g.things.get("ball")!.y).toBeGreaterThan(300);
    expect(g.things.get("box")!.y).toBeLessThan(400); // held on the floor, not through it
  });
  it("lose ends the game once: one end event with the score", () => {
    const g = play({ rules: [{ every: "tick", then: [{ score: 5 }, { lose: true }, { score: 5 }] }] });
    ticks(g, 3);
    expect(g.drain().filter((e) => e.k === "end")).toEqual([{ k: "end", outcome: "lost", score: 5, level: 0, time: expect.any(Number) }]);
  });
  it("the finished game's score reaches the app's best-score list through its onEnd action", async () => {
    const app = JSON.parse(readFileSync("test/fixtures/games/sweet-spot.utopia.json", "utf8")), g = play(gameOf(app));
    ticks(g, 2);
    for (let i = 0; i < 3; i++) { g.things.get("zone")!.x = g.things.get("marker")!.x; g.pulse("tap"); ticks(g, 1); } // three hits in a row: 10 + 20 + 30
    expect(g.score).toBe(60);
    for (let i = 0; i < 3; i++) { g.things.get("zone")!.x = g.things.get("marker")!.x + 200; g.pulse("tap"); ticks(g, 1); } // three misses
    expect(g.status).toBe("lost");
    const end = g.drain().find((e) => e.k === "end") as { score: number; outcome: string };
    const { results } = await runCases({ ...app, tests: [{ name: "kept", run: [{ action: "end", event: end }], expect: { "/best": 60, "/scores/0/outcome": "lost" } }] });
    expect(results.find((r: { kind: string }) => r.kind === "test")).toMatchObject({ ok: true });
  });
});

describe("input mapping", () => {
  const input = [{ from: "key:ArrowLeft", to: "steer", scale: -1 }, { from: "key:ArrowRight", to: "steer" }, { from: "tilt:x", to: "steer", scale: 2, dead: 0.1 }, { from: "tap", to: "tap" }, { from: "swipe:left", to: "dash" }, { from: "pad:button:0", to: "jump" }] as GameDef["input"];
  const read = (g: Game) => (g as unknown as { inputs(): Record<string, number> }).inputs();
  it("a held key is an axis; opposite keys cancel; tilt has a dead zone and a scale", () => {
    const g = play({ input });
    g.feed("key:ArrowLeft", 1); expect(read(g).steer).toBe(-1);
    g.feed("key:ArrowRight", 1); expect(read(g).steer).toBe(0);
    g.feed("key:ArrowLeft", 0); g.feed("key:ArrowRight", 0); g.feed("tilt:x", 0.05); expect(read(g).steer).toBe(0);
    g.feed("tilt:x", 0.3); expect(read(g).steer).toBeCloseTo(0.6);
    g.feed("tilt:x", 0.9); expect(read(g).steer).toBe(1); // clamped
  });
  it("a press fires `on: input` rules once; a tap or swipe lasts one tick; the touch point is in the input", () => {
    const g = play({ input, rules: [{ on: "input", name: "tap", then: [{ inc: "/score" }, { set: "/v/x", to: P("/input/tapX") }] }, { on: "input", name: "jump", then: [{ score: 100 }] }], values: { x: 0 } });
    g.pulse("tap", [42, 7]); ticks(g, 3);
    expect(g.score).toBe(1);
    expect(g.values.x).toBe(42);
    g.feed("pad:button:0", 1); ticks(g, 5); expect(g.score).toBe(101); // held: still one press
    g.feed("pad:button:0", 0); g.feed("pad:button:0", 1); ticks(g, 1); expect(g.score).toBe(201);
  });
  it("gestures: a short touch is a tap, a long quick one a swipe by its bigger axis, a slow or tiny drift nothing", () => {
    expect(gesture(2, 3, 100)).toBe("tap");
    expect(gesture(-60, 10, 200)).toBe("swipe:left");
    expect(gesture(5, 80, 200)).toBe("swipe:down");
    expect(gesture(0, -40, 200)).toBe("swipe:up");
    expect(gesture(60, 0, 2000)).toBeUndefined();
    expect(gesture(15, 0, 100)).toBeUndefined();
  });
  it("a screen touch maps to the world through the camera and the scale", () => {
    const g = play({ world: { w: 100, h: 100 } });
    expect(g.toWorld(50, 25, 200)).toEqual([25, 12.5]);
  });
});

describe("the picture", () => {
  it("each sprite kind becomes a command; svg sprites come back apart; an image off the app's hosts is not drawn", () => {
    const g = new Game({ entities: [{ id: "a", sprite: { shape: "circle" } }, { id: "b", sprite: { shape: "glyph", glyph: "★" } }, { id: "c", sprite: { shape: "svg", svg: "<svg></svg>" } }, { id: "d", sprite: { shape: "image", url: "https://evil.test/a.png" } }, { id: "e", sprite: { shape: "path", d: "M0 0L5 5" } }] });
    const { cmds, svgs } = frameCmds(g.frame(), (u) => !u.startsWith("https://evil"));
    expect(cmds.length).toBe(3);
    expect(svgs.map((s) => s.id)).toEqual(["c"]);
  });
  it("a sound tone is a playable wav", () => expect(toneUri({ hz: 440, ms: 50 })).toMatch(/^data:audio\/wav;base64,UklGR/));
  it("describes itself for a screen reader", () => {
    const g = play({ values: { lives: 3 } });
    expect(g.describe()).toBe("Playing, score 0, lives 3");
  });
});

describe("the starter games", () => {
  it("fixture games each have category Games", () => {
    expect(games.map(([f]) => f).sort()).toEqual(["cairn.utopia.json", "drift-lantern.utopia.json", "sweet-spot.utopia.json"]);
    for (const [, a] of games) expect(a.utopia.category).toBe("Games");
  });
  it.each(games.map(([f, a]) => [f, a] as const))("%s validates and plays 20 seconds with no rule problems", (_, app) => {
    expect(check(app)).toEqual([]);
    const g = play(gameOf(app)), steer = app.utopia.id === "drift-lantern";
    for (let i = 0; i < 1200 && g.status === "playing"; i++) { if (i % 90 === 0) g.pulse("tap"); if (steer) g.feed("tilt:x", Math.sin(i / 50) / 2); g.step(); }
    expect(g.problems).toEqual([]);
  });
  it("Cairn: a dropped stone falls onto the base and rests", () => {
    const g = play(gameOf(JSON.parse(readFileSync("test/fixtures/games/cairn.utopia.json", "utf8"))));
    ticks(g, 1); g.pulse("tap"); ticks(g, 240); // the hook is over the base at the start
    const stone = [...g.things.values()].find((t) => t.tags.includes("block"))!;
    expect(g.values.placed).toBe(1);
    expect(stone.y).toBeGreaterThan(300);
    expect(g.status).toBe("playing");
  });
  it("Drift Lantern: a thorn on the lantern costs a light, and the third ends the run", () => {
    const g = play(gameOf(JSON.parse(readFileSync("test/fixtures/games/drift-lantern.utopia.json", "utf8"))));
    for (let n = 0; n < 3; n++) { g.things.get("lantern")!.body!.setPosition({ x: 160 / 50, y: 410 / 50 }); (g as unknown as { make(d: object): void }).make({ tags: ["thorn"], x: 160, y: 410, w: 22, body: { type: "dynamic", sensor: true } }); ticks(g, 3); }
    expect(g.values.lives).toBe(0);
    expect(g.status).toBe("lost");
  });
});

describe("a game can't run code", () => {
  it.each([
    ["a script key", { script: "alert(1)" }],
    ["an eval key", { eval: "1+1" }],
    ["a function key holding source", { function: "return 1" }],
  ])("%s is refused with a reason", (_, extra) => {
    expect(gameProblems({ entities: [], ...extra }).join("\n")).toMatch(/unknown key .*there is no code, script or eval/);
  });
  it.each(["eval", "Function", "constructor", "__proto__", "openUrl", "fetch", "script", "now", "random"])("a rule calling %s is refused by the checker", (name) => {
    expect(gameProblems({ rules: [{ every: "tick", then: [{ set: "/score", to: { "@call": name, args: {} } }] }] }).join("\n")).toContain(`unknown function "${name}"`);
  });
  it("and refused by the engine if one gets past the checker: nothing runs, the game goes on, the problem is recorded", () => {
    let ran = false;
    (globalThis as Record<string, unknown>).boom = () => { ran = true; };
    const g = play({ rules: [{ every: "tick", then: [{ set: "/score", to: { "@call": "constructor", args: { code: "globalThis.boom()" } } }, { set: "/v/x", to: { "@call": "eval", args: { code: "globalThis.boom()" } } }] }] } as GameDef);
    ticks(g, 3);
    expect(ran).toBe(false);
    expect(g.status).toBe("playing");
    expect(g.problems.join()).toMatch(/Unknown function/);
    delete (globalThis as Record<string, unknown>).boom;
  });
  it("a path can't reach the shell: only the game's own roots are readable", () => {
    expect(gameProblems({ rules: [{ every: "tick", then: [{ set: "/score", to: P("/$apps/other/secret") }] }] }).join()).toContain("unknown");
  });
  it("code in an app's Game block is refused by check() too", () => {
    const app = JSON.parse(readFileSync("test/fixtures/games/sweet-spot.utopia.json", "utf8"));
    app.messages[0].createSurface.components.find((c: { component: string }) => c.component === "Game").game.script = "x";
    expect(check(app).join("\n")).toMatch(/Game|game/);
  });
});

describe("what the assistant writes: games that pass and run", () => {
  // Shaped like what a model writes from docs/skills/developer.md: small, original, using the recipes.
  const catcher: GameDef = {
    world: { w: 240, h: 320, background: "#0f172a" }, values: { missed: 0 },
    entities: [{ id: "basket", tags: ["basket"], x: 120, y: 290, w: 50, h: 18, sprite: { shape: "rect", fill: "#38bdf8" }, body: { type: "kinematic", sensor: true } }],
    templates: { apple: { tags: ["apple"], x: { "@call": "randInt", args: { min: 20, max: 220 } }, y: -10, vy: 140, w: 16, sprite: { shape: "glyph", glyph: "🍎" }, body: { type: "dynamic", sensor: true } } },
    sounds: { pop: { hz: 600, ms: 60 } },
    input: [{ from: "key:ArrowLeft", to: "move", scale: -1 }, { from: "key:ArrowRight", to: "move" }, { from: "tilt:x", to: "move", scale: 3 }],
    rules: [
      { every: "tick", for: "basket", then: [{ set: "/self/vx", to: { "@call": "mul", args: { a: P("/input/move"), b: 220 } } }] },
      { every: 0.7, then: [{ spawn: "apple" }] },
      { on: "collide", tags: ["basket", "apple"], then: [{ remove: "b" }, { score: 1 }, { sound: "pop" }] },
      { every: "tick", for: "apple", if: { "@call": "gt", args: { a: P("/self/y"), b: 340 } }, then: [{ remove: "self" }, { inc: "/v/missed" }] },
      { when: { "@call": "gte", args: { a: P("/v/missed"), b: 3 } }, then: [{ lose: true }] },
      { when: { "@call": "gte", args: { a: P("/score"), b: 10 } }, then: [{ win: true }] },
    ],
  };
  const hopper: GameDef = {
    world: { w: 320, h: 200, gravity: [0, 1200], walls: false }, values: { jumps: 0 },
    entities: [{ id: "floor", tags: ["floor"], x: 160, y: 190, w: 320, h: 20, body: { type: "static" } }, { id: "hero", tags: ["hero"], x: 60, y: 160, w: 24, sprite: { shape: "circle", fill: "#fbbf24" }, body: { type: "dynamic", fixedRotation: true } }],
    input: [{ from: "tap", to: "jump" }, { from: "key: ", to: "jump" }],
    rules: [{ on: "input", name: "jump", if: { "@call": "lt", args: { a: P("/e/hero/y"), b: 200 } }, then: [{ set: "/e/hero/vy", to: -420 }, { inc: "/v/jumps" }, { score: 1 }] }],
  };
  const levels: GameDef = {
    world: { w: 200, h: 200 }, levels: [{ name: "one", entities: [{ id: "gem", tags: ["gem"], x: 10, y: 10 }] }, { name: "two", entities: [{ id: "gem", tags: ["gem"], x: 50, y: 50 }] }],
    input: [{ from: "tap", to: "grab" }],
    rules: [{ on: "input", name: "grab", then: [{ score: 5 }, { if: { "@call": "gte", args: { a: P("/level"), b: 1 } }, then: [{ win: true }], else: [{ level: "next" }] }] }],
  };
  it.each([["catcher", catcher], ["hopper", hopper], ["levels", levels]] as const)("%s validates and runs deterministic ticks", (_, def) => {
    expect(gameProblems(def)).toEqual([]);
    const one = () => { const g = play(def); g.pulse("tap"); ticks(g, 240); return [g.score, g.status, g.level, g.problems.length, Math.round([...g.things.values()].reduce((s, t) => s + t.x + t.y, 0))]; };
    expect(one()).toEqual(one());
    expect(one()[3]).toBe(0);
  });
  it("levels: grab twice goes to level two, then wins with 10", () => {
    const g = play(levels);
    g.pulse("tap"); ticks(g, 2); expect(g.level).toBe(1);
    g.pulse("tap"); ticks(g, 2); expect([g.status, g.score]).toEqual(["won", 10]);
  });
  it("hopper: a tap jumps (vy set) and scores", () => {
    const g = play(hopper);
    ticks(g, 30); g.pulse("tap"); ticks(g, 1);
    expect(g.score).toBe(1);
    expect(g.things.get("hero")!.vy).toBeLessThan(0);
  });

  it("a broken game gets specific fix-it errors, one per mistake", () => {
    const broken = {
      entities: [{ id: "p", tags: ["player"], sprite: { shape: "triangle" }, body: { type: "bouncy" } }],
      values: { lives: 3 },
      input: [{ from: "tilt:z", to: "steer" }],
      sounds: { boom: { hz: 100, ms: 50 } },
      rules: [
        { every: "tick", for: "enemy", then: [{ explode: true }] },
        { on: "collide", tags: ["player", "rock"], then: [{ sound: "bang" }, { set: "/v/lifes", to: 1 }] },
        { on: "input", name: "jump", then: [{ set: "/score", to: { "@call": "sqroot", args: { a: 4 } } }] },
        { when: { "@path": "/input/steering" }, then: [{ inc: "/v/lives", by: P("/nowhere/x") }] },
      ],
    } as unknown as GameDef;
    const out = gameProblems(broken).join("\n");
    expect(out).toContain('entities[0].sprite: unknown shape "triangle"');
    expect(out).toContain('entities[0].body: type "bouncy" isn\'t known; use static, dynamic, kinematic');
    expect(out).toContain('input[0]: unknown source "tilt:z"');
    expect(out).toContain('rules[0].for: no entity has the tag "enemy"');
    expect(out).toMatch(/rules\[0\]\.then\[0\]: has no known effect \(explode\); one effect per object, from set, inc, spawn/);
    expect(out).toContain('rules[1].tags[1]: no entity has the tag "rock"');
    expect(out).toContain('rules[1].then[0]: no sound "bang"; use boom');
    expect(out).toContain('rules[1].then[1]: no game value "lifes"');
    expect(out).toContain('rules[2]: unknown input "jump"; use steer');
    expect(out).toContain('unknown function "sqroot"');
    expect(out).toContain('unknown input "steering"');
    expect(out).toContain('path /nowhere/x starts with an unknown "nowhere"');
  });
  it("the same fix-it errors come out of check() on an app, naming the component", () => {
    const app = JSON.parse(readFileSync("test/fixtures/games/sweet-spot.utopia.json", "utf8"));
    app.messages[0].createSurface.components.find((c: { component: string }) => c.component === "Game").game.rules[1].then[0] = { explode: true };
    expect(check(app).join("\n")).toMatch(/surface home component play: game rules\[1\]\.then\[0\]: has no known effect \(explode\)/);
  });
});
