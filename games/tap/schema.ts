// game.tap: the JSON a Tap game is. One file, no code: the Tap engine (games/tap/) reads it and plays it in 2D, in 3D and in AR or VR. See skill.md for how to write one.
// The schema registers as the contract `game.tap` (contracts/registry.ts); the engine bundles this same file's checks through the tests that guard each shipped game.
import { z } from "zod";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/).describe("#rrggbb");
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const num = (min: number, max: number) => z.number().min(min).max(max);

const palette = z.strictObject({
  sky: z.tuple([hex, hex]).describe("top, bottom of the backdrop (the bottom is also the fog)"),
  ground: hex.describe("floors and bases"),
  accent: hex.describe("highlights and glints"),
  danger: hex.optional().describe("hazards and mistakes (default a warm red)"),
  colors: z.array(hex).min(3).max(6).describe("the game's own colours, cycled through blocks, lanes, gates or levels"),
});

const common = {
  v: z.literal(1),
  id: slug,
  name: z.string().min(1).max(40),
  tagline: z.string().max(80).optional(),
  credit: z.string().max(80).optional().describe("who made the game"),
  lives: int(1, 5).describe("mistakes allowed before the game is over (1: the first one ends it)"),
  speed: z.strictObject({ start: num(0.4, 2), max: num(0.4, 3), ramp: num(5, 300) }).describe("the speed-up curve: a multiplier on the mode's own speed, easing from `start` to `max` as the score rises (about 63% of the way at `ramp` points)"),
  scoring: z.strictObject({ hit: int(1, 20), perfect: int(1, 40).optional().describe("points for a perfect (default: hit)"), combo: int(1, 5).optional().describe("the largest combo multiplier: 1 plus one per 5 in a row, up to this (default 1: none)") }),
  sound: z.strictObject({
    wave: z.enum(["sine", "triangle", "square", "sawtooth"]),
    root: int(36, 84).describe("the lowest note, as a MIDI number (60 is middle C)"),
    scale: z.array(int(0, 24)).min(2).max(12).describe("semitones above the root; successes climb it, so a streak plays a tune"),
  }).describe("generated with WebAudio: no sound files"),
  theme: z.strictObject({ dark: palette, light: palette.optional() }).describe("colours; both light and dark, or just dark"),
  text: z.strictObject({
    how: z.string().min(1).max(90).describe("one line shown before the first tap"),
    rules: z.array(z.string().max(140)).min(1).max(6).describe("the how-to-play list"),
  }),
};
const input = <K extends string>(...kinds: [K, ...K[]]) => z.strictObject({ kind: z.enum(kinds).describe("tap: a tap does one thing. hold: press and release matter. lanes: a tap names a lane (the one under the finger)") });

const stack = z.strictObject({
  ...common, mode: z.literal("stack"), input: input("tap"),
  play: z.strictObject({
    w: num(1, 6).optional().describe("the first block's width"), d: num(1, 6).optional().describe("and depth"), h: num(0.2, 1).optional().describe("block height"),
    speed: num(1, 10).optional().describe("how fast the block slides, units a second"), range: num(2, 6).optional().describe("how far it slides each side"),
    tol: num(0, 0.5).optional().describe("how close counts as perfect: a perfect keeps the whole block"),
    grow: num(0, 1).optional().describe("how much a long run of perfects gives back"), growAfter: int(1, 10).optional(),
    axis: z.enum(["alternate", "x", "z"]).optional().describe("alternate: blocks come from the side, then the front"),
  }).describe("a tower of sliding blocks dropped on time, trimmed by the overhang"),
});
const beat = z.strictObject({
  ...common, mode: z.literal("beat"), input: input("lanes"),
  play: z.strictObject({
    lanes: int(2, 5).optional(), bpm: num(40, 200).optional(), density: num(0.1, 1).optional().describe("the chance of a tile on each step"),
    step: z.union([z.literal(0.25), z.literal(0.5), z.literal(1)]).optional().describe("tiles fall on every quarter, half or whole beat"),
    ahead: num(3, 10).optional().describe("how many beats you see ahead"), good: num(0.15, 0.6).optional().describe("the timing window, in beats, either side of the line"), perfect: num(0.05, 0.3).optional(),
    chords: num(0, 0.5).optional().describe("the chance of a second tile once the score passes 12"), strict: z.boolean().optional().describe("a tap with no tile costs a life"),
  }).describe("tile lanes tapped to a beat"),
});
const flap = z.strictObject({
  ...common, mode: z.literal("flap"), input: input("tap"),
  play: z.strictObject({
    gravity: num(5, 60).optional(), impulse: num(3, 16).optional().describe("the upward speed a tap gives"), speed: num(1, 12).optional().describe("how fast the pillars come, units a second"),
    gap: num(2, 6).optional(), spacing: num(4, 14).optional().describe("the distance between pillars"), vary: num(0, 4).optional().describe("how far a gap may move up or down from the last"), r: num(0.2, 0.8).optional(),
  }).describe("a flyer tapping up through gaps"),
});
const helix = z.strictObject({
  ...common, mode: z.literal("helix"), input: input("tap"),
  play: z.strictObject({
    segs: int(6, 24).optional().describe("segments in a ring"), gap: int(1, 6).optional().describe("segments missing from every ring"), haz: int(0, 6).optional().describe("the most hazard segments a ring gets, as you go deeper"),
    spacing: num(1.8, 4).optional(), spin: num(0.5, 4).optional().describe("radians a second"), bounce: num(5, 16).optional(), g: num(10, 60).optional(),
  }).describe("a jumper on a spinning helix tower: a tap reverses the spin"),
});
const lanes = z.strictObject({
  ...common, mode: z.literal("lanes"), input: input("lanes"),
  play: z.strictObject({
    lanes: int(2, 5).optional(), laneW: num(1, 3).optional(), speed: num(4, 24).optional(), spacing: num(5, 16).optional().describe("distance between rows of blocks"), blocks: int(1, 4).optional().describe("blocked lanes in a row (one is always open)"),
  }).describe("a lane-switching runner: tap a lane to step into it"),
});
const gate = z.strictObject({
  ...common, mode: z.literal("gate"), input: input("tap"),
  play: z.strictObject({
    colors: int(2, 6).optional().describe("how many colours you cycle through (the theme needs at least as many)"), speed: num(4, 30).optional(), gap: num(7, 24).optional().describe("distance between gates"), r: num(1, 2.4).optional(),
  }).describe("a colour gate you pass through when the colours match: a tap changes your colour"),
});
const swing = z.strictObject({
  ...common, mode: z.literal("swing"), input: input("hold"),
  play: z.strictObject({
    g: num(10, 50).optional(), reach: num(2, 7).optional().describe("how near a hook must be to catch while you hold"), ay: num(3, 7).optional().describe("hook height"),
    dx: z.tuple([num(3, 12), num(3, 12)]).optional().describe("the least and most distance between hooks"), rope: num(2.4, 5).optional(), drive: num(0, 6).optional().describe("the push that keeps a swing growing"),
  }).describe("a timing-hook swing: hold to hang, let go to fly"),
});
const drop = z.strictObject({
  ...common, mode: z.literal("drop"), input: input("hold"),
  play: z.strictObject({
    g: num(10, 50).optional(), bounce: num(6, 16).optional().describe("the rebound speed off the floor"), rest: num(0.5, 1.1).optional().describe("how much of a dive's speed the rebound keeps"), dive: num(1, 6).optional().describe("gravity's multiplier while you hold"),
    speed: num(2, 12).optional(), spacing: num(4, 14).optional(), rr: num(0.8, 2).optional().describe("hoop radius"), hmin: num(0.5, 3).optional(), hmax: num(1, 4.5).optional(),
  }).describe("a bouncing ball that drops through rings: hold to dive"),
});

export const tapGame = z.discriminatedUnion("mode", [stack, beat, flap, helix, lanes, gate, swing, drop]);
export type TapGame = z.infer<typeof tapGame>;

/** What a mode's own numbers can get wrong. */
const MODE_PROBLEMS: { [M in TapGame["mode"]]?: (g: Extract<TapGame, { mode: M }>) => string | false } = {
  stack: (g) => (g.play.tol ?? 0.14) >= (g.play.w ?? 3) / 2 && "play.tol is as large as half the block: every drop would be perfect",
  swing: ({ play: { dx } }) => !!dx && dx[0] > dx[1] && "play.dx is [least, most]: the first number is above the second",
  drop: (g) => (g.play.hmin ?? 1) >= (g.play.hmax ?? 2.9) && "play.hmin must be below play.hmax",
  helix: (g) => (g.play.gap ?? 2) + (g.play.haz ?? 3) > (g.play.segs ?? 12) - 2 && "play.gap plus play.haz leaves fewer than 2 solid segments in a ring",
  beat: (g) => (g.play.perfect ?? 0.14) >= (g.play.good ?? 0.34) && "play.perfect must be a tighter window than play.good",
};

/** What the schema can't say: the mistakes in a game that parses. Each names the fix. */
export function tapGameProblems(g: TapGame): string[] {
  const bad: string[] = [];
  if (g.speed.max < g.speed.start) bad.push("speed.max is below speed.start: the game would slow down");
  if (g.scoring.perfect !== undefined && g.scoring.perfect < g.scoring.hit) bad.push("scoring.perfect is below scoring.hit");
  const needed = g.mode === "gate" ? g.play.colors ?? 3 : 3;
  for (const t of [g.theme.dark, g.theme.light]) if (t && t.colors.length < needed) bad.push("theme.colors has fewer colours than the gates need (play.colors)");
  if (g.theme.light && g.theme.light.colors.length !== g.theme.dark.colors.length) bad.push("theme.light.colors and theme.dark.colors must have the same number of colours");
  const own = (MODE_PROBLEMS[g.mode] as ((x: TapGame) => string | false) | undefined)?.(g);
  if (own) bad.push(own);
  return bad;
}

/** Parse and check a game; `{ ok: true, game }` or `{ ok: false, problems }` in words an author (or an AI) can act on. */
export function parseTapGame(x: unknown): { ok: true; game: TapGame } | { ok: false; problems: string[] } {
  const r = tapGame.safeParse(x);
  if (!r.success) return { ok: false, problems: r.error.issues.slice(0, 12).map((i) => `${i.path.join(".") || "(game)"}: ${i.message}`) };
  const bad = tapGameProblems(r.data);
  return bad.length ? { ok: false, problems: bad } : { ok: true, game: r.data };
}
