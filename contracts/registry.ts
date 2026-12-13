// The one registry of Utopia's contracts. Every surface another program, device or release depends on is one entry here: id, semver version, owner file,
// schema, compatibility rule, deprecation window, migration path and goldens. `npm run contracts:update` generates everything else from it
// (contracts/index.json, docs/contracts/, src/utopia/contracts.gen.ts); `npm run contracts:check` fails CI when anything drifts. Policy: docs/maintainer/contracts.md.
import { readFileSync } from "node:fs";
import { z } from "zod";
import * as s from "./schemas";
import { boardGame } from "../games/board/schema";
import { stackGame } from "../games/stack/schema";
import { buildKit } from "../games/build/schema";
import { moveRoutine } from "../games/move/schema";
import { tapGame } from "../games/tap/schema";
import { liveMessage } from "../src/utopia/live";
import { bundleV2 } from "../packages/spec/src/validate";

type Surface = "app" | "data" | "tool" | "action" | "build" | "game";
export type Contract = {
  /** `<surface>.<name>`; never reused */
  id: string; surface: Surface; title: string;
  /** semver of the contract: a major for anything that breaks an existing valid document, a minor for anything added */
  version: string;
  /** the file that defines or enforces it */
  owner: string;
  /** JSON Schema (draft-07 or 2020-12), generated from zod or read from a schema file */
  schema: object;
  /** the zod shape the schema was generated from (none for a schema kept in a file) */
  zod?: z.ZodType;
  /** what the owner file's own text says about the format, for the docs page */
  about: string;
  /** earlier majors that still have to read: `from` major → the test that proves nothing is lost moving forward */
  migrations: { from: number; test: string }[];
  /** where it is written to or read from, for the docs page */
  carries: string;
  /** an array contract's items are validated one by one by `golden` files that hold a list */
  goldens: "list" | "document";
  /** a directory of real documents (its own `*.utopia.json` files, not subfolders: the shell's system apps use native ops the schema does not cover) that must validate against the schema across minor versions: when the structural diff cannot prove a reshaped schema still accepts the old one (a regenerated anyOf), these are the proof */
  witness?: string;
};

const z7 = (t: z.ZodType) => z.toJSONSchema(t, { target: "draft-7", io: "input", unrepresentable: "any" });
const file = (p: string) => JSON.parse(readFileSync(p, "utf8")) as object;

/** The compatibility rule and deprecation window of each surface (the entry shows its surface's). */
const POLICY: Record<Surface, { minor: string; major: string; deprecation: string }> = {
  app: {
    minor: "Add an optional field, op, component, permission or capability; widen what a field accepts. An older Utopia still opens the app (`needs`/`wants` name what it lacks).",
    major: "Remove or rename a field, op or component; narrow a type; make an optional field required; change what an existing op means. Needs a migration that keeps every installed app and its data.",
    deprecation: "A deprecated field keeps working for at least 2 minor releases and 6 months, flagged by lint() the whole time; it is removed only with a major version.",
  },
  data: {
    minor: "Add an optional field or table that a reader may ignore. Never change the meaning of an existing one.",
    major: "Anything an existing reader would misread or lose. The old format stays readable forever (local data always migrates forward without loss); a sync format may refuse the other side with `Newer`.",
    deprecation: "A format is never removed from the reader: the writer moves on, the reader keeps the migration. Sync between builds that differ by a major is refused with a message, never merged wrong.",
  },
  tool: {
    minor: "Add an optional input, output field, capability or message. A tool that doesn't know it ignores it.",
    major: "Remove or retype an input or output, change the signing or index layout, change a message's meaning.",
    deprecation: "2 minor releases. The signed index carries the minimum app version (`toolpack-compat.json`), so an old app is told to update rather than run a tool it cannot.",
  },
  action: {
    minor: "Add an optional argument, field, tool or trigger.",
    major: "Remove or retype an argument or field; rename an action, tool or link path; change what a run does.",
    deprecation: "2 minor releases; a removed name answers with a message that says what replaced it.",
  },
  game: {
    minor: "Add an optional field, move kind, scoring rule or theme key. An older engine ignores what it does not know and still plays the game (the engine's manifest names what it lacks).",
    major: "Remove or rename a field; narrow a type; change what an existing rule means (so a game plays differently). Needs a migration that keeps every saved game and room playable.",
    deprecation: "2 minor releases. A game in a room carries its own copy of the file, so a running game never changes under its players.",
  },
  build: {
    minor: "Add an optional key, plugin or output file.",
    major: "Rename or remove a key, output or file name that a fork, a store listing or a release script reads.",
    deprecation: "1 minor release; `brand:check` and `contracts:check` name the old key.",
  },
};

type In = Omit<Contract, "migrations" | "goldens" | "schema"> & Partial<Pick<Contract, "migrations" | "goldens" | "schema">>;
const def = (c: In): Contract => ({ migrations: [], goldens: "document", ...c, schema: c.schema ?? z7(c.zod!) });

export const CONTRACTS: Contract[] = [
  // ---- apps
  def({ id: "app.file", surface: "app", title: "App file (.utopia.json)", witness: "apps", version: JSON.parse(readFileSync("packages/spec/package.json", "utf8")).version, owner: "packages/spec/src/format.ts", schema: bundleV2(), migrations: [{ from: 1, test: "test/v1to2.test.ts" }], carries: "apps/*.utopia.json, the catalog, share and install, backups", about: "Spec 2 (ADR 0037): an A2UI screen file plus a `utopia` block in parts (data, actions, functions, tools, triggers, permissions, theme, capabilities). Its JSON Schema is packages/spec/v2/app.schema.json with its parts, bundled here (the shared definitions are generated by scripts/language.mts from packages/spec/language.yaml). Spec 1 files are refused: get the app again from Discover." }),
  def({ id: "app.pack", surface: "app", title: "App pack (packs/<id>.pack.json)", version: "1.0.0", owner: "src/utopia/pack.ts", zod: s.pack, carries: "packs/*.pack.json", about: "Several apps got at once, filed in one folder, with Workflows rules that arrive switched off. A pack grants nothing." }),
  def({ id: "app.preset", surface: "app", title: "App preset (apps/presets/<id>.preset.json)", version: "1.0.0", owner: "src/utopia/presets.ts", zod: s.preset, carries: "apps/presets/*.preset.json, \"Other ways to use this\", Start from a template, Forge variants", about: "A variant of another app kept as data: the app it extends, text swaps, and a JSON-Patch-like list. Lossless: applying it to the original gives the variant, and the original is never changed." }),
  def({ id: "app.session", surface: "app", title: "Session block (resumable sessions)", version: "1.0.0", owner: "src/utopia/session.ts", zod: s.sessionDef, carries: "the `session` definition of an app: phases, rounds, players, list names", about: "The state of a session is never stored: it is a pure fold of the moves in one total order, so every device with the same rows shows the same state, and replaying from the seed gives it again. A move that does not fit is listed as rejected with its reason, never dropped." }),
  def({ id: "app.scene3d", surface: "app", title: "Scene3D props (3D as data)", version: "1.1.0", owner: "src/utopia/scene3d.ts", zod: s.scene3d, carries: "the `Scene3D` component of an app file; lanes for AR, VR, games and 3D in other components build on it", about: "Nodes (box, sphere, plane, cylinder, text, extrude, model, group), a camera, lights, an environment and materials chosen from presets, all plain JSON and all bindable to the app's data. No shaders and no scripts; a model is glTF from the app or a declared host, 25 MB at most. 1.1.0 adds `vr` and `viewInRoom` on the scene and `usdz` on a model node (optional; an older Utopia ignores them). A newer Utopia may add a node kind, light kind or preset; an older one drops what it does not know." }),
  def({ id: "app.game", surface: "app", title: "Game block (the Game component's `game`)", version: "1.0.0", owner: "src/utopia/gameDef.ts", zod: s.gameBlock, carries: "the `game` prop of a Game component in games/*.utopia.json and any app", about: "A whole game as data: world, entities (sprite, body, values, tags), templates, levels, input bindings, rules (every, on collide or input, when) and sounds. Rules are the app language's expressions with an allowlist of pure functions (GAME_FUNCTIONS); there is no code, script or eval, and gameProblems() names each mistake and its fix. 2D physics is planck.js." }),
  def({ id: "app.web-game", surface: "app", title: "Web game entry (games/<id>/entry.json)", version: "1.0.0", owner: "src/games/entry.ts", zod: s.webGame, carries: "games/<id>/entry.json, the games index's entries, \"Add a game\"", about: "A real web game (three.js, Phaser, PixiJS…) described by its source repository, the exact 40-hex commit and a permissive SPDX licence (MIT, BSD, Apache-2.0, ISC, Zlib, CC0, CC-BY), a credit line, its entry page and every file with its SHA-256 and size (64 MB at most in all). It runs sealed in a sandboxed frame that reaches only the declared `hosts` and gets xr, motion or fullscreen only when `needs` says so and the person agrees; its only way out is a small bridge for one save, scores and rooms. A file that does not match its hash is refused. An older Utopia ignores a field it does not know." }),
  // ---- games (ADR 0028: an engine is code, a game is one JSON file)
  def({ id: "game.live", surface: "game", title: "Live play messages (controllers and the screen)", version: "1.0.0", owner: "src/utopia/live.ts", zod: liveMessage, carries: "every message on a live-play data channel (ADR 0032): from a controller to the screen (btn, tap, pick, tilt, motion, hr, say, ping) and back (layout, players, tell, bye, pong); the shape a watch companion sends through its phone", about: "One JSON object under 8 KB, `v: 1`, a kind `k`. A controller's messages carry `ms`, its own clock in milliseconds, and may carry `src: \"watch\"`. `layout` says what a controller shows (d-pad, up to six buttons, a tap zone, a pick area of tiles with positions, tilt, motion, heart rate); the screen drops input the layout didn't ask for. Heart rate is `{ k: \"hr\", bpm }` from Web Bluetooth's Heart Rate service (0x180D) or a watch. A newer minor adds a kind or field; an older reader drops what it doesn't know. The introduction (offer and answer, sealed with a key from the pairing code) goes through the relay's /signal mailbox and is not part of this contract." }),
  def({ id: "game.stack", surface: "game", title: "Stack game file (games/stack/games/<id>.stack.json)", version: "1.0.0", owner: "games/stack/schema.ts", zod: stackGame, carries: "the game file the Stack engine reads: games/stack/games/*.stack.json, a game pasted into the engine", about: "A falling-block puzzle as data: board size, piece shapes and colours, bag or random pieces, preview, hold, ghost, speed curve, scoring, clearing (full rows, or gems of one colour in a line), an optional goal (a sprint or a timed run), an optional versus table (rows cleared send rubble to the other player in a room), a theme and how-to text. No code, no expressions. stackGameProblems() names each mistake a schema cannot, and games/stack/skill.md teaches an author or the AI to write one." }),
  def({ id: "game.build", surface: "game", title: "Build kit file (games/build/games/<id>.build.json)", version: "1.0.0", owner: "games/build/schema.ts", zod: buildKit, carries: "the kit the Build engine reads: games/build/games/*.build.json, a kit pasted into the engine", about: "A brick-building kit as data: a baseplate (optionally with holes such as a river), brick shapes by name, a colour palette with glass and glow materials, named zones, a challenge (counts, height, a link between zones, and an optional load test), a starting build, a theme and how-to text. Builds are shared in a room as per-player adds and deletes, so nothing is lost. No code, no expressions. buildKitProblems() names each mistake a schema cannot, and games/build/skill.md teaches an author or the AI to write one." }),
  def({ id: "game.move", surface: "game", title: "Move routine file (games/move/games/<id>.move.json)", version: "1.0.0", owner: "games/move/schema.ts", zod: moveRoutine, carries: "the routine the Move engine reads: games/move/games/*.move.json, a routine pasted into the engine", about: "A rhythm-workout routine as data: a tempo, lanes (where targets arrive, for the left or right hand), sections that lay targets and duck bars on the beat, scoring windows, three difficulty levels, an effort estimate, a synthesised backing track and how-to text. Plays on the phone screen (2D), in 3D, in VR with the controllers as fists, and in AR as a workout placed in your room. No code, no expressions. moveRoutineProblems() names each mistake a schema cannot, and games/move/skill.md teaches an author or the AI to write one." }),
  def({ id: "game.tap", surface: "game", title: "Tap game file (games/tap/games/<id>.tap.json)", version: "1.0.0", owner: "games/tap/schema.ts", zod: tapGame, carries: "the game file the Tap engine reads: games/tap/games/*.tap.json, a game pasted into the engine, a challenge link's game", about: "A one-touch game as data: a mechanic (stack, beat, flap, helix, lanes, gate, swing, drop) with its numbers, the input (tap, hold, or a tap per lane), lives, a speed-up curve, scoring with combos, generated sound (a voice and a scale), light and dark colours and the how-to text. The same file plays in 2D, in 3D and in AR or VR. No code, no expressions. tapGameProblems() names each mistake a schema cannot, and games/tap/skill.md teaches an author or the AI to write one." }),
  def({ id: "game.board", surface: "game", title: "Board game file (games/board/games/<id>.board.json)", version: "1.1.0", owner: "games/board/schema.ts", zod: boardGame, carries: "the game file the Board engine reads: games/board/games/*.board.json, a game pasted into the engine, the copy of the file a room carries", about: "A turn-based board game as data. Two kinds of file: a territory game (below) or, from 1.1.0, a classic game (`rules.module` names a small reviewed rule module in the engine: chess, draughts, reversi, mnk, ultimate, go, mancala, boxes, morris; with its options, plus look, text and theme; the engine, not the file, holds the move rules, so the schema never becomes a programming language). A territory game: board (hex or square), one kind of piece with levels, setup, turn count, moves (plant, raise), rays of influence, scoring (control, pieces, levels), win tiebreaks, how-to text and a light and dark theme. No code, no expressions. boardGameProblems() names each mistake a schema cannot, and games/board/skill.md teaches an author or the AI to write one." }),
  // ---- data
  def({ id: "data.sync.snapshot", surface: "data", title: "Sync content (TinyBase CRDT wire)", version: "3.0.0", owner: "src/utopia/crdt.ts", zod: s.syncSnapshot, carries: "what `wire` hands another device, inside the sealed ut* blob; old snapshots with no `crdt` are filled in", about: "`v` 3 (C1): conflict records carry both versions and their resolution, and devices name themselves. `v` 2 added floors and conflict history. A reader refuses a higher `v` with `Newer` (no data is merged wrong); a lower one, or none, is read. The sealed blob formats (ut2, ut3, ut4) are covered by N2's corpus (test/corpus.test.ts).", migrations: [{ from: 1, test: "test/contracts.conformance.test.ts" }, { from: 2, test: "test/contracts.conformance.test.ts" }] }),
  def({ id: "data.backup", surface: "data", title: "Backup file", version: "1.0.0", owner: "src/utopia/backup.ts", zod: s.backup, carries: "Settings › Storage export and import, scheduled backups", about: "Everything on the device in one file. Never the sync code or History. Older files have no folders, locks or vault: they still import. The sealed form (`k`, `sealed`) opens only with the sync code." }),
  def({ id: "data.backup.sealed", surface: "data", title: "Sealed backup file", version: "1.0.0", owner: "src/utopia/backup.ts", zod: s.backupSealed, carries: "the same backup with its content sealed by the sync key", about: "Same file, content in `sealed`. Importing with another sync code is refused with a message; nothing is changed." }),
  def({ id: "data.conflict", surface: "data", title: "Conflict record", version: "1.1.0", owner: "src/utopia/crdt.ts", zod: s.conflict, carries: "table `k` of the sync store; the list in Settings › Sync status", about: "An edit this device made that a merge overwrote: where, what it had, when. One immutable row each, so every device lists the same history; both versions are kept (`keep`, `other`) with where they live and how it was settled (`done`); resolved by a person or the assistant, never dropped silently. Rows an older build wrote have only app, path, other and at: they can only be dismissed." }),
  def({ id: "data.trash", surface: "data", title: "Removed app (trash)", version: "1.0.0", owner: "src/utopia/device.ts", zod: s.trashed, carries: "utopia:trash in the local store: an app removed from this device, kept 30 days with its data and history", about: "Restoring puts the app, its data, its history and its grant back. Emptying the trash is the only way it goes sooner." }),
  def({ id: "data.sync-diag", surface: "data", title: "Sync status facts", version: "1.0.0", owner: "src/utopia/syncStatus.ts", zod: s.syncDiag, carries: "utopia:syncDiag; Settings › Sync status and Diagnostics", about: "When sync last worked, the last failure said plainly, when an edit was held for a clock, whether the relay can be reached, the route. No codes, addresses or data." }),
  def({ id: "data.share-link", surface: "data", title: "Shared-space link", version: "1.0.0", owner: "src/utopia/shared.ts", zod: s.shareLink, carries: "`utopia-share:` + this JSON, in a QR or a copied link", about: "relay, code, app and the owner's public key. The code reads the data, so it goes only to people you share with; becoming an editor takes the owner adding you." }),
  def({ id: "data.share-members", surface: "data", title: "Shared-space roster", version: "1.0.0", owner: "src/utopia/shared.ts", zod: s.shareMembers, carries: "the `members` of a shared space's slice", about: "Member id → role (owner, editor, viewer), public key, name. A role's powers are `ACTS` in shared.ts." }),
  // ---- tools
  def({ id: "tool.pack-index", surface: "tool", title: "Tool pack index (toolpack/index.json)", version: "1.0.0", owner: "src/utopia/toolload.ts", zod: s.toolIndex, carries: "<site>/toolpack/index.json, signed by the publisher", about: "Signed index of tool families: file, sha256, size, tool ids. The app verifies the signature against the key it shipped with, then each script's hash; an older index than one already seen is refused." }),
  def({ id: "tool.compat", surface: "tool", title: "Tool pack compatibility (toolpack-compat.json)", version: "1.0.0", owner: ".github/workflows/release.yml", zod: s.toolpackCompat, carries: "a release's toolpack-compat.json", about: "Which app versions may load the tool pack a release ships with, and the pack's commit and index hash." }),
  def({ id: "tool.result", surface: "tool", title: "Tool result", version: "1.0.0", owner: "src/utopia/toolhost.ts", zod: s.toolResult, carries: "what runTool resolves to; the host protocol's reply", about: "text, files (name, mime, size, uri) and ok. Limits: TOOL_LIMITS (time, bytes read and written, text)." }),
  def({ id: "tool.info", surface: "tool", title: "Tool catalog entry", version: "1.0.0", owner: "src/utopia/toolhost.ts", zod: s.toolInfo, carries: "ToolHost.info(): the offline catalog the assistant reads", about: "A tool's id, name, summary and inputs. N7's capability manifest extends it when that lane lands." }),
  def({ id: "tool.manifest", surface: "tool", title: "Plugin capability manifest", version: "1.0.0", owner: "src/utopia/capabilities.ts", zod: s.toolManifest, carries: "a tool pack or extension's manifest", about: "id, version and the capability ids a plugin uses. A call is checked against the manifest, the permission, the admin policy and the person's agreement; a newer manifest that lists more stays off until they agree again." }),
  // ---- actions
  def({ id: "action.runlink", surface: "action", title: "Run link", version: "1.0.0", owner: "src/utopia/runlink.ts", zod: s.runLink, carries: "<scheme>://run/<app>/<action>?<event> (scheme from brand.json); shortcuts, widgets, NFC, QR", about: "Names exactly an app and an action; the query is the action's $event. Off until the app's Links switch is on and the action was agreed to once." }),
  def({ id: "action.mcp-tool", surface: "action", title: "MCP tool", version: "1.0.0", owner: "packages/runner/mcp.ts", zod: s.mcpTool, carries: "tools/list of the MCP server: list_apps, read_app, publish, and <app>.<action>", about: "name, description and a JSON Schema for the arguments. An app's action is `<app>.<action>`." }),
  def({ id: "action.flow", surface: "action", title: "Workflow rule", version: "1.0.0", owner: "packages/runner/flows.ts", zod: s.flow, carries: "Workflows rules, packs, the runner and the relay's webhook drain", about: "A rule: when/on/then, trigger/action or steps. Only `id` is required; the engine ignores what it does not know." }),
  def({ id: "action.pipeline-run", surface: "action", title: "Pipeline run record", version: "1.0.0", owner: "packages/runner/pipeline.ts", zod: s.pipelineRun, carries: "pipeline history in the runner; resume, cancel and idempotent sends read it", about: "One run: input, status, the step reached, each step's output, what was already sent (so a resume never sends twice), progress and error." }),
  // ---- builds
  def({ id: "build.eval-scorecard", surface: "build", title: "App-generation eval scorecard", version: "1.0.0", owner: "src/utopia/appEval.ts", zod: s.scorecard, carries: "the scorecard scripts/eval-apps.mts writes", about: "A model's run over the eval prompts: per prompt the verdicts, coverage, calls, tokens and cost." }),
  def({ id: "build.brand", surface: "build", title: "Brand (brand.json)", version: "1.0.0", owner: "brand.json", zod: s.brand, carries: "brand.json, read by app.config.ts, scripts and the shell", about: "Who this build is. A fork changes this file only (docs/guide/fork.md)." }),
  def({ id: "build.app-json", surface: "build", title: "Expo config (app.json)", version: "1.0.0", owner: "app.json", zod: s.appJson, carries: "app.json: the version and the config plugins", about: "The version every artifact is named after, and the config plugins (plugins/*.js) the native projects are made with." }),
  def({ id: "build.release-artifacts", surface: "build", title: "Release artifact names", version: "1.0.0", owner: ".github/workflows/release.yml", zod: s.releaseArtifacts, goldens: "list", carries: "the files of a GitHub release", about: "<App>-<version>.apk, .aab, -mac.dmg, -toolpack.tar.gz, and sbom.json, toolpack-compat.json, SHA256SUMS(.sigstore.json). Stores, forks and the update check read these names." }),
];

export const policyOf = (c: Contract) => POLICY[c.surface];
