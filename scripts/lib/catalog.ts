import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { UtopiaPackage } from "../../src/utopia/package";
import { withPresets, type Preset } from "../../src/utopia/presets";

/** The catalog as files: apps/*.utopia.json and apps/presets/*.preset.json, so tools and tests see presets expanded (id, file name, package). */
export const presetFiles = (dir = "apps/presets"): { id: string; preset: Preset }[] =>
  !existsSync(dir) ? [] : readdirSync(dir, { withFileTypes: true }).filter((f) => f.name.endsWith(".preset.json")).map((f) => ({ id: f.name.replace(/\.preset\.json$/, ""), preset: JSON.parse(readFileSync(`${dir}/${f.name}`, "utf8")) as Preset })).sort((a, b) => (a.id < b.id ? -1 : 1));
export const fullFiles = (dir = "apps") => (existsSync(dir) ? readdirSync(dir) : []).filter((f) => f.endsWith(".utopia.json")).sort().map((f) => ({ id: f.replace(/\.utopia\.json$/, ""), pkg: JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as UtopiaPackage }));
/** The source folders that publish to their own branch (docs/decisions/0024-games-on-their-own-branch.md). */
export const KINDS = ["apps", "games"] as const;
export type Kind = (typeof KINDS)[number];
/** Every app and game file, as `apps/<id>.utopia.json` and `games/<id>.utopia.json`: what a check over "the catalog" walks. */
export const appFiles = (): string[] => KINDS.flatMap((k) => fullFiles(k).map((f) => `${k}/${f.id}.utopia.json`));
/** Every app and game, sorted by id: the full files and the presets, expanded. */
export const catalogApps = (kinds: readonly Kind[] = KINDS): UtopiaPackage[] =>
  kinds.flatMap((dir) => withPresets(fullFiles(dir).map((f) => f.pkg), presetFiles(`${dir}/presets`).map((p) => p.preset))).sort((a, b) => (a.utopia.id < b.utopia.id ? -1 : 1));
