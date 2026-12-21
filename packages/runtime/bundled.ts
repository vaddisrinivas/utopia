import type { Listing } from "./package";
import type { UtopiaPackage } from "@utopia/runtime/package";
export { loadStarters, startersNow } from "@utopia/runtime/startersLoad";
import { toolApps } from "@utopia/runtime/toolhost";
import { withPresets, type Preset } from "@utopia/runtime/presets";
import { catalogDenied } from "@utopia/runtime/toolload";

/** Phones ship every `apps/*.utopia.json` (and `games/`) in the binary, so the whole catalog works offline. PERF3: each context is `lazy`, so a file's module runs (and is parsed) when the catalog or an app is asked for, not at launch. */
type Ctx<T> = { keys(): string[]; (k: string): Promise<T | { default: T }> };
declare const require: { context(dir: string, deep: boolean, re: RegExp, mode: "lazy"): unknown };
const lazy = <T>(c: unknown) => c as Ctx<T>;
const ctx = lazy<UtopiaPackage>(require.context("../../apps", false, /\.utopia\.json$/, "lazy"));
const files = <T>(c: Ctx<T>): Promise<T[]> => Promise.all(c.keys().map(async (k) => { const m = await c(k); return "default" in (m as object) ? (m as { default: T }).default : (m as T); }));
/** Retired apps (apps/retired, RT): out of the catalog and Discover, but still resolved by id so an app someone installed keeps opening with its data. */
const retiredCtx = lazy<UtopiaPackage>(require.context("../../apps/retired", false, /\.utopia\.json$/, "lazy")), retiredPresetCtx = lazy<Preset>(require.context("../../apps/retired/presets", false, /\.preset\.json$/, "lazy"));
export const retiredApp = async (id: string): Promise<Listing | undefined> => withPresets([...(await files(ctx)), ...(await files(retiredCtx))], await files(retiredPresetCtx)).find((p) => p.utopia.id === id);
/** Presets (apps/presets): an app that is another with changes, expanded here to the full app, so its id, file and signature are what they always were. */
const presetCtx = lazy<Preset>(require.context("../../apps/presets", false, /\.preset\.json$/, "lazy"));
const gameCtx = lazy<Listing>(require.context("../../games", false, /\.utopia\.json$/, "lazy")); // games/ (ADR 0024): shipped the same way, filed under Games in Discover
let loaded: Promise<Listing[]> | undefined;
const all = () => (loaded ??= Promise.all([files(ctx), files(presetCtx), files(gameCtx)]).then(([apps, presets, games]) => {
  presetCtx.keys().forEach((k, i) => (PRESET_BASE[k.replace(/^.*\/|\.preset\.json$/g, "")] = presets[i].extends)); // keys() and files() are in the same order
  return [...withPresets(apps, presets), ...games].sort((x, y) => x.name.localeCompare(y.name));
}));
/** Preset id → the base app it extends (apps/presets): what lets one app list its other ways to be used. Filled when the catalog first loads (the presets are read then, not at launch). */
export const PRESET_BASE: Record<string, string> = {};
export const catalog = async (): Promise<Listing[]> => { const [off, list] = await Promise.all([catalogDenied(), all()]); return [...list, ...toolApps()].filter((p) => !off.has(p.utopia.id)); }; // plus one app per built-in tool; minus any the publisher switched off
