// SC4: the three AR sports as `Game` blocks (planck.js physics, fixed 1/60 s step, flick = swipe whose release point is the aim). Pure data; no I/O. ADR 0073, ADR 0078 (levels).
// Hoop: a ball under gravity, rim bodies and a net sensor. Putt: top-down, no gravity, damping, bumpers, 3 holes (levels). Darts: the flick's release point is the aim, a seeded wobble spreads it.
import { F, P, type J } from "./kit.mts";

const sub = (a: J, b: J) => F("sub", { a, b }), mul = (a: J, b: J) => F("mul", { a, b }), add = (a: J, b: J) => F("add", { a, b });
const gt = (a: J, b: J) => F("gt", { a, b }), lt = (a: J, b: J) => F("lt", { a, b }), eq = (a: J, b: J) => F("eq", { a, b }), gte = (a: J, b: J) => F("gte", { a, b });
const clamp = (v: J, min: number, max: number) => F("clamp", { v, min, max }), or = (...values: J[]) => F("or", { values }), and = (...values: J[]) => F("and", { values });
const speed = (s = "/self") => F("sqrt", { a: add(F("pow", { a: P(`${s}/vx`), b: 2 }), F("pow", { a: P(`${s}/vy`), b: 2 })) });
const THROWS = ["swipe:up", "swipe:left", "swipe:right"].map((from) => ({ from, to: "throw" }));
const circle = (id: string, x: number, y: number, w: number, fill: string, o: J = {}): J => ({ id, x, y, w, sprite: { shape: "circle", fill }, ...o });
const wall = (id: string, x: number, y: number, w: number, h: number): J => ({ id, tags: ["wall"], x, y, w, h, sprite: { shape: "rect", fill: "#4b5563" }, body: { type: "static", bounce: 0.8 } });
const set = (to: string, v: J) => ({ set: to, to: v });

/** Hoop shot: flick up to throw; a clean swish is 3, off the rim 2; five balls a round. */
export function hoop(): J {
  const ball = "/e/ball";
  return {
    seed: 11, world: { w: 320, h: 480, background: "#1f2a44", gravity: [0, 800], walls: true }, values: { shots: 0 },
    entities: [
      { ...circle("ball", 160, 420, 28, "#f59e0b"), tags: ["ball"], body: { type: "dynamic", bounce: 0.55, friction: 0.3 }, values: { held: 1, age: 0, rim: 0, scored: 0 } },
      { id: "board", x: 160, y: 96, w: 92, h: 8, sprite: { shape: "rect", fill: "#e5e7eb" }, body: { type: "static", bounce: 0.4 } },
      { ...circle("rimL", 122, 150, 9, "#ef4444"), tags: ["rim"], body: { type: "static", bounce: 0.5 } },
      { ...circle("rimR", 198, 150, 9, "#ef4444"), tags: ["rim"], body: { type: "static", bounce: 0.5 } },
      { id: "net", tags: ["net"], x: 160, y: 156, w: 56, h: 6, sprite: { shape: "rect", fill: "#ffffff55" }, body: { type: "static", sensor: true } },
    ],
    input: [...THROWS],
    sounds: { swish: { hz: 880, ms: 140, wave: "triangle" }, clank: { hz: 220, ms: 90, wave: "square" }, flick: { hz: 440, ms: 60, wave: "sine" } },
    rules: [
      { every: "tick", for: "ball", if: eq(P("/self/v/held"), 1), then: [set("/self/x", 160), set("/self/y", 420), set("/self/vx", 0), set("/self/vy", 0)] },
      { every: "tick", for: "ball", if: eq(P("/self/v/held"), 0), then: [{ inc: "/self/v/age" }] },
      { every: "tick", for: "ball", if: and(eq(P("/self/v/held"), 0), or(gt(P("/self/v/age"), 150), gt(P("/self/y"), 445))), then: [
        set("/self/v/held", 1), set("/self/v/age", 0), set("/self/v/rim", 0), set("/self/v/scored", 0), { inc: "/v/shots" }, { if: gte(P("/v/shots"), 5), then: [{ win: true }] }] },
      { on: "collide", tags: ["ball", "net"], if: and(gt(P("/a/vy"), 0), eq(P("/a/v/scored"), 0)), then: [set("/a/v/scored", 1), { score: F("if", { condition: eq(P("/a/v/rim"), 1), then: 2, else: 3 }) }, { sound: "swish" }] },
      { on: "collide", tags: ["ball", "rim"], then: [set("/a/v/rim", 1), { sound: "clank" }] },
      { on: "input", name: "throw", if: eq(P(`${ball}/v/held`), 1), then: [
        set(`${ball}/v/held`, 0), set(`${ball}/vx`, clamp(mul(sub(P("/input/throwX"), P(`${ball}/x`)), 3.2), -260, 260)),
        set(`${ball}/vy`, clamp(mul(sub(P("/input/throwY"), P(`${ball}/y`)), 3.4), -900, -250)), { sound: "flick" }] },
    ],
  };
}

/** Mini putt: flick toward the hole; the ball rolls, slows, bounces off bumpers and drops if it is slow enough. Fewer strokes, more points (5 down to 1). */
export function putt(): J {
  const b = "/e/ball", pts = clamp(sub(7, P("/v/strokes")), 1, 5);
  const holes = [
    { hole: [160, 70], bumpers: [] as number[][] },
    { hole: [260, 70], bumpers: [[130, 240, 120, 14]] },
    { hole: [60, 70], bumpers: [[100, 300, 90, 14], [220, 170, 90, 14]] },
  ];
  const nextHole = [{ if: lt(P("/level"), 2), then: [{ level: "next" }], else: [{ win: true }] }];
  return {
    seed: 5, world: { w: 320, h: 480, background: "#14532d", gravity: [0, 0] }, values: { strokes: 0 },
    entities: [
      wall("wl", 6, 240, 12, 480), wall("wr", 314, 240, 12, 480), wall("wt", 160, 6, 320, 12), wall("wb", 160, 474, 320, 12),
      { ...circle("ball", 160, 410, 16, "#f8fafc"), tags: ["ball"], body: { type: "dynamic", bounce: 0.7, friction: 0.2 }, values: { armed: 1 } },
    ],
    levels: holes.map((h, i) => ({ entities: [{ ...circle("hole", h.hole[0], h.hole[1], 24, "#0b1220"), tags: ["hole"], body: { type: "static", sensor: true } }, ...h.bumpers.map(([x, y, w, hh], k) => ({ ...wall(`bump${i}_${k}`, x, y, w, hh), sprite: { shape: "rect", fill: "#f97316" } }))] })),
    input: [...THROWS],
    sounds: { putt: { hz: 330, ms: 70, wave: "triangle" }, drop: { hz: 660, ms: 200, wave: "sine" }, bump: { hz: 180, ms: 50, wave: "square" } },
    rules: [
      { every: "tick", for: "ball", then: [set("/self/vx", mul(P("/self/vx"), 0.985)), set("/self/vy", mul(P("/self/vy"), 0.985))] },
      { every: "tick", for: "ball", if: lt(speed(), 14), then: [set("/self/vx", 0), set("/self/vy", 0), set("/self/v/armed", 1)] },
      { on: "collide", tags: ["ball", "wall"], then: [{ sound: "bump" }] },
      { on: "collide", tags: ["ball", "hole"], if: lt(speed("/a"), 330), then: [{ score: pts }, { sound: "drop" }, set("/v/strokes", 0), ...nextHole] },
      { every: "tick", for: "ball", if: and(gte(P("/v/strokes"), 6), eq(P("/self/v/armed"), 1)), then: [set("/v/strokes", 0), ...nextHole] },
      { on: "input", name: "throw", if: eq(P(`${b}/v/armed`), 1), then: [
        set(`${b}/v/armed`, 0), { inc: "/v/strokes" }, set(`${b}/vx`, clamp(mul(sub(P("/input/throwX"), P(`${b}/x`)), 1.8), -520, 520)),
        set(`${b}/vy`, clamp(mul(sub(P("/input/throwY"), P(`${b}/y`)), 1.8), -520, 520)), { sound: "putt" }] },
    ],
  };
}

/** Darts: the flick's release point is where the dart flies (a seeded wobble of up to 14 points); bull 50, inner ring 25, middle 10, outer 5. Six darts a round. */
export function darts(): J {
  const d = "/e/dart", dist = F("dist", { x1: P("/self/v/tx"), y1: P("/self/v/ty"), x2: 160, y2: 160 });
  const ring = (n: number, fill: string) => circle(`ring${n}`, 160, 160, n * 2, fill);
  return {
    seed: 3, world: { w: 320, h: 480, background: "#111827" }, values: { shots: 0 },
    entities: [ring(120, "#1e293b"), ring(75, "#b91c1c"), ring(35, "#f8fafc"), ring(12, "#16a34a"),
      { ...circle("dart", 160, 430, 10, "#fbbf24"), tags: ["dart"], values: { held: 1, age: 0, tx: 160, ty: 160 } }],
    templates: { stuck: { tags: ["stuck"], w: 7, sprite: { shape: "circle", fill: "#fbbf24", stroke: "#111827", width: 1 } } },
    input: [...THROWS],
    sounds: { thud: { hz: 150, ms: 90, wave: "square" }, bull: { hz: 988, ms: 220, wave: "triangle" }, flick: { hz: 520, ms: 60, wave: "sine" } },
    rules: [
      { every: "tick", for: "dart", if: eq(P("/self/v/held"), 1), then: [set("/self/x", 160), set("/self/y", 430)] },
      { every: "tick", for: "dart", if: eq(P("/self/v/held"), 0), then: [{ inc: "/self/v/age" }] },
      { every: "tick", for: "dart", if: eq(P("/self/v/age"), 20), then: [
        set("/self/vx", 0), set("/self/vy", 0), set("/self/x", P("/self/v/tx")), set("/self/y", P("/self/v/ty")),
        { spawn: "stuck", with: { x: P("/self/v/tx"), y: P("/self/v/ty") } },
        { score: F("if", { condition: lt(dist, 12), then: 50, else: F("if", { condition: lt(dist, 35), then: 25, else: F("if", { condition: lt(dist, 75), then: 10, else: F("if", { condition: lt(dist, 120), then: 5, else: 0 }) }) }) }) },
        { if: lt(dist, 12), then: [{ sound: "bull" }], else: [{ sound: "thud" }] }] },
      { every: "tick", for: "dart", if: gt(P("/self/v/age"), 40), then: [
        set("/self/v/held", 1), set("/self/v/age", 0), { inc: "/v/shots" }, { if: gte(P("/v/shots"), 6), then: [{ win: true }] }] },
      { on: "input", name: "throw", if: eq(P(`${d}/v/held`), 1), then: [
        set(`${d}/v/held`, 0), set(`${d}/v/tx`, add(P("/input/throwX"), F("randInt", { min: -14, max: 14 }))), set(`${d}/v/ty`, add(P("/input/throwY"), F("randInt", { min: -14, max: 14 }))),
        set(`${d}/vx`, mul(sub(P(`${d}/v/tx`), 160), 3)), set(`${d}/vy`, mul(sub(P(`${d}/v/ty`), 430), 3)), { sound: "flick" }] },
    ],
  };
}
