// game.build: the JSON a Build kit is. One file, no code: the Build engine (games/build/) reads it. See skill.md for how to write one.
// The schema registers as the contract `game.build` (contracts/registry.ts); the engine bundles this same file to check a kit before it runs.
import { z } from "zod";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/).describe("#rrggbb");
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40);
const name = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,23}$/);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const text = (max: number) => z.string().min(1).max(max);
const at = z.tuple([int(-40, 40), int(-40, 40)]);

const brick = z.strictObject({
  size: z.tuple([int(1, 8), int(1, 8)]).describe("studs across and deep"),
  height: int(1, 9).describe("in plates: a plate is 1, a standard brick 3"),
  studs: z.boolean().optional().describe("false for a smooth tile; default true"),
});

const check = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("count"), min: int(1, 999), brick: name.optional(), color: name.optional() }).describe("at least `min` bricks, optionally of one shape or one palette colour"),
  z.strictObject({ kind: z.literal("height"), min: int(1, 80) }).describe("the build reaches `min` plates high"),
  z.strictObject({ kind: z.literal("link"), from: name, to: name }).describe("bricks join one zone to another: a connected path of touching bricks"),
]);

export const buildKit = z.strictObject({
  v: z.literal(1),
  id: slug,
  name: text(40),
  tagline: z.string().max(80).optional(),
  credit: z.string().max(80).optional().describe("who made the kit"),
  baseplate: z.strictObject({
    size: int(8, 40).describe("studs along each side; the plate is centred, so it runs from -size/2 up to size/2"),
    color: hex,
    voids: z.array(z.tuple([int(-40, 40), int(-40, 40), int(1, 40), int(1, 40)])).max(8).optional().describe("[x, z, width, depth] holes in the plate, like a river: nothing rests on them"),
  }),
  bricks: z.record(name, brick).describe("the shapes in the tray, by name"),
  palette: z.record(name, hex).describe("the colours in the tray, by name"),
  materials: z.record(name, z.strictObject({ opacity: z.number().min(0.1).max(1).optional(), rough: z.number().min(0).max(1).optional(), glow: z.boolean().optional() })).optional().describe("by palette colour name: glass, shine, glow"),
  zones: z.array(z.strictObject({ id: name, label: z.string().max(24).optional(), at, size: z.tuple([int(1, 40), int(1, 40)]) })).max(6).optional().describe("named patches of the plate that checks can refer to"),
  challenge: z.strictObject({
    title: text(60),
    goal: text(160),
    checks: z.array(check).max(6),
    test: z.strictObject({ reach: int(1, 8), weights: int(0, 8) }).optional().describe("a load test: a brick may hang at most `reach` studs past its support, one stud less for every two `weights` laid on; every brick must hold"),
  }),
  build: z.array(z.strictObject({ brick: name, x: int(-40, 40), z: int(-40, 40), level: int(0, 80), color: name, rot: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional() })).max(400).optional().describe("the build the kit starts with; (x, z) is the corner with the smallest numbers; level counts plates"),
  theme: z.strictObject({ mode: z.enum(["dark", "light"]), sky: z.tuple([hex, hex]).describe("top, bottom"), accent: hex }),
  text: z.strictObject({ rules: z.array(z.string().max(160)).min(1).max(8), coach: z.array(z.string().max(120)).max(4).optional() }),
});

export type BuildKit = z.infer<typeof buildKit>;

/** What the schema can't say: the mistakes in a kit that parses. Each names the fix. */
const known = (bad: string[], n: string, what: string, list: Record<string, unknown>) => { if (!(n in list)) bad.push(`${what} "${n}" is not in the ${what === "brick" ? "bricks" : "palette"}`); };
function placedProblems(k: BuildKit): string[] {
  const bad: string[] = [], half = k.baseplate.size / 2;
  for (const b of k.build ?? []) {
    known(bad, b.brick, "brick", k.bricks);
    known(bad, b.color, "colour", k.palette);
    const [w, d] = k.bricks[b.brick]?.size ?? [1, 1], r = (b.rot ?? 0) % 180 ? [d, w] : [w, d];
    if (b.x < -half || b.z < -half || b.x + r[0] > half || b.z + r[1] > half) bad.push(`build: a ${b.brick} at [${b.x}, ${b.z}] is off the baseplate`);
  }
  return bad;
}
function checkProblems(k: BuildKit): string[] {
  const bad: string[] = [], zones = new Set((k.zones ?? []).map((z) => z.id));
  for (const c of k.challenge.checks) {
    if (c.kind === "count") { if (c.brick) known(bad, c.brick, "brick", k.bricks); if (c.color) known(bad, c.color, "colour", k.palette); }
    if (c.kind === "link") for (const z of [c.from, c.to]) if (!zones.has(z)) bad.push(`challenge: zone "${z}" is not in zones`);
  }
  return bad;
}
export function buildKitProblems(k: BuildKit): string[] {
  const bad = placedProblems(k);
  for (const n of Object.keys(k.materials ?? {})) if (!(n in k.palette)) bad.push(`materials: "${n}" is not a palette colour`);
  bad.push(...checkProblems(k));
  if (k.challenge.test && !k.challenge.checks.some((c) => c.kind === "link")) bad.push("challenge.test needs a link check: a load test needs something to carry across");
  if (!Object.keys(k.palette).length) bad.push("palette is empty");
  return bad;
}

/** Parse and check a kit; `{ ok: true, game }` or `{ ok: false, problems }` in words an author (or an AI) can act on. */
export function parseBuildKit(x: unknown): { ok: true; game: BuildKit } | { ok: false; problems: string[] } {
  const r = buildKit.safeParse(x);
  if (!r.success) return { ok: false, problems: r.error.issues.slice(0, 12).map((i) => `${i.path.join(".") || "(kit)"}: ${i.message}`) };
  const bad = buildKitProblems(r.data);
  return bad.length ? { ok: false, problems: bad } : { ok: true, game: r.data };
}
