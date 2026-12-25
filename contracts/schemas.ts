// The shapes of every contract that is not already a JSON Schema file, written once in zod. contracts:update turns each into the published JSON Schema
// (docs/contracts/<id>/<version>.schema.json); the `satisfies` lines tie a shape to the TypeScript type its owner file exports, so tsc fails when they drift.
// Objects are loose (extra keys pass): a newer Utopia may add a field in a minor version and an older reader must not choke on it.
import { z } from "zod";
import type { Backup } from "../packages/device/backup";
import type { McpTool } from "../packages/ai/mcp";
import type { Shown } from "../packages/runtime/toolhost";
import type { RunLink } from "../packages/runtime/runlink";
import type { Conflict } from "../packages/runtime/session/crdt";
import { gameEntry } from "@utopia/spec/gameEntry";
import { readFileSync } from "node:fs";
import { CAMERA_KINDS, ENVIRONMENTS, LIGHT_KINDS, NODE_KINDS, PRESETS } from "../packages/blocks/scene3d";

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
const memberRole = z.enum(["owner", "editor", "viewer", "player", "spectator", "screen", "controller"]);
/** data.share-members: a shared space's or session's roster (shared.ts `Members`; ADR 0043): each member's role and public key. The roles after viewer are a session's. */
export const shareMembers = z.record(z.string(), obj({ role: memberRole, key: z.string(), name: z.string().optional(), pass: z.string().optional(), offer: obj({ until: z.number() }).optional(), standIn: z.literal(true).optional(), heir: z.string().optional(), group: z.string().optional(), rules: z.string().optional(), label: z.string().optional() })); // `pass`: a guest's capability token, sealed to its key; `offer`, `standIn`, `heir`: ADR 0167; `group`, `rules` (a hash), `label`: a managed device (ADR 0172)
/** app.session: the `session` block of an app that runs resumable sessions (session.ts): phases, rounds, players and the two list names. */
export const sessionDef = obj({
  phases: z.array(obj({ id: z.string(), turns: z.enum(["each", "all", "one"]), label: z.string().optional() })).min(1), rounds: z.number().int().min(1).optional(),
  players: obj({ min: z.number().optional(), max: z.number().optional() }).optional(), lists: obj({ sessions: z.string().optional(), moves: z.string().optional() }).optional(),
});
/** app.game: the `game` block of a Game component (packages/blocks/gameDef.ts): world, entities, templates, levels, input bindings, rules and sounds. Rule expressions are the app language's own; only gameProblems() knows which functions a game may call. */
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
/** app.preset: an app variant kept as a lossless patch of another app (packages/runtime/presets.ts). */
export const preset = obj({ extends: id, swap: z.array(z.tuple([z.string(), z.string()])).optional(), patch: z.array(obj({ op: z.enum(["replace", "add", "remove"]), path: z.string().regex(/^\//), value: z.unknown().optional(), at: z.number().optional() })) });
/** tool.manifest: what a plugin (tool pack, extension) declares: only capability ids the host offers, no code or hosts of its own (packages/runtime/capabilities.ts). Closed: an unknown key is refused. */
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

/** app.scene3d: the props of a `Scene3D` component (packages/blocks/scene3d.ts). Each value may instead be a binding to the app's data, so every prop also takes `{"@path": "/x"}`. */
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
/** The one scene format (ADR 0072), reused as the published JSON Schema (spec/v3/scene.schema.json): `scene` on Scene3D/ARScene is exactly a SceneDoc. */
const sceneDoc = z.fromJSONSchema((({ $schema: _a, $id: _b, ...rest }) => rest)(JSON.parse(readFileSync("spec/v3/scene.schema.json", "utf8"))));
export const scene3d = obj({
  component: z.literal("Scene3D"), width: may(z.number()).optional(), height: may(z.number()).optional(), background: may(colour).optional(),
  camera: may(obj({ kind: z.enum(CAMERA_KINDS).optional(), position: may(vec3).optional(), target: may(vec3).optional(), fov: may(z.number()).optional() })).optional(),
  environment: may(z.enum(ENVIRONMENTS)).optional(),
  lights: may(z.array(obj({ kind: z.enum(LIGHT_KINDS), color: may(colour).optional(), intensity: may(z.number()).optional().describe("1000 is an ordinary light (ambient 400)"), position: may(vec3).optional(), direction: may(vec3).optional().describe("the way a directional light shines"), ground: may(colour).optional() }))).optional(),
  autoRotate: may(z.union([z.boolean(), z.number()])).optional(), vr: may(z.boolean()).optional().describe("offer VR: Enter VR (WebXR, only where the browser has it) and a Cardboard split screen on phones"),
  viewInRoom: may(z.boolean()).optional().describe("offer View in your room: the system AR viewer for the first model (iOS Quick Look needs its usdz, Android Scene Viewer its glb; both https on a declared host)"), nodes: may(z.array(node)).optional(),
  scene: sceneDoc.optional().describe("a scene in the one scene format (ADR 0072, spec/v3/scene.schema.json): entities, anchors, assets, interactions; draws in place of `nodes` and opens in AR/VR"),
});

/** app.web-game: a sealed web game's entry (packages/spec/gameEntry.ts, docs/decisions/0026-sealed-web-games.md): source and licence, pinned files with their SHA-256, hosts, needs and targets. */
export const webGame = gameEntry;

// ---- the glue (ADR 0041-0047): declared as contracts first; nothing reads them yet
const key = z.string().min(1); // a device's public key (devicekeys.ts), hex
const need = z.enum(["eventual", "turn", "realtime", "nearby"]);
const callerKind = z.enum(["app", "flow", "ai", "mcp", "link", "guest", "session", "job", "device"]);
/** capability.descriptor (ADR 0041): action.mcp-tool plus what MCP leaves to the host: the output, the permission, what it changes. Named `<owner>.<name>`. */
export const capabilityDescriptor = mcpTool.extend({
  title: z.string().optional(), outputSchema: z.record(z.string(), z.unknown()).optional(), perm: z.string().nullable().optional(),
  effects: z.array(z.enum(["read", "write", "network", "device", "spend"])).optional(),
  annotations: obj({ readOnlyHint: z.boolean().optional(), destructiveHint: z.boolean().optional(), idempotentHint: z.boolean().optional(), openWorldHint: z.boolean().optional() }).optional(),
});
/** device.descriptor (ADR 0042): what a device is and what it can do, kept in the device ring (as trusted as ring membership). Battery level and online are presence (ADR 0043), never in it. */
export const deviceDescriptor = obj({
  id: key, name: z.string(), roles: z.array(z.enum(["screen", "controller", "sensor", "remote", "companion", "node"])).min(1), surfaces: z.array(z.enum(["screen", "glance", "template", "immersive", "headless"])).min(1),
  compute: obj({ cores: z.number().optional(), memoryMb: z.number().optional(), gpu: z.boolean().optional(), models: z.array(z.string()).optional() }).optional(),
  screen: obj({ w: z.number(), h: z.number(), ratio: z.number().optional(), touch: z.boolean().optional(), shape: z.enum(["rect", "round"]).optional() }).optional(),
  input: z.array(z.string()).optional(), sensors: z.array(z.string()).optional(), power: z.enum(["mains", "battery"]).optional(), via: z.enum(["self", "phone", "relay", "nearby"]).optional(), at: z.number().optional(), sig: z.string().optional().describe("unused: descriptors are as trusted as the device ring that holds them"),
  platform: z.enum(["ios", "android", "web", "macos", "windows", "linux", "watchos", "wearos", "tvos", "androidtv"]).optional(),
});
/** session.doc (ADR 0043): one session of any kind. Presence (who is here, cursors) is never part of it. */
const sessionEvent = obj({ id: z.string().optional(), seq: z.int().min(0), at: z.number(), by: z.string(), kind: z.string(), data: json.optional() });
export const sessionDoc = obj({
  v: z.literal(1), id: z.string().min(1), app: id, kind: z.enum(["list", "room", "play", "quest", "handoff", "cast"]), transport: need, owner: key, at: z.number(), max: z.int().min(1).optional(),
  members: shareMembers, state: z.record(z.string(), json).optional(), log: z.array(sessionEvent).optional(),
});
/** session.invite (ADR 0044): what a QR, code, link or nearby advertisement carries once opened. Sealed with the short code on the wire; grants nothing past a knock. */
export const sessionInvite = obj({
  v: z.union([z.literal(1), z.literal(2)]), id: z.string().min(1), session: z.string().min(1), app: id, role: memberRole, transport: need, relay: z.string().optional(), from: key, name: z.string().optional(),
  exp: z.number(), uses: z.int().min(1).optional(), sig: z.string(),
});
/** job.envelope (ADR 0046): a CloudEvents 1.0 event that carries a pipeline run to a device. `data` for a local event, `sealed` (to the target's key) on the relay. */
export const jobEnvelope = obj({
  specversion: z.literal("1.0"), id: z.string().min(1), source: z.string().min(1), type: z.string().regex(/^utopia\.job\.[a-z-]+$/), time: z.string(), subject: z.string().optional(), datacontenttype: z.string().optional(),
  to: key, idempotencykey: z.string().min(1), attempt: z.int().min(1).optional(), maxattempts: z.int().min(1).optional(), deadline: z.string().optional(), resumefrom: z.int().min(0).optional(),
  data: json.optional(), sealed: z.string().optional(), sig: z.string().optional(),
});
/** auth.token (ADR 0047): a UCAN-style capability token: who grants what to whom, narrowed from its proofs, expiring. */
export const authToken = obj({
  v: z.literal(1), iss: key, aud: key, att: z.array(obj({ with: z.string().min(1), can: z.string().min(1), nb: z.record(z.string(), json).optional() })).min(1), exp: z.number(), nbf: z.number().optional(), nnc: z.string().min(1),
  prf: z.array(z.string()).optional(), sig: z.string(),
});
/** egress.entry (ADR 0047): one outbound request, as the wrapped fetch logs it. A host, never a path, query or body. */
export const egressEntry = obj({
  at: z.number(), app: z.string(), caller: obj({ kind: callerKind, id: z.string() }), host: z.string(), method: z.string(), out: z.int().min(0), in: z.int().min(0), status: z.int().optional(), allowed: z.boolean(), via: z.string().optional(), why: z.string().optional(),
});

/** action.native-args (ADR 0083): the `{native, args}` step of the 2.8 native ops. Registered by name in packages/native/registry.ts (R83); the web answers an unsupported one with a typed error. */
const peer = z.string().min(1);
const ice = obj({ urls: z.union([z.string(), z.array(z.string())]), username: z.string().optional(), credential: z.string().optional() });
export const nativeArgs = z.discriminatedUnion("native", [
  obj({ native: z.literal("webrtc.call"), args: obj({ room: z.string().min(1), peers: z.array(peer).max(3).optional(), video: z.boolean().optional(), audio: z.boolean().optional(), ice: z.array(ice).optional(), end: z.boolean().optional() }) }),
  obj({ native: z.literal("media.render"), args: obj({ src: z.string(), to: z.enum(["mp4", "m4a", "wav", "webm"]), width: z.number().int().min(1).optional(), height: z.number().int().min(1).optional(), kbps: z.number().int().min(1).optional(), into: z.string().optional() }) }),
  obj({ native: z.literal("media.trim"), args: obj({ src: z.string(), from: z.number().min(0), to: z.number().min(0), into: z.string().optional() }) }),
  obj({ native: z.literal("audio.spatial"), args: obj({ source: z.string(), pan: z.number().min(-1).max(1).optional(), position: z.tuple([z.number(), z.number(), z.number()]).optional(), gain: z.number().min(0).max(1).optional(), refDistance: z.number().min(0).optional() }) }),
  obj({ native: z.literal("video.seek"), args: obj({ player: z.string(), to: z.number().min(0) }) }),
  obj({ native: z.literal("haptic"), args: obj({ kind: z.enum(["light", "medium", "heavy", "success", "warning", "error", "select"]).optional(), pattern: z.array(z.number().min(0)).max(32).optional() }) }),
  obj({ native: z.literal("speak"), args: obj({ text: z.string().max(4000), lang: z.string().optional(), rate: z.number().min(0.1).max(4).optional(), pitch: z.number().min(0).max(2).optional() }) }),
]);
/** app.video-bind (ADR 0083): the state-bound props of a `Video` component. Each is a binding to the app's data; the player writes `position` and `playing` back and a `seek` change moves it. */
export const videoBind = obj({
  component: z.literal("Video"), src: z.union([z.string(), bound]), playing: bound.optional(), position: bound.optional(), seek: bound.optional(), duration: bound.optional(), muted: z.union([z.boolean(), bound]).optional(), loop: z.boolean().optional(),
  onEnd: z.unknown().optional().describe("an action"),
});
/** app.ar-physics (ADR 0083): the `physics` of an AR scene: which scene nodes are bodies and how they move; each body's last pose is kept per scene. */
export const arPhysics = obj({
  gravity: z.tuple([z.number(), z.number(), z.number()]).optional(),
  bodies: z.array(obj({ node: z.string(), type: z.enum(["static", "dynamic", "kinematic"]), shape: z.enum(["box", "sphere", "capsule", "plane"]).optional(), mass: z.number().min(0).optional(), restitution: z.number().min(0).max(1).optional(), friction: z.number().min(0).max(1).optional(), pose: obj({ position: z.tuple([z.number(), z.number(), z.number()]), rotation: z.tuple([z.number(), z.number(), z.number()]).optional() }).optional() })),
  persist: z.boolean().optional(),
});
/** data.record-roles (ADR 0083): who may do what to one row of a shared table; checked on merge, a refused edit is kept as a conflict, never dropped. */
export const recordRoles = obj({
  app: z.string(), table: z.string(), row: z.string(), owner: z.string(),
  roles: z.record(z.string(), z.enum(["owner", "editor", "viewer"])), default: z.enum(["editor", "viewer", "none"]).optional(), at: z.number(),
});
/** action.relay-run (ADR 0083): an automation the relay or runner runs with no phone awake: a schedule or a webhook, then a run of one of the app's actions. */
export const relayRun = obj({
  id: z.string(), app: z.string(), action: z.string(), enabled: z.boolean().optional(),
  trigger: z.discriminatedUnion("kind", [obj({ kind: z.literal("schedule"), every: z.string().optional(), at: z.string().optional(), days: z.array(z.string()).optional(), tz: z.string().optional() }), obj({ kind: z.literal("webhook"), path: z.string().regex(/^[a-z0-9-]+$/), secret: z.boolean().optional() })]),
  args: z.record(z.string(), z.unknown()).optional(), mode: z.enum(["single", "restart", "queued", "parallel"]).optional(), last: obj({ at: z.number(), ok: z.boolean(), msg: z.string().optional() }).optional(),
});
