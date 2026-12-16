import type { Listing } from "./device";
import type { UtopiaPackage } from "../runtime/package";
export { STARTERS } from "./starters";
import { toolApps } from "../ai/toolhost";
import { withPresets, type Preset } from "../runtime/presets";
import { catalogDenied } from "../ai/toolload";

/** Phones ship every `apps/*.utopia.json` (and `games/`) in the binary, so the whole catalog works offline. */
declare const require: { context(dir: string, deep: boolean, re: RegExp): { keys(): string[]; (k: string): UtopiaPackage } };
const ctx = require.context("../../apps", false, /\.utopia\.json$/);
/** Retired apps (apps/retired, RT): out of the catalog and Discover, but still resolved by id so an app someone installed keeps opening with its data. */
const retiredCtx = require.context("../../apps/retired", false, /\.utopia\.json$/), retiredPresetCtx = require.context("../../apps/retired/presets", false, /\.preset\.json$/) as unknown as { keys(): string[]; (k: string): Preset };
export const retiredApp = (id: string): Listing | undefined => withPresets([...ctx.keys().map((k) => ctx(k)), ...retiredCtx.keys().map((k) => retiredCtx(k))], retiredPresetCtx.keys().map((k) => retiredPresetCtx(k))).find((p) => p.utopia.id === id);
/** Presets (apps/presets): an app that is another with changes, expanded here to the full app, so its id, file and signature are what they always were. */
const presetCtx = require.context("../../apps/presets", false, /\.preset\.json$/) as unknown as { keys(): string[]; (k: string): Preset };
const gameCtx = require.context("../../games", false, /\.utopia\.json$/); // games/ (ADR 0024): shipped the same way, filed under Games in Discover
const all: Listing[] = [...withPresets(ctx.keys().map((k) => ctx(k)), presetCtx.keys().map((k) => presetCtx(k))), ...gameCtx.keys().map((k) => gameCtx(k))].sort((a, b) => a.name.localeCompare(b.name));
/** Preset id → the base app it extends (apps/presets): what lets one app list its other ways to be used. */
export const PRESET_BASE: Record<string, string> = Object.fromEntries(presetCtx.keys().map((k) => [k.replace(/^.*\/|\.preset\.json$/g, ""), presetCtx(k).extends]));
export const catalog = async (): Promise<Listing[]> => { const off = await catalogDenied(); return [...all, ...toolApps()].filter((p) => !off.has(p.utopia.id)); }; // plus one app per built-in tool; minus any the publisher switched off
