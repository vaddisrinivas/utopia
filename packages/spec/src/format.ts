import type { ServerMessage } from "../../../src/a2ui";
import type { Connector } from "../../../src/utopia/connector";
import type { ComponentPack } from "../../../src/renderer/blocks";
import type { Contributes } from "../../../src/utopia/contributes";


/**
 * A Utopia package is one file: an A2UI v1.0 sample-shaped screen file (`name`, `description`, `messages`)
 * plus a `utopia` block that tells the local agent how to answer the app's events. Any A2UI renderer can show it.
 */
export type Op = Record<string, unknown>;
export type UtopiaMeta = {
  v: 1;
  id: string;
  icon?: string;
  color?: string;
  /** where Discover files it: one of CATEGORIES (read it with categoryOf, which reads a newer Utopia's category as "Other") */
  category?: string;
  /** content hash set by the publisher; an app source's index compares it to spot updates */
  rev?: string;
  /** what this app can't run without: a format level (a number, see LEVEL) or feature names ("component:Gauge", "native:nfc"; see CAPABILITIES). An older Utopia refuses it with one message naming what it lacks. */
  needs?: number | string[];
  /** feature names the app would like but works without: what's missing degrades (an unknown component draws a small "needs a newer Utopia" note, an unknown native fails with its message) */
  wants?: string[];
  /** words the app shows, by language then key: { "en": { "hi": "Hello" }, "de": { "hi": "Hallo" } }; read with ${t(key: 'hi')} in the device's language, English if it has none */
  strings?: Record<string, Record<string, string>>;
  permissions?: Permission[];
  /** event name → ops run by the local agent */
  actions?: Record<string, Op[]>;
  /** web hosts the app may GET from with {"native":"fetch"} (subdomains included), shown at install */
  hosts?: string[];
  /** outside services the app calls with {"native":"connector"}: one of your MCP servers by key ("mcp-notion") or its own (connector.ts), shown at install; each needs your account and your OK in Settings → Connections */
  connectors?: (string | Connector)[];
  /** component packs this app uses: a built-in pack's id ("layout") or its own pack inline (renderer/blocks.ts). New building blocks kept as data — a block is a template of built-in components, expanded before render. Grants nothing. */
  blocks?: (string | ComponentPack)[];
  /** top-level data keys other apps may read (only with the person's consent) */
  shares?: string[];
  /** "<app-id>/<key>" of other apps' shared data, mounted read-only at /$apps/<app-id>/<key> */
  uses?: string[];
  /** channel topics (channel.ts) this app reads besides its own: "food.meals", "food.*", "settings.theme"; asked for at install */
  reads?: string[];
  /** other apps' actions this app may call ("tasks.add"), or a setting it may change ("settings.theme"); its own topics need no ask */
  writes?: string[];
  /** topics whose messages this app hears: another app's events ("timer.done"), "command.<id>"; asked for at install */
  subscribes?: string[];
  /** data path → dynamic value, recomputed after every change */
  computed?: Record<string, unknown>;
  /** name → {params, body}: a macro callable like a built-in, `{"@call": name, args}`; the body reads its arguments at /$arg/<param> */
  functions?: Record<string, { params?: string[]; body: unknown }>;
  /** home-screen widget: up to 3 numbers from the app's data (pointers), `of` makes it a progress toward that number */
  widget?: { label: string; value: string; of?: string; unit?: string }[];
  /** what this app adds to the shell once installed and allowed: a Settings screen, a home card, a richer widget, shortcuts, shared types, Discover categories (contributes.ts) */
  contributes?: Contributes;
  /** top-level list key → its items' fields and their types (shapeOf reads an undeclared list from its first starting item) */
  lists?: Record<string, Shape>;
  /** list key → a shared type name (types.ts: task, event, contact, note, place), so its fields and accepts follow a common shape and any producer/consumer of that type interoperate without a private agreement */
  types?: Record<string, string>;
  /** list key → the field that takes a shared or sent thing's text, url, file and date (share sheet, workflows); a typed list inherits these from its type, so it needs its own only to override; without either they guess by field name */
  accepts?: Record<string, Accepts>;
  /** the shape of the saved data, a whole number: raised by an update that reshapes it (see migrations) */
  dataVersion?: number;
  /** version → data ops that turn the version before's saved data into this one's; each runs once per device, in order, on open */
  migrations?: Record<string, Op[]>;
  /** actions that run on their own, without the app's screen (schedule.ts) */
  schedule?: Schedule[];
};
export const CATEGORIES = ["Home", "Food", "Money", "Health", "Fitness", "Work", "Study", "Travel", "Family", "Hobbies", "Social", "Fun", "Tools"] as const;
export type Category = (typeof CATEGORIES)[number];
/** The app's category; none, or one this Utopia doesn't know yet, is "Other". */
export const categoryOf = (p: UtopiaPackage): Category | "Other" => (CATEGORIES as readonly unknown[]).includes(p.utopia.category) || (typeof p.utopia.category === "string" && (EXTRA_CATEGORIES.includes(p.utopia.category) || !!p.utopia.contributes?.categories?.includes?.(p.utopia.category))) ? (p.utopia.category as Category) : "Other";
/** Discover categories added by installed, allowed apps (`contributes.categories`), set by home.ts; read in place, never replaced. */
export const EXTRA_CATEGORIES: string[] = [];
export const FIELD_TYPES = ["text", "longtext", "number", "choice", "bool", "date", "image", "url"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export type Shape = Record<string, FieldType>;
/** What a list can take from outside; `accepts` names the field for each. */
export const ROLES = ["text", "url", "file", "date"] as const;
export type Accepts = Partial<Record<(typeof ROLES)[number], string>>;
export type UtopiaPackage = { name: string; description: string; messages: ServerMessage[]; utopia: UtopiaMeta };
/** One `schedule` entry: run an action every hour (at the minute of `at`), day, week (Mondays unless `days` says) or month (on the 1st), at "HH:MM" (default 00:00), on `days` only. */
type Schedule = { run: string; every?: Every; at?: string; days?: string[] };
export const EVERY = ["hour", "day", "week", "month"] as const;
export type Every = (typeof EVERY)[number];

export const CATALOG_ID = "https://utopia.dev/catalog/v1";
export const UTOPIA_COMPONENTS = ["Stat", "Chart", "Progress", "Board"] as const;
/** Library-backed elements (src/renderer/kit.tsx). */
export const KIT_COMPONENTS = ["Glyph", "Plot", "Calendar", "TimeGrid", "Heatmap", "QR", "Markdown", "Lottie", "Embed", "Media", "Video", "Map", "Gradient", "Glass", "Confetti", "Countdown", "Carousel", "Avatar", "Badge", "Ring", "RichText", "Sketch", "Svg", "Skia", "Rive", "VegaChart"] as const;
export const PERMISSIONS = ["ai", "share", "camera", "location", "notify", "web", "motion", "microphone", "contacts", "calendar", "biometrics", "files", "nfc", "flows", "sms", "health", "bluetooth", "serial", "background"] as const;
export type Permission = (typeof PERMISSIONS)[number];
export const OPS = ["set", "add", "remove", "patch", "toggle", "inc", "move", "reset", "go", "back", "if", "each", "toast", "ask", "native", "call", "script"] as const;
/** Every key the format allows: the `utopia` block's, then each op's own parameters. lint() flags any other (so AI repair fixes typos and the catalog gate refuses them) but install doesn't: an older Utopia must still open a newer app. A new field starts here. */
export const KEYS: Record<"utopia" | "schedule" | (typeof OPS)[number], readonly string[]> = {
  utopia: ["v", "id", "icon", "color", "category", "rev", "permissions", "actions", "hosts", "connectors", "blocks", "shares", "uses", "reads", "writes", "subscribes", "computed", "widget", "contributes", "lists", "types", "needs", "wants", "strings", "accepts", "dataVersion", "migrations", "schedule", "functions"],
  schedule: ["run", "every", "at", "days"],
  set: ["to"], add: ["item", "top"], remove: ["id", "all"], patch: ["id", "with"], toggle: [], inc: ["by"], move: ["id", "by"], reset: [],
  go: [], back: [], if: ["then", "else"], each: ["do"], toast: [], ask: ["into", "json"], native: ["args", "into"], call: ["args"], script: ["args", "into"],
};
/** The ops a migration may use: it only reshapes data, with no screen, device or AI. */
export const DATA_OPS: readonly string[] = ["set", "add", "remove", "patch", "toggle", "inc", "move", "reset", "if", "each"];
/** Where saved data keeps its dataVersion (none is 0): inside the data, so it travels with sync and backups; `$` like /$apps, so no app binds to it by accident. */
export const DATA_VERSION = "$version";
/** The old format level. `needs: <number>` above it still refuses an app; new features are asked for by name (CAPABILITIES) and never raise it. */
export const LEVEL = 1;
/** Hard limits, far above every app in apps/ (largest on 2026-12-07, after the flagship rebuilds: 198 KB file, 22 KB starting data, 44 actions, ops nested 8 deep). */
export const LIMITS = { fileKB: 512, dataKB: 200, actions: 200, depth: 8, scriptMs: 2000, scriptKB: 64, functions: 50 } as const;
/** A reminder's `repeat` (notify): day, week, month, year, or weekdays like ["mon","thu"] (→ [1, 4]). Anything else: undefined, so it fires once. */
export type Repeat = "day" | "week" | "month" | "year" | number[];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export function repeatOf(v: unknown): Repeat | undefined {
  if (typeof v === "string" && ["day", "week", "month", "year"].includes(v.toLowerCase())) return v.toLowerCase() as Repeat;
  const days = Array.isArray(v) ? v.map((d) => WEEKDAYS.indexOf(String(d).slice(0, 3).toLowerCase())) : [];
  return days.length && !days.includes(-1) ? [...new Set(days)].sort() : undefined;
}
/** Natives that need the person at the screen (a picker, a prompt, a sheet, another app opening): a run without the app's screen refuses them (schedules, headless.ts). */
export const SCREEN: readonly string[] = ["pickImage", "pickVideo", "pickContact", "pickFile", "scan", "dictate", "record", "unlock", "nfc", "smsCode", "share", "shareFile", "pdf", "print", "clipboard", "paste", "addEvent", "openUrl", "navigate", "settings", "call", "sms", "email", "awake", "brightness", "invite", "bleScan", "serialOpen"];
/** The first native in these ops, at any depth, that needs the screen. */
export const needsScreen = (ops: unknown): string | undefined => {
  let hit: string | undefined;
  JSON.stringify(ops, (_, v) => ((hit ??= isObj(v) && SCREEN.includes(v.native as string) ? String(v.native) : undefined), v));
  return hit;
};
export const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
/** A schedule entry as this Utopia runs it (weekdays as numbers, 0 = Sunday), or undefined when it can't read one (lint says why), so that one never runs. */
export function scheduleOf(s: unknown): { run: string; every: Every; h: number; m: number; days?: number[] } | undefined {
  if (!isObj(s) || typeof s.run !== "string") return undefined;
  const every = s.every ?? "day", t = HHMM.exec(String(s.at ?? "00:00")), days = Array.isArray(s.days) ? repeatOf(s.days) : undefined;
  if (!(EVERY as readonly unknown[]).includes(every) || !t) return undefined;
  if (every === "month") return { run: s.run, every, h: +t[1], m: +t[2] }; // on the 1st: days don't apply
  if (s.days !== undefined && !Array.isArray(days)) return undefined;
  return { run: s.run, every: every as Every, h: +t[1], m: +t[2], days: (days as number[] | undefined) ?? (every === "week" ? [1] : undefined) };
}
/** The schedule entries of an app that this Utopia can run. */
export const schedules = (p: UtopiaPackage) => (Array.isArray(p.utopia.schedule) ? p.utopia.schedule : []).flatMap((s) => scheduleOf(s) ?? []);
/** The ids of the connectors an app lists (built-in ids, and its own connectors' ids). */
export const connectorIds = (meta: Partial<UtopiaMeta>) => (Array.isArray(meta.connectors) ? meta.connectors : []).map((c) => (typeof c === "string" ? c : isObj(c) ? String(c.id) : "")).filter(Boolean);
/** What install shows for them: a built-in one's id, or an app's own one's name and host. */
export const connectorAsks = (meta: Partial<UtopiaMeta>) => (Array.isArray(meta.connectors) ? meta.connectors : []).map((c) => (typeof c === "string" ? c : isObj(c) ? `${String(c.name ?? c.id)}${typeof c.base === "string" && /^https?:\/\/[^/]+/.test(c.base) ? ` (${c.base.split("/")[2]})` : ""}` : ""));
export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export const kb = (v: unknown) => Math.ceil(JSON.stringify(v).length / 1024);
