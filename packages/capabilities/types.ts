// A building block as one folder: packages/capabilities/<name>/manifest.ts says what it adds, and `npx tsx scripts/language.mts` writes every list that used to be edited by hand
// (docs/decisions/0025-capability-manifests.md). Pure data and checks: no React, so scripts, the build profile and the shell all read it.
import type { Targets } from "../../packages/spec/src/format";

type Obj = Record<string, unknown>;
export type Meta = { permissions?: string[]; hosts?: string[] };

export type ComponentSpec = {
  /** The reference text and the developer skill's line for it. */
  doc: string;
  /** The assistant's line for it (packages/ai/prompt.ts). */
  prompt: string;
  /** Keeps its place in the generated component list: after this component (default: the end). */
  after?: string;
  /** Drawn art, not chrome: the style check lets it carry size and colour keys. */
  canvas?: boolean;
  /** A screen that shows it needs this permission (neededPerms). */
  permission?: string;
  /** Props that hold the block's own data, not paths into the app's data: the path check skips them. */
  noRefs?: string[];
  /** What is wrong with one of its components, as sentences that say how to fix it (`at` is "surface s component c"). */
  check?: (def: Obj, ctx: { at: string; meta: Meta; suggest: (key: string, known: readonly string[]) => string }) => string[];
};

export type Capability = {
  /** The folder name. */
  name: string;
  /** Where it sits in the generated lists and the skill (lowest first; ties by name). */
  order?: number;
  components: Record<string, ComponentSpec>;
  /** The module (from the repo root) and export that hold its component renderers, `{ [component]: ComponentRenderer }`. Keep the module's start cheap and load the engine lazily inside it. */
  renderer?: { from: string; export: string };
  /** Permissions it adds: the consent screen's name for it and why, in words. */
  permissions?: Record<string, { name: string; why: string }>;
  /** Native ops it adds that need the person at the screen (a run without the app's screen refuses them). */
  screenNatives?: string[];
  /** The gate's extra check for its native ops: null allows. */
  gate?: (meta: Meta, kind: string, args: unknown) => string | null;
  /** Its entry in the build profile's natives (what a custom build can leave out). */
  build?: { key: string; plugins: string[]; stub?: string[]; perm?: string };
  /** The developer skill section: a markdown file in this folder. */
  skill?: string;
  /** Words in a request (a regular expression, case-insensitive) that bring this block's skill section in with the request, so the app comes out right first time (packages/ai/guide.ts). */
  when?: string;
  /** What it does where it can't run, in one plain line (shown on devices that aren't a target). */
  fallback: string;
  /** Where it works: `devices` it runs on, `input` it uses, `bestOn` it prefers. A function reads the component's own data (a game's input bindings). */
  targets: Targets | ((def: Obj) => Targets);
};

export const defineCapability = (c: Capability): Capability => c;
