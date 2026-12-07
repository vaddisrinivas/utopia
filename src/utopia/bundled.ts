import type { Listing } from "./device";
import type { UtopiaPackage } from "./package";
export { STARTERS } from "./starters";
import { toolApps } from "./tools/app";

/** Phones ship every `apps/*.utopia.json` in the binary, so the whole catalog works offline. */
declare const require: { context(dir: string, deep: boolean, re: RegExp): { keys(): string[]; (k: string): UtopiaPackage } };
const ctx = require.context("../../apps", false, /\.utopia\.json$/);
const all: Listing[] = ctx.keys().map((k) => ctx(k)).sort((a, b) => a.name.localeCompare(b.name));
export const catalog = async (): Promise<Listing[]> => [...all, ...toolApps()]; // plus one app per built-in tool
