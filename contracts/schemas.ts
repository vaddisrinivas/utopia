// The shapes of every contract that is not already a JSON Schema file, written once in zod. contracts:update turns each into the published JSON Schema
// (docs/contracts/<id>/<version>.schema.json); the `satisfies` lines tie a shape to the TypeScript type its owner file exports, so tsc fails when they drift.
// Objects are loose (extra keys pass): a newer Utopia may add a field in a minor version and an older reader must not choke on it.
import { z } from "zod";
import type { Backup } from "../src/utopia/backup";
import type { McpTool } from "../packages/runner/mcp";
import type { Shown } from "../src/utopia/toolhost";
import type { RunLink } from "../src/utopia/runlink";
import type { Conflict } from "../src/utopia/crdt";
import { gameEntry } from "../src/games/entry";
import { CAMERA_KINDS, ENVIRONMENTS, LIGHT_KINDS, NODE_KINDS, PRESETS } from "../src/utopia/scene3d";

const id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);
const obj = z.looseObject;
const json = z.json();

/** data.sync.snapshot: what `wire` hands another device and `take` reads. `v` is the format: a reader refuses a higher one (`Newer`); a file with no `crdt` is a plain snapshot, filled in. */
export const syncSnapshot = obj({ v: z.int().min(1).optional(), crdt: z.array(z.unknown()).optional() });

/** data.backup: one file with everything on the device (backup.ts). Older files have no folders, locks or vault. */
export const backup = obj({
  utopia: z.literal("backup"), v: z.literal(1), at: z.number(), order: z.array(z.string()), apps: z.record(z.string(), z.looseObject({})), data: z.record(z.string(), z.record(z.string(), json)),
  grants: z.record(z.string(), z.boolean()), pinned: z.array(z.string()),
  folders: z.array(obj({ id: z.string(), name: z.string(), apps: z.array(z.string()) })).optional(),
  home: z.string().optional(), locks: z.record(z.string(), z.unknown()).optional(), vault: z.record(z.string(), obj({ at: z.number(), blob: z.string() })).optional(),
});
/** The sealed form of a backup: the same file with `sealed` in place of the content. */
export const backupSealed = obj({ utopia: z.literal("backup"), v: z.literal(1), k: z.number(), at: z.number(), sealed: z.string() });

/** data.conflict: one edit a merge overwrote, kept so nothing is lost silently. */
export const conflict = obj({
  app: z.string(), path: z.string(), other: json, at: z.number(), id: z.string().optional(), row: z.string().optional(), cell: z.string().optional(), gone: z.boolean().optional(), by: z.string().optional(),
  keep: json.optional(), keepGone: z.boolean().optional(), keepAt: z.number().optional(), keepBy: z.string().optional(), ids: z.string().optional(),
  done: obj({ pick: z.enum(["keep", "other", "merge"]), at: z.number(), by: z.string(), prev: z.string().optional() }).optional(),
});
/** data.trash: an app removed from the device, kept 30 days with its data and history (device.ts `library.trash`). */
export const trashed = obj({ id: z.string(), at: z.number(), pkg: obj({}), data: z.record(z.string(), json).optional(), history: z.array(z.unknown()), granted: z.boolean() });
/** data.sync-diag: the facts Settings › Sync status reads (syncStatus.ts): no codes, addresses or data. */
export const syncDiag = obj({
  ok: z.number().optional(), err: obj({ at: z.number(), why: z.enum(["offline", "limit", "pause", "format", "held", "closed", "other"]), msg: z.string() }).optional(), held: z.number().optional(),
  probe: obj({ at: z.number(), up: z.boolean(), ms: z.number() }).optional(), via: z.string().optional(),
});
/** data.share-link: what a share QR or link carries after the `utopia-share:` prefix (shared.ts). The code reads the data: only for people you share with. */
export const shareLink = obj({ relay: z.string().min(1), code: z.string().min(1), app: z.string().min(1), owner: z.string().min(1) });
/** data.share-members: a shared space's roster (shared.ts `Members`): each member's role and public key. */
export const shareMembers = z.record(z.string(), obj({ role: z.enum(["owner", "editor", "viewer"]), key: z.string(), name: z.string().optional() }));
/** app.session: the `session` block of an app that runs resumable sessions (session.ts): phases, rounds, players and the two list names. */
export const sessionDef = obj({
  phases: z.array(obj({ id: z.string(), turns: z.enum(["each", "all", "one"]), label: z.string().optional() })).min(1), rounds: z.number().int().min(1).optional(),
  players: obj({ min: z.number().optional(), max: z.number().optional() }).optional(), lists: obj({ sessions: z.string().optional(), moves: z.string().optional() }).optional(),
});
/** app.game: the `game` block of a Game component (src/utopia/gameDef.ts): world, entities, templates, levels, input bindings, rules and sounds. Rule expressions are the app language's own; only gameProblems() knows which functions a game may call. */
const sprite = obj({ shape: z.enum(["rect", "circle", "glyph", "path", "svg", "image"]).optional(), fill: z.string().optional(), stroke: z.string().optional(), width: z.number().optional(), glyph: z.string().optional(), size: z.number().optional(), d: z.string().optional(), svg: z.string().optional(), url: z.string().optional(), opacity: z.number().optional() });
const entity = obj({ id: z.string().optional(), tags: z.array(z.string()).optional(), sprite: sprite.optional(), body: obj({ type: z.enum(["static", "dynamic", "kinematic"]).optional(), sensor: z.boolean().optional() }).optional(), values: z.record(z.string(), z.unknown()).optional() });
export const gameBlock = obj({
  seed: z.number().optional(), world: obj({ w: z.number().optional(), h: z.number().optional(), background: z.string().optional(), gravity: z.tuple([z.number(), z.number()]).optional(), walls: z.boolean().optional() }).optional(),
  values: z.record(z.string(), json).optional(), entities: z.array(entity).optional(), templates: z.record(z.string(), entity).optional(),
  levels: z.array(obj({ name: z.string().optional(), entities: z.array(entity).optional(), values: z.record(z.string(), json).optional() })).optional(),
  input: z.array(obj({ from: z.string(), to: z.string(), scale: z.number().optional(), dead: z.number().optional() })).optional(),
  rules: z.array(obj({ every: z.union([z.literal("tick"), z.number()]).optional(), on: z.enum(["collide", "input"]).optional(), when: z.unknown().optional(), tags: z.array(z.string()).optional(), name: z.string().optional(), for: z.string().optional(), if: z.unknown().optional(), then: z.array(z.record(z.string(), z.unknown())) })).optional(),
  sounds: z.record(z.string(), obj({ hz: z.number().optional(), ms: z.number().optional(), wave: z.enum(["sine", "square", "triangle"]).optional(), uri: z.string().optional() })).optional(), functions: z.record(z.string(), z.unknown()).optional(),
});
/** build.eval-scorecard: an app-generation eval run (scripts/eval-apps.mts, appEval.ts): which model, how many prompts met which features, cost. */
export const scorecard = obj({
  model: z.string(), date: z.string(), attempts: z.number(), judge: z.string(), priceNote: z.string(),
  runs: z.array(obj({ prompt: z.string(), tier: z.number(), mode: z.enum(["guided", "freehand"]), ok: z.boolean(), calls: z.number(), repairs: z.number(), ms: z.number(), inTok: z.number(), outTok: z.number(), usd: z.number(), verdicts: z.array(obj({ id: z.string(), met: z.boolean(), reason: z.string(), by: z.enum(["structure", "judge"]) })), coverage: z.number(), pass: z.boolean() })),
  judgeCalls: z.number(),
});

/** tool.pack-index: the signed index of tool families the app fetches on demand. */
export const toolIndex = obj({
  at: z.number(), families: z.record(z.string(), obj({ file: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/), size: z.number(), ids: z.array(z.string()) })),
  signature: obj({ key: z.string(), sig: z.string(), keys: z.array(z.unknown()).optional() }).optional(),
});
/** tool.result: what a tool run gives back. */
export const toolResult = obj({ text: z.string(), files: z.array(obj({ name: z.string(), mime: z.string(), size: z.number(), uri: z.string() })), ok: z.boolean() });
/** tool.info: one tool in the offline catalog the assistant reads. */
export const toolInfo = obj({ id: z.string(), name: z.string(), summary: z.string().optional(), in: z.array(obj({ name: z.string(), kind: z.string().optional() })) });

/** action.runlink: a run link, parsed (utopia://run/<app>/<action>?<event>). */
export const runLink = obj({ app: id, action: z.string().regex(/^[A-Za-z0-9_-]+$/), event: z.record(z.string(), z.string()) });
/** action.mcp-tool: one tool the MCP server lists. */
export const mcpTool = obj({ name: z.string(), description: z.string(), inputSchema: z.record(z.string(), z.unknown()) });
/** action.flow: a Workflows rule (packages/runner/flows.ts Flow). Only `id` is required: a rule is one of several shapes (when/then, trigger/action, steps). */
export const flow = obj({
  id: z.string(), name: z.string().optional(), when: z.string().optional(), on: z.string().optional(), then: z.string().optional(), run: z.string().optional(), enabled: z.boolean().optional(),
  every: z.string().optional(), at: z.string().optional(), days: z.array(z.string()).optional(), topic: z.string().optional(), mode: z.enum(["single", "restart", "queued", "parallel"]).optional(),
});
/** app.preset: an app variant kept as a lossless patch of another app (src/utopia/presets.ts). */
export const preset = obj({ extends: id, swap: z.array(z.tuple([z.string(), z.string()])).optional(), patch: z.array(obj({ op: z.enum(["replace", "add", "remove"]), path: z.string().regex(/^\//), value: z.unknown().optional(), at: z.number().optional() })) });
/** tool.manifest: what a plugin (tool pack, extension) declares: only capability ids the host offers, no code or hosts of its own (src/utopia/capabilities.ts). Closed: an unknown key is refused. */
export const toolManifest = z.strictObject({ id: z.string().regex(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/), version: z.string().regex(/^\d+\.\d+\.\d+$/), capabilities: z.array(z.string()) });
/** action.pipeline-run: one run of a typed pipeline, as kept in its history (packages/runner/pipeline.ts). */
export const pipelineRun = obj({
  id: z.string(), pipeline: z.string(), input: z.unknown(), status: z.enum(["running", "done", "failed", "cancelled"]), at: z.number(), ended: z.number().optional(), step: z.number(),
  outputs: z.array(z.unknown()), sent: z.record(z.string(), z.unknown()), error: z.string().optional(), progress: z.number(),
});
/** app.pack: several apps got at once, with Workflows rules that arrive switched off. */
export const pack = obj({ id: id.optional(), name: z.string(), icon: z.string(), description: z.string(), apps: z.array(id), folder: z.string(), rules: z.array(flow) });

/** build.brand: who this build is; a fork changes this file only. */
export const brand = obj({
  name: z.string(), slug: z.string(), id: z.string(), macId: z.string(), scheme: z.string(), domain: z.string(), repo: z.string().regex(/^[^/]+\/[^/]+$/), sources: z.array(z.unknown()),
  google: obj({ web: z.string(), ios: z.string(), android: z.string() }), pushProjectId: z.string(),
});
/** build.app-json: the Expo config this build reads: a version and the config plugins. */
export const appJson = obj({ expo: obj({ name: z.string().optional(), slug: z.string().optional(), version: z.string().regex(/^\d+\.\d+\.\d+$/), plugins: z.array(z.union([z.string(), z.tuple([z.string()]).rest(z.unknown())])) }) });
/** build.release-artifacts: the file names a release publishes (release.yml, "Name the files after the app and version"): the app's name and version in the installers, fixed names for the rest. */
export const releaseArtifacts = z.array(z.union([
  z.string().regex(/^[A-Za-z0-9._-]+-\d+\.\d+\.\d+(-mac\.dmg|-toolpack\.tar\.gz|\.apk|\.aab)$/),
  z.enum(["sbom.json", "toolpack-compat.json", "SHA256SUMS", "SHA256SUMS.sigstore.json"]),
]));
/** tool.compat: toolpack-compat.json in a release: which app versions may load the tool pack it ships with. */
export const toolpackCompat = obj({ app: z.string(), minApp: z.string(), toolpack: obj({ version: z.string(), commit: z.string(), indexSha256: z.string().regex(/^[0-9a-f]{64}$/), publisher: z.string() }) });

// The type ties: each shape's output must be what its owner file's type accepts.
type Eq<A, B> = [A] extends [B] ? true : false;
export const ties: [Eq<z.infer<typeof conflict>, Conflict>, Eq<z.infer<typeof toolResult>, Shown>, Eq<z.infer<typeof runLink>, RunLink>, Eq<z.infer<typeof mcpTool>, McpTool>, Eq<z.infer<typeof backup>["utopia"], Backup["utopia"]>] = [true, true, true, true, true];

/** app.scene3d: the props of a `Scene3D` component (src/utopia/scene3d.ts). Each value may instead be a binding to the app's data, so every prop also takes `{"@path": "/x"}`. */
const bound = z.looseObject({ "@path": z.string() });
const may = <T extends z.ZodType>(t: T) => z.union([t, bound]);
const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const colour = z.string().describe("#rgb, #rrggbb, or a theme colour name: accent, accentText, danger, good, warn, text, muted, bg, surface, raised, border, white, black, series0 to series7");
const material = obj({ preset: z.enum(Object.keys(PRESETS) as [string, ...string[]]).optional(), color: may(colour).optional(), metal: may(z.number().min(0).max(1)).optional(), rough: may(z.number().min(0).max(1)).optional(), opacity: may(z.number().min(0).max(1)).optional() });
const node = obj({
  id: z.string().optional(), kind: z.enum(NODE_KINDS),
  size: may(z.union([z.number(), z.tuple([z.number(), z.number()]), vec3])).optional().describe("metres; one number is a cube, [w,h] gets a depth of 2 cm. box [w,h,d]; sphere and cylinder [diameter,height]; plane [w,h]; text [_,height,depth]; extrude [width of 100 path units,_,depth]; model [largest side]"),
  text: may(z.string()).optional(), path: may(z.string()).optional().describe("SVG path d, M L H V C Q Z; 100 units to one scene unit"), src: may(z.string()).optional().describe("a glb or glTF from the app or an https host in utopia.hosts; 25 MB at most"),
  position: may(vec3).optional().describe("metres"), rotation: may(vec3).optional().describe("degrees"), scale: may(z.union([z.number(), vec3])).optional(),
  material: may(material).optional(), animation: may(z.string()).optional().describe("a glTF animation clip name"), onTap: z.unknown().optional().describe("an action; $event carries the node's id"),
  get children() { return may(z.array(node)).optional().describe("a group's nodes, in its own space, 6 levels deep at most"); },
});
export const scene3d = obj({
  component: z.literal("Scene3D"), width: may(z.number()).optional(), height: may(z.number()).optional(), background: may(colour).optional(),
  camera: may(obj({ kind: z.enum(CAMERA_KINDS).optional(), position: may(vec3).optional(), target: may(vec3).optional(), fov: may(z.number()).optional() })).optional(),
  environment: may(z.enum(ENVIRONMENTS)).optional(),
  lights: may(z.array(obj({ kind: z.enum(LIGHT_KINDS), color: may(colour).optional(), intensity: may(z.number()).optional().describe("1000 is an ordinary light (ambient 400)"), position: may(vec3).optional(), direction: may(vec3).optional().describe("the way a directional light shines"), ground: may(colour).optional() }))).optional(),
  autoRotate: may(z.union([z.boolean(), z.number()])).optional(), vr: may(z.boolean()).optional().describe("offer VR: Enter VR (WebXR, only where the browser has it) and a Cardboard split screen on phones"),
  viewInRoom: may(z.boolean()).optional().describe("offer View in your room: the system AR viewer for the first model (iOS Quick Look needs its usdz, Android Scene Viewer its glb; both https on a declared host)"), nodes: may(z.array(node)).optional(),
});

/** app.web-game: a sealed web game's entry (src/games/entry.ts, docs/decisions/0026-sealed-web-games.md): source and licence, pinned files with their SHA-256, hosts, needs and targets. */
export const webGame = gameEntry;
