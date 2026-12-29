import { nm, said } from "../strings/localize";
// What a system app module (src/shell/sys/<id>.ts) provides, and the helpers they share.
import { Platform } from "react-native";
import type { JsonObject } from "@utopia/a2ui";
import { library } from "@utopia/device/device";
import { installed, resolveIcon } from "@utopia/device/home";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { pref } from "../commands";
import { strings } from "../strings";
import { clone } from "@utopia/util/json";
import { parseNumber } from "@utopia/util/decimal";
import { UserError } from "@utopia/util/say";
export { lazyApp, type Lazy, type SysPkg } from "./lazyApp";

export type Args = Record<string, unknown>;
/**
 * `app`: its package (apps/system/<id>.utopia.json). `state`: what it sees at /$sys/<id>; a part that can be absent is a
 * list of 0 or 1, so a template shows it or not. `ops`: what {"native": "sys.<id>.<op>"} runs; a throw's message is
 * toasted. `warm`: async reads done once on open, before /$sys is read again. `reset`: forget a visit's screen state (a picked
 * file, a pending confirm), on entering and on leaving, so nothing of the last visit shows.
 */
/** A route's params (`/history?id=…`), passed to `state`, `ops` and `warm` of a system app that is a whole screen. */
export type Params = Record<string, string>;
export type Sys = { app: unknown; load?: () => Promise<void>; ready?: () => boolean; state?: (p?: Params) => unknown; ops?: Record<string, (a: Args, p?: Params) => unknown>; warm?: (p?: Params) => Promise<void> | undefined | void; reset?: (p?: Params) => void; mount?: (p?: Params) => JsonObject; run?: (name: string, a: Args, p?: Params) => unknown };
// `mount` and `run`: a system app on the capability registry (../capabilities.ts) reads all of /$sys from its declared providers and runs `sys.<capability>` natives through it.

/** Installed apps, as pickers list them. */
export const apps = () => installed().map((a) => ({ id: a.utopia.id, name: nm(a), icon: a.utopia.icon ?? "" }));
/** What every system app sees at /$sys besides its own part: the platform, installed apps, and Utopia's words in the current language at /$sys/t/<key>. */
export const common = (): JsonObject => ({ os: Platform.OS, apps: apps(), t: strings() });
/** The package with its first screen's starting data over `data`: fields that open on what is saved (read each time it opens). */
export const seeded = (app: unknown, data: JsonObject) => {
  const p = clone(app) as { messages: { createSurface?: { dataModel?: JsonObject } }[] }, s = p.messages[0].createSurface!;
  return (s.dataModel = { ...s.dataModel, ...data }), p;
};

/** A row of choices where one is chosen: each is a list of 0 or 1 under `on` or `off`, so the app draws the chosen one as primary. */
export const pills = (what: string, keys: readonly string[], now: string, label: (k: string) => string) =>
  keys.map((id) => { const p = [{ what, id, label: label(id) }]; return id === now ? { on: p, off: [] } : { on: [], off: p }; });
/** A choice read as the app loads (so no flash) saves and reloads (a page reload on the web); the same one again does nothing. */
export const choose = (key: string, v: string, now: string | null, why: string) => v !== now && pref(key, v, why); // the same as the assistant's set_… commands

/** An app's icon as the home screen draws it (its own look if you changed it), for an Avatar: `icon` emoji or `glyph`, `color`, `url`. */
export const tile = (a: UtopiaPackage) => { const l = resolveIcon(a); return { icon: l.emoji ?? "", glyph: l.glyph ?? "", color: l.color ?? "", url: l.image ?? "" }; };

/** A list of 0 or 1: a template shows `x` when `on`, else nothing. */
export const one = <T = object>(on: unknown, x: T = {} as T) => (on ? [x] : []);
/** The names of a list by id, told apart where two are the same: "Till (1)", "Till (2)", always in the same order. */
export function apart(l: { id: string; name: string }[]) {
  const byName = Map.groupBy(l, (x) => x.name);
  return new Map(l.map((x) => { const all = byName.get(x.name)!; return [x.id, all.length > 1 ? `${x.name} (${all.map((y) => y.id).sort().indexOf(x.id) + 1})` : x.name]; }));
}
/** A typed limit: undefined when left empty (no limit); anything that isn't a number from 0 up is refused, never read as "no limit". */
export const limit = (v: unknown) => { const t = String(v ?? "").trim(), n = parseNumber(t, { money: true }); if (t && (n === null || n < 0)) throw new UserError("Enter a number"); return t ? n! : undefined; };
/** The first line of a failure as the banner list an op returns (`[]` when it worked). */
export const banner = (e: unknown) => [{ msg: (e as Error).message.split("\n")[0] }];
/** A failure as an op's one-line answer (the screen shows ✗ lines red). */
export const fail = (e: unknown) => `✗ ${said(e, false)}`;
/** Runs an op that answers in words: a throw becomes its ✗ line. */
export const safe = <A extends unknown[]>(f: (...a: A) => unknown) => async (...a: A) => { try { return await f(...a); } catch (e) { return fail(e); } };
