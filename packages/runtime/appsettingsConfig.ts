// The user's config (ADR 0065): ONE JSON document at `utopia:config`, described by a JSON Schema, versioned with ordered migrations (the app-data
// `$version` pattern), synced with the library (device.ts PREFS) and reached through the capabilities config.read / config.write (capabilities.ts).
// The old switches stay readable: localStorage `utopia:debug` and EXPO_PUBLIC_UTOPIA_DEBUG feed `debug`.
import { z } from "zod";

export const CONFIG_KEY = "utopia:config";
export const ConfigDoc = z.looseObject({ $version: z.number().int().min(0), debug: z.boolean(), lang: z.string().optional(), digits: z.string().optional(), calendar: z.string().optional(), look: z.string().optional(), ai: z.looseObject({ prompt: z.string().max(4000).optional(), skills: z.array(z.object({ name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).max(40), description: z.string().max(200).default(""), body: z.string().max(4000) })).max(8).optional() }).optional() });
/** The document's JSON Schema (for the AI, MCP and the settings page). */
export const configSchema = () => z.toJSONSchema(ConfigDoc) as Record<string, unknown>;
export type Config = z.infer<typeof ConfigDoc>;

type Doc = Record<string, unknown>;
/** migrations[n] takes a version-n document to n+1; add one to the end to change the shape, never edit one. */
export const MIGRATIONS: ((d: Doc) => Doc)[] = [
  (d) => ({ ...d, debug: typeof d.debug === "boolean" ? d.debug : false }), // 0 -> 1: the document starts with the debug flag
];
export const VERSION = MIGRATIONS.length;
const ls = () => globalThis.localStorage;
const stored = (): Doc => { try { const v = JSON.parse(ls()?.getItem(CONFIG_KEY) ?? "null"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
/** A document of any older version, brought to the current one. */
export function migrate(d: Doc): Doc {
  let out = d;
  for (let v = Number(d.$version) || 0; v < VERSION; v++) out = { ...MIGRATIONS[v](out), $version: v + 1 };
  return out;
}
/** The legacy switches: a debug build or the Debug switch on this device. */
const legacyDebug = () => process.env.EXPO_PUBLIC_UTOPIA_DEBUG === "1" || ls()?.getItem("utopia:debug") === "1";
/** The config now: what is saved, migrated, with the legacy debug switches counted as on. */
/** lang, digits and look keep their own keys too (the renderer and strings read those): the document and the keys say the same thing, whichever was written. */
const PAIRED = { lang: "utopia:lang", digits: "utopia:digits", calendar: "utopia:calendar", look: "utopia:look" } as const;
const listeners = new Set<() => void>();
/** Told after every config write (the language redraws when the AI or a sync changes it). */
export const onConfig = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));
export function getConfig(): Config {
  const d = migrate(stored());
  for (const [k, legacy] of Object.entries(PAIRED)) { const v = ls()?.getItem(legacy); if (v) d[k] = v; }
  return ConfigDoc.parse(legacyDebug() ? { ...d, debug: true } : d);
}
const at = (d: Doc, path: string[]): unknown => path.reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Doc)[k] : undefined), d);
/** The whole config, or the value at a dotted `key` (undefined when unset). */
export const readConfig = (key?: string): unknown => (key ? at(getConfig(), key.split(".")) : getConfig());
/** Sets the value at a dotted `key`. Throws (document unchanged) when the result isn't a valid config. */
export function writeConfig(key: string, value: unknown): Config {
  const next = structuredClone(getConfig()) as Doc, path = key.split("."), last = path.pop()!;
  let o = next;
  for (const k of path) o = (o[k] = o[k] && typeof o[k] === "object" ? o[k] : {}) as Doc;
  if (value === undefined) delete o[last]; else o[last] = value;
  const doc = ConfigDoc.parse(next);
  ls().setItem(CONFIG_KEY, JSON.stringify(doc));
  const pair = PAIRED[key as keyof typeof PAIRED];
  if (pair) { if (doc[key as "lang"]) ls().setItem(pair, String(doc[key as "lang"])); else ls().removeItem(pair); }
  listeners.forEach((f) => f());
  if (key === "debug") { if (doc.debug) ls().setItem("utopia:debug", "1"); else ls().removeItem("utopia:debug"); } // the explain popup's gate keeps working
  return doc;
}
