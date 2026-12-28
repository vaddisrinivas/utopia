import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { v2to1 } from "@utopia/spec/src/v1to2";
import { withPresets, type Preset } from "@utopia/runtime/presets";
import curated from "../../packages/device/curated.json";

/** The catalog as files: apps/*.utopia.json and apps/presets/*.preset.json, so tools and tests see presets expanded (id, file name, package). */
export const presetFiles = (dir = "apps/presets"): { id: string; preset: Preset }[] =>
  !existsSync(dir) ? [] : readdirSync(dir, { withFileTypes: true }).filter((f) => f.name.endsWith(".preset.json")).map((f) => ({ id: f.name.replace(/\.preset\.json$/, ""), preset: JSON.parse(readFileSync(`${dir}/${f.name}`, "utf8")) as Preset })).sort((a, b) => (a.id < b.id ? -1 : 1));
export const fullFiles = (dir = "apps") => (existsSync(dir) ? readdirSync(dir) : []).filter((f) => f.endsWith(".utopia.json")).sort().map((f) => ({ id: f.replace(/\.utopia\.json$/, ""), pkg: JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as UtopiaPackage }));
/** The source folders that publish to their own branch (docs/decisions/0024-games-on-their-own-branch.md). */
export const KINDS = ["apps", "games"] as const;
export type Kind = (typeof KINDS)[number];
/** The kept apps (ADR 0187): what a test that walks "every app" walks. A check that is about all files (secrets, brand, licences, valid JSON) reads the folder itself. */
export const KEPT: ReadonlySet<string> = new Set(Object.keys(curated.ids));
/** The kept app files' names, or their paths with `apps/` in front. */
export const keptFiles = (at = ""): string[] => [...KEPT].sort().map((id) => `${at}${id}.utopia.json`);
/** Every app and game file, as `apps/<id>.utopia.json` and `games/<id>.utopia.json`: what a check over "the catalog" walks. */
export const appFiles = (): string[] => KINDS.flatMap((k) => fullFiles(k).map((f) => `${k}/${f.id}.utopia.json`));
/** Every app and game as spec 2 files, sorted by id: the full files and the presets, expanded. */
export const catalogV2 = (kinds: readonly Kind[] = KINDS): UtopiaPackage[] =>
  kinds.flatMap((dir) => withPresets(fullFiles(dir).map((f) => f.pkg), presetFiles(`${dir}/presets`).map((p) => p.preset))).sort((a, b) => (a.utopia.id < b.utopia.id ? -1 : 1));
/** A spec 2 file as the runtime holds it (what parsePackage returns, without the check). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const compile = (v2: unknown): UtopiaPackage & any => v2to1(v2 as Record<string, unknown>) as unknown as UtopiaPackage;
/** The same apps compiled, for tools and tests that read lists, actions and so on. */
export const catalogApps = (kinds: readonly Kind[] = KINDS): UtopiaPackage[] => catalogV2(kinds).map(compile);
/** The id itself, or with -2, -3 … when an app already has it. */
export const freeId = (id: string, taken: (id: string) => boolean): string => { let n = 1, at = id; while (taken(at)) at = `${id}-${++n}`; return at; };
/** The kept apps, compiled. */
export const keptApps = (): UtopiaPackage[] => catalogV2().filter((p) => KEPT.has(p.utopia.id)).map(compile);
