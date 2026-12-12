// game.move: the JSON a Move routine is. One file, no code: the Move engine (games/move/) reads it. See skill.md for how to write one.
// The schema registers as the contract `game.move` (contracts/registry.ts); the engine bundles this same file to check a routine before it runs.
import { z } from "zod";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/).describe("#rrggbb");
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40);
const id = z.string().regex(/^[A-Za-z0-9]{1,6}$/);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const text = (max: number) => z.string().min(1).max(max);
const level = z.strictObject({
  tempo: z.number().min(0.5).max(1.5).optional().describe("times the bpm (default 1)"),
  window: z.number().min(0.5).max(2).optional().describe("times the hit windows: above 1 is more forgiving (default 1)"),
  thin: int(1, 4).optional().describe("keep one target in every n (default 1: all of them)"),
  bars: z.boolean().optional().describe("false drops the duck bars"),
});

export const moveRoutine = z.strictObject({
  v: z.literal(1),
  id: slug,
  name: text(40),
  tagline: z.string().max(100).optional(),
  credit: z.string().max(80).optional().describe("who made the routine"),
  kind: z.enum(["cardio", "warmup", "boxing", "dance", "stretch"]).describe("the family, for lists and the effort estimate's label"),
  bpm: int(40, 200),
  lanes: z.array(z.strictObject({
    id, hand: z.enum(["left", "right"]), x: z.number().min(-1.2).max(1.2).describe("metres left (-) or right (+) of the middle"), y: z.number().min(0.2).max(2.1).describe("metres above the floor"),
    key: z.string().length(1).describe("a keyboard key"), label: z.string().max(12).optional(),
  })).min(2).max(8).describe("where targets arrive: a ring at each, for the left or right hand"),
  colors: z.strictObject({ left: hex, right: hex, bar: hex, floor: hex, fog: hex }),
  target: z.strictObject({ shape: z.enum(["orb", "glove", "ring", "star"]), size: z.number().min(0.08).max(0.4) }),
  travelBeats: int(2, 8).describe("how many beats a target takes to arrive"),
  sections: z.array(z.strictObject({
    name: text(20), beats: int(4, 400), every: int(1, 8).describe("a target every n beats"),
    pattern: z.array(id).min(1).max(16).describe("lane ids in order, repeated"),
    bars: int(0, 64).optional().describe("a duck bar every n beats; 0 or none for no bars"),
    doubles: int(2, 16).optional().describe("every n-th target also has one for the other hand"),
  })).min(1).max(12),
  scoring: z.strictObject({ perfect: int(1, 1000), good: int(1, 1000), comboStep: int(1, 100), comboMax: int(1, 16), windowMs: z.strictObject({ perfect: int(20, 300), good: int(40, 600) }) }),
  levels: z.strictObject({ easy: level, normal: level, hard: level }).describe("three difficulties, all required"),
  effort: z.strictObject({ met: z.number().min(1).max(15), note: text(120) }).describe("an estimate from the session's length and intensity, never a measurement"),
  music: z.strictObject({ kick: z.array(int(0, 1)).length(4), hat: z.array(int(0, 1)).length(4), bass: z.array(z.string().regex(/^[A-G]#?[0-9]$/)).min(1).max(8) }),
  text: z.strictObject({ rules: z.array(z.string().max(160)).min(1).max(8), coach: z.array(z.string().max(120)).max(4).optional() }),
});

export type MoveRoutine = z.infer<typeof moveRoutine>;

/** What the schema can't say: the mistakes in a routine that parses. Each names the fix. */
export function moveRoutineProblems(r: MoveRoutine): string[] {
  const bad: string[] = [], ids = r.lanes.map((l) => l.id), keys = r.lanes.map((l) => l.key.toLowerCase());
  if (new Set(ids).size !== ids.length) bad.push("lanes: two lanes have the same id");
  if (new Set(keys).size !== keys.length) bad.push("lanes: two lanes have the same key");
  if (keys.some((k) => k === " ")) bad.push("lanes: the space bar is for ducking");
  for (const s of r.sections) for (const p of s.pattern) if (!ids.includes(p)) bad.push(`section ${s.name}: pattern names "${p}", which is not a lane`);
  if (r.scoring.windowMs.perfect > r.scoring.windowMs.good) bad.push("scoring.windowMs.perfect is wider than good");
  if (!r.lanes.some((l) => l.hand === "left") || !r.lanes.some((l) => l.hand === "right")) bad.push("lanes: need at least one left and one right lane");
  return bad;
}

/** Parse and check a routine; `{ ok: true, game }` or `{ ok: false, problems }` in words an author (or an AI) can act on. */
export function parseMoveRoutine(x: unknown): { ok: true; game: MoveRoutine } | { ok: false; problems: string[] } {
  const r = moveRoutine.safeParse(x);
  if (!r.success) return { ok: false, problems: r.error.issues.slice(0, 12).map((i) => `${i.path.join(".") || "(routine)"}: ${i.message}`) };
  const bad = moveRoutineProblems(r.data);
  return bad.length ? { ok: false, problems: bad } : { ok: true, game: r.data };
}
