import type { ServerMessage } from "@utopia/a2ui";
import type { Connector, Contributes, Model, SessionDef } from "./parts";
import type { ComponentPack } from "./blocks";
import { isObj } from "@utopia/util/obj";


/**
 * A Utopia package is one file: an A2UI v1.0 sample-shaped screen file (`name`, `description`, `messages`)
 * plus a `utopia` block that tells the local agent how to answer the app's events. Any A2UI renderer can show it.
 */
export type Op = Record<string, unknown>;
export const DEVICES = ["phone", "tablet", "desktop", "web", "headset", "watch", "tv", "car"] as const;
const INPUTS = ["touch", "keyboard", "gamepad", "tilt"] as const;
const ORIENTATIONS = ["any", "portrait", "landscape"] as const;
const SURFACES = ["screen", "glance", "template", "immersive", "headless"] as const, TRANSPORTS = ["eventual", "turn", "realtime", "nearby"] as const; // ADR 0042, 0045: declared now, read by the shell later
type Surface = (typeof SURFACES)[number];
export type Transport = (typeof TRANSPORTS)[number];
export type Device = (typeof DEVICES)[number];
export type Input = (typeof INPUTS)[number];
export type Targets = { devices?: Device[]; input?: Input[]; orientation?: (typeof ORIENTATIONS)[number]; bestOn?: Device[]; surfaces?: Surface[]; transport?: Transport; notOn?: Partial<Record<Device, string>> };
/** What is wrong with an app's `targets`, as sentences that say the fix. */
export function targetProblems(t: unknown): string[] {
  if (!t || typeof t !== "object" || Array.isArray(t)) return ['targets must be an object like {"devices": ["phone"], "input": ["tilt"], "orientation": "portrait", "bestOn": ["phone"]}'];
  const o = t as Record<string, unknown>, out: string[] = [];
  for (const [k, known] of [["devices", DEVICES], ["input", INPUTS], ["bestOn", DEVICES], ["surfaces", SURFACES]] as const) {
    if (o[k] === undefined) continue;
    if (!Array.isArray(o[k])) out.push(`targets.${k} must be a list of ${known.join(", ")}`);
    else for (const v of o[k] as unknown[]) (known as readonly unknown[]).includes(v) || out.push(`targets.${k}: "${String(v)}" must be one of ${known.join(", ")}`);
  }
  if (o.orientation !== undefined && !(ORIENTATIONS as readonly unknown[]).includes(o.orientation)) out.push(`targets.orientation must be one of ${ORIENTATIONS.join(", ")}`);
  if (o.transport !== undefined && !(TRANSPORTS as readonly unknown[]).includes(o.transport)) out.push(`targets.transport must be one of ${TRANSPORTS.join(", ")}`);
  if (o.notOn !== undefined) {
    if (!o.notOn || typeof o.notOn !== "object" || Array.isArray(o.notOn)) out.push('targets.notOn must be an object like {"watch": "why it does not work there"}');
    else for (const [d, why] of Object.entries(o.notOn)) { (DEVICES as readonly string[]).includes(d) || out.push(`targets.notOn: "${d}" must be one of ${DEVICES.join(", ")}`); typeof why === "string" || out.push(`targets.notOn.${d} must say why, as text`); }
  }
  for (const k of Object.keys(o)) ["devices", "input", "orientation", "bestOn", "surfaces", "transport", "notOn"].includes(k) || out.push(`targets.${k}: unknown key; use devices, input, orientation, bestOn, surfaces, transport, notOn`);
  return out;
}
export type UtopiaMeta = {
  v: 1;
  id: string;
  icon?: string;
  color?: string;
  /** the app's own page colours, #rrggbb, for light and for dark (ADR 0155); the person's own look wins */
  look?: Partial<Record<"light" | "dark", { bg: string; text: string; muted?: string; accent?: string }>>;
  /** where Discover files it: one of CATEGORIES (read it with categoryOf, which reads a newer Utopia's category as "Other") */
  category?: string;
  /** content hash set by the publisher; an app source's index compares it to spot updates */
  rev?: string;
  /** what this app can't run without: a format level (a number, see LEVEL) or feature names ("component:Gauge", "native:nfc"; see CAPABILITIES). An older Utopia refuses it with one message naming what it lacks. */
  needs?: number | string[];
  /** feature names the app would like but works without: what's missing degrades (an unknown component draws a small "needs a newer Utopia" note, an unknown native fails with its message) */
  /** ids of older apps this one replaces: their data, history, grants and lock move here on install (ADR 0093) */
  replaces?: string[];
  wants?: string[];
  /** words the app shows, by language then key: { "en": { "hi": "Hello" }, "de": { "hi": "Hallo" } }; read with ${t(key: 'hi')} in the device's language, English if it has none */
  strings?: Record<string, Record<string, string>>;
  permissions?: Permission[];
  /** where the app works best: devices it runs on, input it uses, orientation, and where it is best. Left out, Utopia works it out from the building blocks the app uses (packages/runtime/targets.ts); what is set here wins. Never blocks install. */
  targets?: Targets;
  /** System apps only (ADR 0036): the shell capabilities it uses; see src/shell/capabilities.ts. */
  capabilities?: string[];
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
  /** top-level lists whose starting rows are sample data (cleared on a fresh install; the rest are real content) */
  sample?: string[];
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
  /** widgets other surfaces can show (Home, other apps, the phone's home screen, the watch): ADR 0060. An app with none gets one derived from `widget` or its Stat tiles. */
  widgets?: WidgetDef[];
  /** what this app adds to the shell once installed and allowed: a Settings screen, a home card, a richer widget, shortcuts, shared types, Discover categories (contributes.ts) */
  contributes?: Contributes;
  /** top-level list key → its items' fields and their types (shapeOf reads an undeclared list from its first starting item) */
  lists?: Record<string, Shape>;
  /** list key → its relations to other lists, delete rules, unique fields, cross-field checks, required fields and process states (model.ts); the runtime enforces them and `utopia-check` checks them */
  model?: Model;
  /** list key → a shared type name (types.ts: task, event, contact, note, place), so its fields and accepts follow a common shape and any producer/consumer of that type interoperate without a private agreement */
  types?: Record<string, string>;
  /** list key → the field that takes a shared or sent thing's text, url, file and date (share sheet, workflows); a typed list inherits these from its type, so it needs its own only to override; without either they guess by field name */
  accepts?: Record<string, Accepts>;
  /** the shape of the saved data, a whole number: raised by an update that reshapes it (see migrations) */
  dataVersion?: number;
  /** version → data ops that turn the version before's saved data into this one's; each runs once per device, in order, on open */
  migrations?: Record<string, Op[]>;
  /** keys for the app's own actions: combination (`mod+n`, `/`, `shift+ArrowDown`; `mod` is Command or Control) → an action name, or {action, label}; shown in the ⋯ menu's "Keyboard shortcuts" and on `?` (hotkeys.ts) */
  keys?: Record<string, string | { action: string; label?: string }>;
  /** resumable sessions: phases, turns, rounds and players; the app keeps `sessions` and `moves` lists and the session functions fold the moves into the state (session.ts) */
  session?: SessionDef;
  /** actions that run on their own, without the app's screen (schedule.ts) */
  schedule?: Schedule[];
  /** the app's own options, drawn on its settings page (`/app/<id>/settings`) in the shell's style: each writes its value at a data path, so it syncs and backs up with the app's data (ADR 0029) */
  settings?: SettingField[];
  /** the app in the maker's words, kept through every edit and shown on its page (about.ts): why it exists, when it is done, what it must never grow into, what it assumes, why its rules are as they are, and what an update must not touch */
  about?: About;
  /** the app's own AI notes (ADR 0095, optional, additive): text added after the assistant's rules while this app is in use, and skills it can load; off until the person accepts them at install */
  assistant?: Assistant;
};
/** Widget sizes: s 1x1, m 2x1, l 2x2, xl 4x2 cells (ADR 0060). */
export const WIDGET_SIZES = ["s", "m", "l", "xl"] as const;
export type WidgetSize = (typeof WIDGET_SIZES)[number];
/** One data source of a widget: an app and the paths read from it, read-only. The widget's own app needs no grant; another app does (the person's read grant). */
export type WidgetSource = { app: string; paths: string[] };
/** A widget (ADR 0060): a small A2UI subtree (root id `root`) bound to the data of its `sources` (the app's own when none), `actions` it may run in its app, shown at `sizes`. Others show it only when `shareable`. */
export type WidgetDef = { id: string; title: string; sizes: WidgetSize[]; components: { id: string; component: string; [k: string]: unknown }[]; actions?: string[]; refresh?: "change" | "minute" | "hour" | "day"; shareable?: boolean; sources?: WidgetSource[]; buttons?: WidgetButton[]; look?: WidgetLook; ai?: { perDay: number }; sample?: Record<string, unknown> };
/** `sample` (optional, additive): made-up data a preview draws when nothing real can be read yet, laid out like the widget's sources (`{"water": {"glasses": 3}}`); a saved widget never uses it. */
/** A button on a widget (additive, optional): it runs `action` of `app` through the same ops and data store as the app's own screen, with no app launch; `confirm` asks for a second tap first. `app` must be the widget's own app or one of its `sources`. */
type WidgetButton = { label: string; app: string; action: string; args?: Record<string, string>; confirm?: boolean };
/** Reproducible look tokens (additive, optional): corner `radius` and `pad` in points, an `accent` colour, and `tint`: "wallpaper" follows Material You on Android and the tinted mode on iOS. */
type WidgetLook = { radius?: number; pad?: number; accent?: string; tint?: "wallpaper" | "none" };
/** The kinds of option an app can declare under `utopia.settings`. */
export const SETTING_TYPES = ["switch", "choice", "number", "text", "time"] as const;
type SettingType = (typeof SETTING_TYPES)[number];
/** One option: a `label`, the data `path` it writes ("/cfg/mins"), a `default` (what the app starts with when nothing is saved there), and by type: `options` (choice, plain strings or {label, value}), `min`/`max`/`step`/`unit` (number), `hint` (a line under it), `run` (an action of the app that runs, without its screen, after a value is saved: to set a reminder again, say). */
export type SettingField = { label: string; type: SettingType; path: string; default?: unknown; options?: (string | { label: string; value: string })[]; min?: number; max?: number; step?: number; unit?: string; hint?: string; run?: string };
/** `protected` lists what the assistant and updates must leave as it is: "list.field", "action:<name>", "screen:<id>" or "computed:/path". */
type About = { purpose?: string; doneWhen?: string; nonGoals?: string[]; assumptions?: string[]; reasons?: Record<string, string>; protected?: string[] };
/** `prompt` up to 4000 characters; up to 8 `skills` (kebab-case `name` up to 40, `description` up to 200, `body` up to 4000). */
type Assistant = { prompt?: string; skills?: { name: string; description?: string; body: string }[] };
export const CATEGORIES = ["Home", "Food", "Money", "Health", "Fitness", "Work", "Study", "Travel", "Family", "Hobbies", "Social", "Fun", "Games", "3D & AR", "Tools", "Workspace"] as const;
export type Category = (typeof CATEGORIES)[number];
/** The app's category; none, or one this Utopia doesn't know yet, is "Other". */
export const categoryOf = (p: UtopiaPackage): Category | "Other" => (CATEGORIES as readonly unknown[]).includes(p.utopia.category) || (typeof p.utopia.category === "string" && (EXTRA_CATEGORIES.includes(p.utopia.category) || !!p.utopia.contributes?.categories?.includes?.(p.utopia.category))) ? (p.utopia.category as Category) : "Other";
/** Discover categories added by installed, allowed apps (`contributes.categories`), set by home.ts; read in place, never replaced. */
export const EXTRA_CATEGORIES: string[] = [];
/** `id` is an identifier or code (a zip, an account, an SKU, a reference to another list's row): text that is never turned into a number, summed or reformatted. */
export const FIELD_TYPES = ["text", "longtext", "number", "choice", "bool", "date", "image", "url", "id"] as const;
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
// The ops and the Utopia/kit components are defined once, in packages/spec/language.yaml (scripts/language.mts writes language.gen.ts).
import { CAP_PERMISSIONS, CAP_SCREEN, DATA_OPS, KIT_COMPONENTS, OP_KEYS, OPS, UTOPIA_COMPONENTS } from "./language.gen";
export { DATA_OPS, KIT_COMPONENTS, OPS, UTOPIA_COMPONENTS };
/** The permissions an app can declare: these, then each building block's own (packages/capabilities/<name>/manifest.ts, through language.gen.ts). */
export const PERMISSIONS = ["ai", "share", "camera", "location", "notify", "web", "motion", "microphone", "contacts", "calendar", "biometrics", "files", "nfc", "flows", "sms", "health", "bluetooth", "serial", "background", ...CAP_PERMISSIONS] as const;
export type Permission = (typeof PERMISSIONS)[number];
/** Every key the format allows: the `utopia` block's, then each op's own parameters. lint() flags any other (so AI repair fixes typos and the catalog gate refuses them) but install doesn't: an older Utopia must still open a newer app. A new field starts here. */
export const KEYS: Record<"utopia" | "schedule" | (typeof OPS)[number], readonly string[]> = {
  utopia: ["v", "id", "icon", "color", "look", "category", "rev", "permissions", "actions", "hosts", "connectors", "blocks", "shares", "sample", "uses", "reads", "writes", "subscribes", "computed", "widget", "widgets", "contributes", "lists", "model", "types", "needs", "wants", "replaces", "strings", "accepts", "dataVersion", "migrations", "schedule", "functions", "settings", "about", "assistant", "session", "targets", "keys"],
  schedule: ["run", "every", "at", "days"],
  ...OP_KEYS,
};
/** Where saved data keeps its dataVersion (none is 0): inside the data, so it travels with sync and backups; `$` like /$apps, so no app binds to it by accident. */
export const DATA_VERSION = "$version";
/** The old format level. `needs: <number>` above it still refuses an app; new features are asked for by name (CAPABILITIES) and never raise it. */
export const LEVEL = 1;
/** Limits, each with its reason; raised, never lowered (an installed app must keep installing). Refused: fileKB 4096: the whole file, starting data included (the largest real app is 437 KB, a Telugu text); the web store is IndexedDB (packages/sync/storage/kv.ts, no 5 MB cap, held in memory), phones use sqlite; measured size check + parse 7 ms at 4 MB. bridgeKB: one page-to-app bridge message, parsed whole. depth 24: nested ops and actions calling actions, a recursion guard; measured (test/limits.test.ts) the runtime handles 1000 nested ops in 41 ms and overflows the stack by 5000, so 24 keeps 40x headroom; each op level adds 2 JSON levels, so 24 also fits the file nesting guard (64 levels). scriptMs: a script runs on the UI thread, so it must end before the screen freezes. scriptKB: a script's answer is written into the app's data. Only lint-warned, never refused: actions 1000 and functions 200 (readability). */
export const LIMITS = { fileKB: 4096, bridgeKB: 1024, actions: 1000, depth: 24, scriptMs: 2000, scriptKB: 64, functions: 200, gameSaveKB: 1024, roomKB: 64, hookKB: 64, reviewKB: 640, modelKB: 25600, runOutputKChars: 1000 } as const;
/** Byte limits outside the app file, same table so none hides in a module. gameSaveKB: one save slot per game, JSON. roomKB: a game room's shared state, JSON. hookKB: one inbound webhook body. reviewKB: the review size cap, sized for a flagship folding several apps (Fitness, about 600 KB). modelKB: one 3D model file the scene block loads. runOutputKChars: thousands of characters the assistant's `run` keeps of what a snippet logs. */
export const bytesOf = (kb: number) => kb * 1024;
/** A reminder's `repeat` (notify): day, week, month, year, or weekdays like ["mon","thu"] (→ [1, 4]). Anything else: undefined, so it fires once. */
export type Repeat = "day" | "week" | "month" | "year" | number[];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export function repeatOf(v: unknown): Repeat | undefined {
  if (typeof v === "string" && ["day", "week", "month", "year"].includes(v.toLowerCase())) return v.toLowerCase() as Repeat;
  const days = Array.isArray(v) ? v.map((d) => WEEKDAYS.indexOf(String(d).slice(0, 3).toLowerCase())) : [];
  return days.length && !days.includes(-1) ? [...new Set(days)].sort() : undefined;
}
/** Natives that need the person at the screen (a picker, a prompt, a sheet, another app opening): a run without the app's screen refuses them (schedules, headless.ts). */
export const SCREEN: readonly string[] = ["pickImage", "pickVideo", "pickContact", "pickFile", "scan", "dictate", "record", "unlock", "nfc", "smsCode", "share", "shareFile", "pdf", "print", "clipboard", "paste", "addEvent", "openUrl", "navigate", "settings", "call", "sms", "email", "awake", "brightness", "invite", "bleScan", "serialOpen", "docOpen", "nfcWrite", ...CAP_SCREEN];
/** The first native in these ops, at any depth, that needs the screen; with the app's `actions`, also in the ones they call. */
export const needsScreen = (ops: unknown, actions?: Record<string, unknown>, seen = new Set<unknown>()): string | undefined => {
  let hit: string | undefined;
  JSON.stringify(ops, (_, v) => ((hit ??= isObj(v) && SCREEN.includes(v.native as string) ? String(v.native) : actions && isObj(v) && typeof v.call === "string" && !seen.has(v.call) ? needsScreen(actions[v.call], actions, seen.add(v.call)) : undefined), v));
  return hit;
};
export const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
/** A schedule entry as this Utopia runs it (weekdays as numbers, 0 = Sunday), or undefined when it can't read one (lint says why), so that one never runs. */
export function scheduleOf(s: unknown): { run: string; every: Every; h: number; m: number; days?: number[] } | undefined {
  if (!isObj(s) || typeof s.run !== "string" || Object.hasOwn(s, "rrule")) return undefined; // an rrule v1 cannot say never runs, rather than runs daily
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
export const connectorAsks = (meta: Partial<UtopiaMeta>) => (Array.isArray(meta.connectors) ? meta.connectors : []).map((c) => {
  if (typeof c === "string") return c;
  if (!isObj(c)) return "";
  const host = typeof c.base === "string" && /^https?:\/\/[^/]+/.test(c.base) ? c.base.split("/")[2] : "", o = isObj(c.auth) && isObj(c.auth.oauth) ? c.auth.oauth : undefined;
  const signIn = o ? [o.authorize, o.token].map((u) => String(u).replace(/^https:\/\//, "")).join(", ") : ""; // where the sign-in and the refresh token go: a change asks again
  return `${String(c.name ?? c.id)}${host || signIn ? ` (${[host, signIn && `sign-in ${signIn}`].filter(Boolean).join("; ")})` : ""}`;
});
export const kb = (v: unknown) => Math.ceil(JSON.stringify(v).length / 1024);
