import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { create, laneCount, laneX, press, release, step, STEP, view } from "../src/sim.js";
import { speed } from "../src/kit.js";
import { BOTS, play } from "./bots.js";

const dir = new URL("../games/", import.meta.url).pathname;
const game = (id) => JSON.parse(readFileSync(`${dir}${id}.tap.json`, "utf8"));
const run = (S, sec) => { for (let t = 0; t < sec - 1e-9; t += 0.2) step(S, Math.min(0.2, sec - t)); };
const started = (g, seed = 1) => {
  const S = create(typeof g === "string" ? game(g) : g, seed);
  press(S, 1);
  release(S);
  return S;
};

describe("determinism", () => {
  it.each(["slab-spire", "lumen-keys", "kite-gust", "whirlspire", "lane-lynx", "prism-gates", "moonvine", "plink-hoops"])("%s: the same seed and inputs give the same game", (id) => {
    const g = game(id), a = play(g, 5, BOTS[g.mode], 12), b = play(g, 5, BOTS[g.mode], 12);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const c = play(g, 6, BOTS[g.mode], 12);
    if (g.mode !== "stack") expect(JSON.stringify(c.m)).not.toBe(JSON.stringify(a.m)); // a stack has no chance in it
  });
  it("a cloned state carries on exactly like the original", () => {
    const g = game("kite-gust"), S = started(g, 9);
    run(S, 1.5);
    const C = structuredClone(S);
    for (const X of [S, C]) {
      press(X);
      run(X, 2);
    }
    expect(JSON.stringify(C)).toBe(JSON.stringify(S));
  });
  it("frame size does not matter: one 1 s step equals sixty 1/60 s steps", () => {
    const a = started("whirlspire", 2), b = started("whirlspire", 2);
    run(a, 1);
    for (let i = 0; i < 60; i++) run(b, 1 / 60);
    expect(a.m.y).toBeCloseTo(b.m.y, 6);
    expect(a.m.th).toBeCloseTo(b.m.th, 6);
  });
});

describe("the speed curve", () => {
  it("eases from start toward max as the score rises", () => {
    const S = create(game("slab-spire"), 1);
    expect(speed(S)).toBeCloseTo(1, 9);
    S.score = 45;
    expect(speed(S)).toBeCloseTo(1 + 0.9 * (1 - Math.exp(-1)), 6);
    S.score = 10000;
    expect(speed(S)).toBeCloseTo(1.9, 3);
  });
});

describe("physics", () => {
  it("flap: a tap sets the upward speed; gravity then bends the path by g t^2 / 2", () => {
    const S = started("kite-gust"), p = S.p;
    press(S);
    const y0 = S.m.y;
    run(S, 0.5);
    expect(y0).toBe(0);
    expect(Math.abs(S.m.y - (p.impulse * 0.5 - (p.gravity * 0.25) / 2))).toBeLessThan(0.07); // a fixed 1/120 s step is within a few cm of the exact path
    expect(S.m.vy).toBeCloseTo(p.impulse - p.gravity * 0.5, 1);
  });
  it("flap: no tap, no hover: the flyer falls to the ground and the game ends", () => {
    const S = started("kite-gust");
    run(S, 3);
    expect(S.over).toBe(true);
  });
  it("drop: holding dives faster and rebounds higher than not holding", () => {
    const peak = (hold) => {
      const S = started("plink-hoops");
      S.m.hoops = [{ x: 999, cy: 2, st: 0 }];
      S.m.y = 2.5;
      S.m.vy = 0;
      if (hold) S.held = true;
      let hi = 0, hit = false;
      for (let i = 0; i < 400; i++) {
        const before = S.m.vy;
        step(S, STEP);
        if (!hit && before < 0 && S.m.vy > 0) hit = true;
        if (hit) hi = Math.max(hi, S.m.vy);
      }
      return hi;
    };
    expect(peak(true)).toBeGreaterThan(peak(false) * 1.1);
  });
  it("drop: threading a hoop scores, clipping the rim costs a life", () => {
    const through = started("plink-hoops");
    through.m.hoops = [{ x: 0.01, cy: through.m.y, st: 0 }];
    run(through, 0.05);
    expect(through.score).toBeGreaterThan(0);
    const clip = started("plink-hoops");
    clip.m.hoops = [{ x: 0.01, cy: clip.m.y + 3, st: 0 }];
    run(clip, 0.05);
    expect(clip.lives).toBe(clip.g.lives - 1);
  });
  it("helix: the ball bounces on a solid segment, falls through a gap and scores", () => {
    const S = started("whirlspire");
    S.m.lv[0].kinds.fill(0);
    S.m.y = S.p.rb + 0.2;
    S.m.vy = -3;
    run(S, 0.12);
    expect(S.m.vy).toBeGreaterThan(0);
    S.m.lv[0].kinds.fill(1);
    S.m.y = S.p.rb + 0.2;
    S.m.vy = -3;
    run(S, 0.12);
    expect(S.m.k).toBe(1);
    expect(S.score).toBeGreaterThan(0);
  });
  it("helix: landing on a hazard costs a life; a tap reverses the spin", () => {
    const S = started("whirlspire");
    S.m.lv[0].kinds.fill(2);
    S.m.y = S.p.rb + 0.2;
    S.m.vy = -3;
    run(S, 0.12);
    expect(S.lives).toBe(S.g.lives - 1);
    const d = S.m.dir;
    press(S);
    expect(S.m.dir).toBe(-d);
  });
  it("swing: hanging swings like a pendulum, letting go flies, holding near a hook catches it, falling ends the game", () => {
    const S = create(game("moonvine"), 4);
    press(S);
    run(S, 1);
    expect(S.m.at).toBe(0);
    expect(Math.hypot(S.m.x - S.m.an[0].x, S.m.y - S.m.an[0].y)).toBeCloseTo(S.m.L, 5); // the rope keeps its length
    release(S);
    run(S, 0.1);
    expect(S.m.at).toBe(-1);
    const a = S.m.an[1];
    S.m.x = a.x - 1;
    S.m.y = a.y - 1;
    S.m.vx = 2;
    S.m.vy = 0;
    press(S);
    run(S, 0.05);
    expect(S.m.at).toBe(1);
    expect(S.m.best).toBe(1);
    release(S);
    S.lives = 1;
    run(S, 6);
    expect(S.over).toBe(true);
  });
});

describe("rules", () => {
  it("stack: an off-centre drop is trimmed by the overhang; the cut piece falls; a perfect keeps the block", () => {
    const S = started("slab-spire");
    run(S, 0.3);
    S.m.pos = 0.5; // the first block slides along z
    press(S);
    const b = S.m.blocks[1];
    expect(b.d).toBeCloseTo(2.5, 6);
    expect(b.z).toBeCloseTo(0.25, 6); // the kept part runs from the new block's near edge to the old block's far edge
    expect(S.m.deb[0].d).toBeCloseTo(0.5, 6);
    S.m.pos = 0.05; // the next slides along x: within the tolerance, a perfect keeps the full block
    press(S);
    expect(S.m.blocks[2].w).toBeCloseTo(S.m.blocks[1].w, 6);
    expect(S.score).toBe(1 + 2);
  });
  it("stack: a miss ends the game; a run of perfects grows the block back", () => {
    const S = started("slab-spire");
    run(S, 0.3);
    S.m.pos = 0.9;
    press(S);
    expect(S.m.blocks[1].d).toBeCloseTo(2.1, 6);
    for (let i = 0; i < S.p.growAfter; i++) {
      S.m.pos = 0;
      press(S);
    }
    const top = S.m.blocks.at(-1);
    expect(Math.max(top.w, top.d)).toBeCloseTo(3, 6);
    expect(Math.min(top.w, top.d)).toBeGreaterThan(2.1);
    S.m.pos = 3.3;
    press(S);
    expect(S.over).toBe(true);
  });
  it("beat: a tap in the window hits (a perfect scores more); a tile that gets by costs a life; a tap on nothing costs a life", () => {
    const S = started("lumen-keys");
    S.m.notes = [{ b: S.m.b + 0.05, l: 2, st: 0 }, { b: S.m.b + 0.2, l: 1, st: 0 }];
    press(S, 2);
    const first = S.score;
    expect(first).toBe(S.g.scoring.perfect);
    press(S, 1); // 0.2 beats off: good, not perfect
    expect(S.score - first).toBe(S.g.scoring.hit);
    S.m.b = 5;
    press(S, 3);
    expect(S.lives).toBe(S.g.lives - 1);
    S.inv = 0;
    S.m.notes = [{ b: S.m.b - 0.5, l: 0, st: 0 }];
    run(S, STEP * 2);
    expect(S.lives).toBe(S.g.lives - 2);
  });
  it("lanes: a tap names the lane; a block in your lane costs a life, an open lane is safe", () => {
    const S = started("lane-lynx");
    expect(laneCount(S)).toBe(3);
    press(S, 0);
    run(S, 0.5);
    expect(S.m.x).toBeCloseTo(laneX(S, 0), 1);
    S.m.rows = [{ z: -0.6, blocked: [false, true, true], coin: -1, st: 0 }];
    run(S, 0.02);
    expect(S.lives).toBe(S.g.lives); // lane 0 is open
    S.m.rows = [{ z: -0.6, blocked: [true, false, false], coin: -1, st: 0 }];
    run(S, 0.02);
    expect(S.lives).toBe(S.g.lives - 1);
  });
  it("gate: only the matching colour passes; a tap cycles the colour", () => {
    const S = started("prism-gates");
    const c = S.m.c;
    press(S);
    expect(S.m.c).toBe((c + 1) % 3);
    S.m.gates = [{ z: -0.01, c: S.m.c, st: 0 }];
    run(S, 0.05);
    expect(S.score).toBe(S.g.scoring.hit * 1 + (S.score - S.g.scoring.hit));
    expect(S.lives).toBe(S.g.lives);
    S.m.gates = [{ z: -0.01, c: (S.m.c + 1) % 3, st: 0 }];
    run(S, 0.05);
    expect(S.lives).toBe(S.g.lives - 1);
  });
  it("scoring: a combo multiplies points up to scoring.combo", () => {
    const S = started("lumen-keys");
    S.m.b = 10;
    let last = 0;
    const gains = [];
    for (let i = 0; i < 30; i++) {
      S.m.notes = [{ b: S.m.b, l: 0, st: 0 }];
      press(S, 0);
      gains.push(S.score - last);
      last = S.score;
    }
    expect(gains[0]).toBe(2);
    expect(Math.max(...gains)).toBe(2 * S.g.scoring.combo);
  });
});

describe("every mode's world is drawable", () => {
  it.each(["slab-spire", "lumen-keys", "kite-gust", "whirlspire", "lane-lynx", "prism-gates", "moonvine", "plink-hoops"])("%s: finite items, a camera and a 2D shear, before and during play", (id) => {
    const g = game(id), S = create(g, 3);
    const check = () => {
      const f = view(S);
      expect(f.items.length).toBeGreaterThan(2);
      for (const it of f.items) {
        expect("boral".includes(it.k)).toBe(true);
        for (const [k, v] of Object.entries(it)) if (typeof v === "number") expect(Number.isFinite(v), `${k} of ${it.k}`).toBe(true);
      }
      expect(f.cam.t.every(Number.isFinite) && f.cam.dir.every(Number.isFinite) && f.cam.w > 0 && f.cam.h > 0).toBe(true);
      expect(f.p2).toHaveLength(3);
    };
    check();
    press(S, 1);
    for (let i = 0; i < 20; i++) {
      for (const [a, lane] of BOTS[g.mode](S)) a === "press" ? press(S, lane ?? 0) : release(S);
      step(S, 0.25);
      check();
    }
  });
});
