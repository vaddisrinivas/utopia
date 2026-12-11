import { BASIC_COMPONENT_TYPES, MessageProcessor, basicFunctions, getAt, parsePointer, type CatalogSpec, type JsonObject, type ServerMessage } from "../a2ui";
import { blockMap, blocksProblems, expandMessages, type ComponentPack } from "../renderer/blocks";
import { connectorProblems, type Connector } from "./connector";
import { utopiaFunctions } from "./functions";
import { knownType, TYPE_IDS, typeAccepts, typeShape } from "./types";
import { contributesProblems, pointersOf, type Contributes } from "./contributes";
import "../../packages/native/catalog";
import { NATIVE as NATIVES } from "../../packages/native/registry";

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
/** Op → the permission it needs (null: none), derived from the native registry (packages/native/registry.ts): each native says its own. */
export const NATIVE = NATIVES as Record<string, Permission | null | undefined>;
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
const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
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
const connectorIds = (meta: Partial<UtopiaMeta>) => (Array.isArray(meta.connectors) ? meta.connectors : []).map((c) => (typeof c === "string" ? c : isObj(c) ? String(c.id) : "")).filter(Boolean);
/** What install shows for them: a built-in one's id, or an app's own one's name and host. */
export const connectorAsks = (meta: Partial<UtopiaMeta>) => (Array.isArray(meta.connectors) ? meta.connectors : []).map((c) => (typeof c === "string" ? c : isObj(c) ? `${String(c.name ?? c.id)}${typeof c.base === "string" && /^https?:\/\/[^/]+/.test(c.base) ? ` (${c.base.split("/")[2]})` : ""}` : ""));
/** The host's gate for every native call: declared permission, and for fetch an https URL on a declared host. Null = allowed. */
export function gate(meta: UtopiaMeta, kind: string, args: unknown): string | null {
  const need = NATIVE[kind as keyof typeof NATIVE];
  if (need === undefined) return `Unknown native ${kind}`;
  if (need && !(meta.permissions ?? []).includes(need)) return `needs a permission: ${need}`;
  if (kind === "connector") {
    const id = String(isObj(args) ? args.use : "").split(".")[0];
    return connectorIds(meta).includes(id) ? null : `can't use connector ${id || "(none)"}: not in its connectors`;
  }
  if (kind !== "fetch") return null;
  let url: URL;
  try {
    url = new URL(String(isObj(args) ? args.url : args));
  } catch {
    return "fetch needs a full https:// URL";
  }
  const host = url.hostname;
  return url.protocol === "https:" && (meta.hosts ?? []).some((h) => host === h || host.endsWith(`.${h}`)) ? null : `can't reach ${host}: not in its hosts`;
}

export const utopiaCatalogSpec: CatalogSpec = {
  id: CATALOG_ID,
  components: new Set([...BASIC_COMPONENT_TYPES, ...UTOPIA_COMPONENTS, ...KIT_COMPONENTS]),
  functions: { ...basicFunctions, ...utopiaFunctions },
};

/** Every feature this build has, by name, for `needs` and `wants`: component:Name, function:name, op:name, native:name, key:name (a `utopia` block key). A new feature joins by being in those lists. */
const kindOf = (n: string) => (utopiaCatalogSpec.components.has(n) ? "component" : n in utopiaCatalogSpec.functions ? "function" : (OPS as readonly string[]).includes(n) ? "op" : n in NATIVE ? "native" : "key");
export const CAPABILITIES: ReadonlySet<string> = new Set([...utopiaCatalogSpec.components, ...Object.keys(utopiaCatalogSpec.functions), ...OPS, ...Object.keys(NATIVE), ...KEYS.utopia].map((n) => `${kindOf(n)}:${n}`));
/** The names an app asks for (`needs` as a list, or `wants`) that this build lacks. */
export const lacking = (names: unknown): string[] => (Array.isArray(names) ? names.filter((n): n is string => typeof n === "string" && !CAPABILITIES.has(n)) : []);
/** The catalog for one app: the optional components it `wants` but this build lacks are let through (the renderer draws a note), so the app still opens. */
export const catalogFor = (meta: Partial<UtopiaMeta>): CatalogSpec => {
  const extra = lacking(meta.wants).filter((n) => n.startsWith("component:")).map((n) => n.slice(10));
  return extra.length ? { ...utopiaCatalogSpec, components: new Set([...utopiaCatalogSpec.components, ...extra]) } : utopiaCatalogSpec;
};
/** The app's words in a language, English filling what it lacks. */
export const appStrings = (meta: Partial<UtopiaMeta>, lang: string): Record<string, string> => {
  const all = isObj(meta.strings) ? meta.strings : {};
  return { ...(isObj(all.en) ? all.en : {}), ...(lang !== "en" && isObj(all[lang]) ? all[lang] : {}) } as Record<string, string>;
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const kb = (v: unknown) => Math.ceil(JSON.stringify(v).length / 1024);
/** Edit distance (Levenshtein). */
const edits = (a: string, b: string) => {
  let prev = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
};
/** The known key a typo most likely meant, if any is close. */
const nearest = (key: string, known: readonly string[]) => {
  const near = known.map((k) => [edits(key.toLowerCase(), k.toLowerCase()), k] as const).sort((a, b) => a[0] - b[0])[0];
  return near && near[0] <= (key.length > 3 ? 2 : 1) ? near[1] : undefined;
};
/** For an unknown key: the nearest allowed one ("did you mean permissions?"), else the whole list. */
const suggest = (key: string, known: readonly string[]) => {
  const near = nearest(key, known);
  return near ? `did you mean ${near}?` : known.length ? `use ${known.join(", ")}` : "it takes no other keys";
};
const TEXT_VARIANTS = ["shortText", "longText", "number", "obscured", "email", "phone", "url", "code"];
const creates = (p: UtopiaPackage) => p.messages.flatMap((m) => ("createSurface" in m ? [m.createSurface] : []));
export const surfaces = (p: UtopiaPackage) => creates(p).map((s) => s.surfaceId);
/** The starting data is at the app's dataVersion, so data first saved from it (a workflow, the share sheet, a fresh install) runs no migrations. */
export const initialData = (p: UtopiaPackage): JsonObject => Object.assign({}, ...creates(p).map((s) => s.dataModel ?? {}), dataVersionOf(p) ? { [DATA_VERSION]: dataVersionOf(p) } : {});
/** The app's data version: a whole number, 0 when it declares none or a bad one (lint flags that). */
export const dataVersionOf = (p: UtopiaPackage) => { const v: unknown = p.utopia?.dataVersion; return Number.isInteger(v) && (v as number) > 0 ? (v as number) : 0; };
/** The migrations data saved at version `from` still needs: each whole-number version above it up to dataVersion, in order. */
export const migrationsDue = (p: UtopiaPackage, from: number): [version: number, ops: unknown][] => {
  const all: unknown = p.utopia.migrations, to = dataVersionOf(p);
  return Object.entries(isObj(all) ? all : {}).flatMap(([k, ops]): [number, unknown][] => (/^[1-9]\d*$/.test(k) && +k > from && +k <= to ? [[+k, ops]] : [])).sort((a, b) => a[0] - b[0]);
};

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(s) && !Number.isNaN(Date.parse(s));
/** The type one value shows, if any. A string is a date, image or url only when it plainly is one; otherwise text. */
export const typeOf = (v: unknown): FieldType | undefined =>
  typeof v === "number" ? "number" : typeof v === "boolean" ? "bool" : typeof v !== "string" ? undefined
  : isDate(v) ? "date" : /^data:image\/|^https?:\/\/\S+\.(png|jpe?g|gif|webp|svg|avif)(\?\S*)?$/i.test(v) ? "image" : /^https?:\/\/\S+$/.test(v) ? "url" : "text";
/** Whether a value fits a field type. Nothing yet (null, "") fits; a choice may hold several; a url or image is any address with a scheme (file:, blob:, data:…). */
const fits = (t: FieldType, v: unknown): boolean => v === null
  || (t === "number" ? typeof v === "number" : t === "bool" ? typeof v === "boolean"
  : t === "choice" && Array.isArray(v) ? v.every((x) => typeof x === "string")
  : typeof v === "string" && (!v || t === "text" || t === "longtext" || t === "choice" || (t === "date" ? isDate(v) : /^[a-z][a-z\d+.-]*:\S+$/i.test(v))));
/** A list's fields and their types: its shared type's common fields (utopia.types) with any `lists` fields over them, else `lists` alone, else read from its first starting item (without id and at, which the runtime adds). */
export function shapeOf(p: UtopiaPackage, key: string): Shape | undefined {
  const lists = p.utopia.lists, declared = isObj(lists) && Object.hasOwn(lists, key) ? lists[key] : undefined;
  const typed = typeShape(p.utopia.types?.[key]); // a common shape from the registry, if the list declares a type this Utopia knows
  if (isObj(declared)) return typed ? { ...typed, ...declared } : declared;
  if (typed) return typed;
  const list = initialData(p)[key], first = Array.isArray(list) ? list[0] : undefined;
  if (!isObj(first)) return undefined;
  return Object.fromEntries(Object.entries(first).flatMap(([f, v]) => { const t = f === "id" || f === "at" ? undefined : typeOf(v); return t ? [[f, t]] : []; }));
}

/** A list's `accepts`: the known roles that name a field (a newer Utopia's roles are left out), or undefined when it declares none. A list that declares a type and no roles of its own inherits the type's roles from the registry. */
export function acceptsOf(p: UtopiaPackage | null | undefined, key: string): Accepts | undefined {
  const all = p?.utopia.accepts, own: unknown = isObj(all) && Object.hasOwn(all, key) ? all[key] : undefined;
  const roles = isObj(own) ? own : typeAccepts(p?.utopia.types?.[key]); // its own roles, else the ones its shared type carries
  return roles ? Object.fromEntries(ROLES.flatMap((r) => (typeof roles[r] === "string" && roles[r] ? [[r, roles[r]]] : []))) : undefined;
}

/** Parse + statically check a package. Throws with every problem found, so the AI can repair in one go. */
/** `system`: one of Utopia's own apps (apps/system), the only packages that may use `sys.*` natives and read /$sys. */
export function parsePackage(input: unknown, system = false): UtopiaPackage {
  const problems = check(input, system);
  if (problems.length) throw new Error(problems.slice(0, 20).join("\n"));
  return input as UtopiaPackage;
}

/** The `wants` of the package being checked (check runs to the end without awaiting, so one shared list is safe). */
let wantedNow: unknown[] = [];
export function check(input: unknown, system = false): string[] {
  const out: string[] = [];
  if (!isObj(input)) return ["package must be a JSON object"];
  const p = input as UtopiaPackage;
  if (typeof p.name !== "string" || !p.name) out.push("name is required");
  if (typeof p.description !== "string") out.push("description is required");
  if (isObj(p.utopia) && typeof p.utopia.needs === "number" && Number.isInteger(p.utopia.needs) && p.utopia.needs > LEVEL) return ["This app needs a newer Utopia"];
  if (isObj(p.utopia) && lacking(p.utopia.needs).length) return [`This app needs a newer Utopia: it uses ${lacking(p.utopia.needs).join(", ")}`];
  wantedNow = isObj(p.utopia) && Array.isArray(p.utopia.wants) ? p.utopia.wants : [];
  if (!isObj(p.utopia) || p.utopia.v !== 1 || typeof p.utopia.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(p.utopia.id))
    out.push('utopia must be {"v":1,"id":"kebab-id",...}');
  else if (p.utopia.id === "utopia") out.push('id "utopia" is Utopia\'s own (its system apps run as it); pick another'); // reserved: never installed, imported, synced or restored
  if (!Array.isArray(p.messages) || !p.messages.length) return [...out, "messages must be a non-empty A2UI message list"];
  if (out.length) return out;
  const size = kb(p);
  if (size > LIMITS.fileKB) return [`the file is ${size} KB; the limit is ${LIMITS.fileKB} KB`];

  const processor = new MessageProcessor({ catalogs: [catalogFor(isObj(p.utopia) ? p.utopia : {})], limits: { componentsPerSurface: 400 } });
  out.push(...blocksProblems(p.utopia.blocks, utopiaCatalogSpec.components)); // component packs (renderer/blocks.ts), then expand each block into built-in components so the rest checks what renders
  processor.process(expandMessages(p.messages, blockMap(p.utopia.blocks))).forEach((e) => out.push(`A2UI ${e.path ?? ""}: ${e.message}`));
  const ids = processor.surfaceIds();
  if (!ids.length) out.push("no createSurface message");
  const actions = isObj(p.utopia.actions) ? p.utopia.actions : {};
  const whole = p.messages.every(isObj), start = whole ? initialData(p) : {};
  const count = Object.keys(actions).length, data = kb(start);
  if (count > LIMITS.actions) out.push(`${count} actions; the limit is ${LIMITS.actions}`);
  if (data > LIMITS.dataKB) out.push(`starting data is ${data} KB; the limit is ${LIMITS.dataKB} KB`);
  (p.utopia.permissions ?? []).forEach((x) => PERMISSIONS.includes(x) || out.push(`unknown permission ${x}`));
  (p.utopia.uses ?? []).forEach((u) => /^[a-z0-9][a-z0-9-]*\/[A-Za-z0-9_]+$/.test(String(u)) || out.push(`uses: "${u}" must look like "food/meals"`));
  (["reads", "writes", "subscribes"] as const).forEach((k) => (p.utopia[k] ?? []).forEach((t) => /^[a-z0-9][a-z0-9-]*\.([A-Za-z0-9_-]+|\*)$/.test(String(t)) || out.push(`${k}: "${t}" must be a topic like "food.meals" or "food.*"`)));
  (p.utopia.hosts ?? []).forEach((h) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(String(h)) || out.push(`hosts: "${h}" must be a hostname like "openlibrary.org"`));
  if (p.utopia.hosts?.length && !(p.utopia.permissions ?? []).includes("web")) out.push('hosts need permission "web"');
  if (p.utopia.connectors !== undefined) {
    if (!Array.isArray(p.utopia.connectors)) out.push("connectors must be a list");
    else {
      p.utopia.connectors.forEach((c, i) => (typeof c === "string" ? /^[a-z0-9][a-z0-9-]*$/.test(c) || out.push(`connectors: "${c}" must be a connector id like "notion"`) : out.push(...connectorProblems(c, `connectors[${i}]`))));
      const seen = connectorIds(p.utopia);
      if (new Set(seen).size !== seen.length) out.push("connectors: each id once");
      if (seen.length && !(p.utopia.permissions ?? []).includes("web")) out.push('connectors need permission "web"');
    }
  }
  (p.utopia.shares ?? []).forEach((k) => /^[A-Za-z0-9_]+$/.test(String(k)) || out.push(`shares: "${k}" must be a top-level data key`));

  for (const id of ids) {
    const s = processor.getSurface(id)!;
    if (s.catalogId !== CATALOG_ID) out.push(`surface ${id}: catalogId must be "${CATALOG_ID}"`);
    if (!s.components.root) out.push(`surface ${id}: needs a component with id "root"`);
    for (const [cid, def] of Object.entries(s.components)) {
      const at = `surface ${id} component ${cid}`;
      const refs = [def.child, def.trigger, def.content, ...(Array.isArray(def.children) ? def.children : []), ...(Array.isArray(def.tabs) ? def.tabs.map((t) => (t as { child?: unknown }).child) : [])];
      if (isObj(def.children)) refs.push(def.children.componentId);
      refs.forEach((r) => r !== undefined && !(typeof r === "string" && s.components[r]) && out.push(`${at}: references missing component ${JSON.stringify(r)}`));
      const ev = isObj(def.action) && isObj(def.action.event) ? def.action.event.name : undefined;
      if (ev !== undefined && (typeof ev !== "string" || (!actions[ev] && ev !== "go" && ev !== "back"))) out.push(`${at}: event "${String(ev)}" has no utopia.actions entry`);
    }
  }
  for (const [name, ops] of Object.entries(actions)) { if (name === "go" || name === "back") out.push(`action ${name}: "${name}" is built in (navigation); pick another name`); checkOps(ops, `action ${name}`, ids, p.utopia.permissions ?? [], out, system); }
  if (!system) for (const [path, at] of whole ? dataPaths(p, true) : []) if (/^\/\$sys(\/|\$\{|$)/.test(path)) out.push(`${at}: ${path}: /$sys is only for Utopia's own apps`);
  (Array.isArray(p.utopia.schedule) ? p.utopia.schedule : []).forEach((s: unknown, i) => { // it runs without the screen, so never a picker or prompt nobody is there to answer
    const run = isObj(s) ? s.run : undefined, screen = typeof run === "string" && Object.hasOwn(actions, run) ? needsScreen(actions[run]) : null;
    const names = Object.keys(actions), hint = names.length ? suggest(String(run), names) : "add it to actions";
    if (screen === null) out.push(`schedule ${i}: run ${typeof run === "string" ? `"${run}" isn't one of its actions` : "must name one of its actions"}; ${hint}`);
    else if (screen) out.push(`schedule ${i}: ${String(run)} uses ${screen}, which needs the app on screen; a schedule runs without it`);
  });
  functionProblems(p.utopia.functions).forEach((m) => out.push(m));
  for (const path of Object.keys(p.utopia.computed ?? {})) if (!parsePointer(path)?.length) out.push(`computed: bad path ${path}`);
  for (const loop of computedOrder(isObj(p.utopia.computed) ? p.utopia.computed : {}).loops) // no order gives each a fresh value
    out.push(`computed: ${loop.length > 1 ? `${loop.slice(0, -1).join(", ")} and ${loop.at(-1)} read each other` : `${loop[0]} reads itself`}`);
  for (const w of p.utopia.widget ?? []) for (const ptr of [w?.value, w?.of]) if (ptr !== undefined && !parsePointer(ptr)?.length) out.push(`widget: bad path ${String(ptr)}`);
  // Every path starts at data the app has (or computes), so a typo fails here instead of showing blank; a list op meets a list or nothing yet.
  out.push(...contributesProblems(p.utopia.contributes, surfaces(p), Object.keys(actions), FIELD_TYPES, TYPE_IDS, CATEGORIES));
  const roots = [...Object.keys(start), ...Object.keys(p.utopia.computed ?? {}).flatMap((k) => parsePointer(k)?.slice(0, 1) ?? [])];
  for (const [path, at, listOp] of whole ? dataPaths(p) : []) {
    const seg = parsePointer(path);
    if (!seg?.length) continue; // a bad path is reported above
    const cur = getAt(start, seg);
    if (!roots.includes(seg[0])) {
      const near = nearest(seg[0], roots);
      out.push(`${at}: ${path}: "${seg[0]}" isn't in the starting data or computed; ${near ? `did you mean ${near}?` : "add it to a dataModel"}`);
    } else if (listOp && cur != null && !Array.isArray(cur)) out.push(`${at}: ${listOp} needs a list at ${path}, but it starts as ${JSON.stringify(cur).slice(0, 40)}`);
  }
  return out;
}

/** Every literal path a value reads: each `@path` and each `${/abs}` in a formatString, at any depth (so nested calls count). */
const reads = (v: unknown, out: string[] = []): string[] => {
  if (Array.isArray(v)) v.forEach((x) => reads(x, out));
  else if (isObj(v) && "@path" in v) { if (typeof v["@path"] === "string") out.push(v["@path"]); }
  else if (isObj(v)) {
    if (v["@call"] === "formatString" && isObj(v.args) && typeof v.args.value === "string") // "${/stats/done} done"
      for (const m of v.args.value.matchAll(/(?<!\\)\$\{\s*(\/[^\s{}(),]*)\s*\}/g)) out.push(m[1]); // "${/$sys/x}" too
    Object.values(v).forEach((x) => reads(x, out));
  }
  return out;
};

/**
 * Computed paths in an order where each comes after the computed values it reads (declaration order otherwise),
 * plus the loops no order can satisfy. Reading `/stats` reads a computed `/stats/done`, and the other way round.
 */
export function computedOrder(computed: Record<string, unknown>): { order: string[]; loops: string[][] } {
  const paths = Object.keys(computed), order: string[] = [], loops: string[][] = [], done = new Set<string>(), stack: string[] = [];
  const overlap = (a: string[], b: string[]) => a.slice(0, b.length).every((s, i) => s === b[i]);
  const deps = new Map(paths.map((p) => {
    const rs = reads(computed[p]).map((r) => parsePointer(r.startsWith("/") ? r : `/${r}`)).filter((r) => r !== null); // no list row here: relative = from the top
    return [p, paths.filter((q) => { const qs = parsePointer(q); return !!qs && rs.some((r) => overlap(r, qs)); })];
  }));
  const visit = (p: string): void => {
    if (done.has(p)) return;
    if (stack.includes(p)) return void loops.push(stack.slice(stack.indexOf(p)));
    stack.push(p);
    deps.get(p)!.forEach(visit);
    stack.pop();
    done.add(p);
    order.push(p);
  };
  paths.forEach(visit);
  return { order, loops };
}

/** Op keys that name a data path to write. */
const TARGETS = ["set", "add", "remove", "patch", "toggle", "inc", "move", "reset", "into"];
/**
 * Every literal data path the app reads, writes or shares, where, and for an op that needs a list, that op.
 * With `all`, every one; else left out: paths built with `${…}`, /$apps, /$sys and /$event (mounted at run time) and relative paths (a list row's own fields).
 */
function dataPaths(p: UtopiaPackage, all = false): [path: string, at: string, listOp?: string][] {
  const out: [string, string, string?][] = [];
  const see = (path: unknown, at: string, listOp?: string) => void (typeof path === "string" && path.startsWith("/") && (all || (!path.includes("${") && !/^\/\$(apps|event|sys)(\/|$)/.test(path))) && out.push([path, at, listOp]));
  const refs = (v: unknown, at: string) => reads(v).forEach((path) => see(path, at));
  const ops = (list: unknown, at: string): void => void (Array.isArray(list) && list.forEach((op, i) => isObj(op) && Object.entries(op).forEach(([k, v]) => {
    if (k === "then" || k === "else" || k === "do") ops(v, `${at} op ${i} ${k}`);
    else if (TARGETS.includes(k)) see(v, `${at} op ${i}`, k === "add" || (["remove", "patch", "move"].includes(k) && "id" in op) ? k : undefined);
    else refs(v, `${at} op ${i}`);
  })));
  Object.entries(isObj(p.utopia.actions) ? p.utopia.actions : {}).forEach(([name, list]) => ops(list, `action ${name}`));
  Object.entries(isObj(p.utopia.computed) ? p.utopia.computed : {}).forEach(([path, v]) => refs(v, `computed ${path}`));
  (Array.isArray(p.utopia.widget) ? p.utopia.widget : []).forEach((w) => isObj(w) && [w.value, w.of].forEach((ptr) => see(ptr, "widget")));
  pointersOf(p.utopia.contributes).forEach((ptr) => see(ptr, "contributes"));
  (Array.isArray(p.utopia.shares) ? p.utopia.shares : []).forEach((k) => see(`/${k}`, "shares"));
  for (const s of creates(p)) for (const def of isObj(s) && Array.isArray(s.components) ? s.components : []) {
    const at = `surface ${s.surfaceId} component ${isObj(def) ? def.id : ""}`;
    refs(def, at);
    if (isObj(def) && isObj(def.children)) see(def.children.path, at); // a List's rows
  }
  return out;
}

/** The permissions an app's ops can use: from each native op's NATIVE entry, "ai" for ask, and "web" for hosts. "flows" is read by the Workflows app, not by ops. */
export function neededPerms(p: UtopiaPackage): Set<string> {
  const need = new Set<string>(p.utopia.hosts?.length || connectorIds(p.utopia).length ? ["web"] : []);
  JSON.stringify(isObj(p.utopia.actions) ? p.utopia.actions : {}, (_, v) => {
    if (isObj(v)) {
      if ("ask" in v) need.add("ai");
      const n = typeof v.native === "string" ? NATIVE[v.native as keyof typeof NATIVE] : null;
      if (n) need.add(n);
    }
    return v;
  });
  return need;
}
const NUM = /^-?\d[\d,]*(\.\d+)?$|^-?\.\d+$/;
/** Text into a field of a declared type (an AI answer, a CSV cell): "1,200" is 1200, "yes" is true, "[…]" a choice list; anything else stays as it came. */
export function coerce(v: unknown, t: string | undefined): unknown {
  if (typeof v !== "string") return v;
  const s = v.trim();
  if (t === "number" && NUM.test(s)) return Number(s.replace(/,/g, ""));
  if (t === "bool") return /^(yes|true)$/i.test(s) ? true : /^(no|false)$/i.test(s) ? false : v;
  if (t === "choice" && s.startsWith("[")) try { const a = JSON.parse(s); if (Array.isArray(a)) return a; } catch { /* plain text */ }
  return v;
}

/** Row-keeping calls: what they return has the same fields as the list they take. */
const ROWS = ["filter", "sort", "take", "shuffle"];
/** The fields consumer `p` reads from the list `app` shares as `key` (/$apps/<app>/<key>): named in where/below/above/by/field of a call on it (or on a computed made from it), used by the row template of a List over it, or in a path into a row. Calls with no field name read none; id and at always exist. */
export function readsOf(p: UtopiaPackage, app: string, key: string): Set<string> {
  const base = `/$apps/${app}/${key}`, alias = new Set([base]), out = new Set<string>();
  const computed = isObj(p.utopia.computed) ? p.utopia.computed : {};
  const from = (v: unknown): boolean => isObj(v) && ("@path" in v ? alias.has(String(v["@path"])) : ROWS.includes(String(v["@call"])) && isObj(v.args) && from(v.args.list));
  for (let i = 0; i < 3; i++) for (const [path, v] of Object.entries(computed)) from(v) && alias.add(path); // a computed from a computed, in any order
  const named = (v: unknown, k: string) => { const a = (v as Record<string, unknown>)[k]; if (typeof a === "string") out.add(a); else if (isObj(a)) Object.keys(a).forEach((f) => out.add(f)); };
  const all: unknown[] = [p.messages, p.utopia.actions, computed];
  JSON.stringify(all, (_, v) => { if (isObj(v) && isObj(v.args) && from(v.args.list)) ["field", "by", "where", "below", "above"].forEach((k) => named(v.args, k)); return v; });
  reads(all).forEach((r) => { if (r.startsWith(`${base}/`)) { const [i, f] = r.slice(base.length + 1).split("/"); /^\d+$/.test(i) && f && out.add(f); } });
  const defs = creates(p).flatMap((s) => (Array.isArray(s.components) ? s.components : []).filter(isObj));
  const row = (def: Record<string, unknown>, seen = new Set<unknown>()): void => {
    if (seen.has(def.id)) return;
    seen.add(def.id);
    reads(def).forEach((r) => r.startsWith("/") || out.add(r.split("/")[0]));
    JSON.stringify(def, (_, v) => { if (typeof v === "string") { for (const m of v.matchAll(/(?<!\\)\$\{\s*([A-Za-z_]\w*)\s*\}/g)) out.add(m[1]); defs.filter((d) => d.id === v && d !== def).forEach((d) => row(d, seen)); } return v; });
  };
  for (const def of defs) if (isObj(def.children) && alias.has(String(def.children.path))) defs.filter((d) => d.id === (def.children as Record<string, unknown>).componentId).forEach((d) => row(d));
  out.delete("id"); out.delete("at");
  return out;
}

/** The shared lists `next` changes or drops against `old`: each key with the fields that went or changed type (none named when the list isn't shared any more). */
export const sharedChanges = (old: UtopiaPackage, next: UtopiaPackage) => (old.utopia.shares ?? []).flatMap((key) => {
  const gone = !(next.utopia.shares ?? []).includes(key), a = shapeOf(old, key), b = gone ? undefined : shapeOf(next, key);
  const fields = a && b ? Object.keys(a).filter((f) => b[f] !== a[f]) : [];
  return gone || fields.length ? [{ key, fields, gone }] : [];
});
/** What an update to `old` would break for the apps installed: each changed shared list with the apps that read a field it lost, or that read a list no longer shared. */
export const breaksFor = (old: UtopiaPackage, next: UtopiaPackage, installed: UtopiaPackage[]) => sharedChanges(old, next).flatMap(({ key, fields, gone }) => {
  const id = old.utopia.id, apps = installed.filter((a) => a.utopia.id !== id && (a.utopia.uses ?? []).includes(`${id}/${key}`) && (gone || fields.some((f) => readsOf(a, id, key).has(f))));
  return apps.length ? [{ key, fields, gone, apps: apps.map((a) => a.name) }] : [];
});

/** What an app asks of the data channel (channel.ts). Older `uses: ["food/meals"]` is a read of `food.meals`, so its grant carries over. */
export const asks = (u: Partial<UtopiaMeta>) => ({
  reads: [...(u.reads ?? []), ...(u.uses ?? []).map((x) => x.replace("/", "."))],
  writes: u.writes ?? [],
  subscribes: u.subscribes ?? [],
});
/** True when the manifest asks for anything of the channel (so the app waits for the consent screen). */
export const asksAny = (u: Partial<UtopiaMeta>) => Object.values(asks(u)).some((l) => l.length);
/** What `next` may touch that `old` couldn't: permissions, web hosts, other apps' data. */
export const extraAsks = (old: Partial<UtopiaMeta>, next: Partial<UtopiaMeta>) => {
  const extra = (k: "permissions" | "hosts" | "uses" | "reads" | "writes" | "subscribes") => ((next[k] ?? []) as string[]).filter((x) => !((old[k] ?? []) as string[]).includes(x));
  const had = new Set(connectorAsks(old)), connectors = connectorAsks(next).filter((c) => !had.has(c)); // an own connector that moved host asks again
  return { permissions: extra("permissions"), hosts: extra("hosts"), uses: extra("uses"), reads: extra("reads"), writes: extra("writes"), subscribes: extra("subscribes"), connectors };
};
/** True when `next` asks for anything `old` didn't. Asking for less isn't more: that update can apply on its own. */
export const asksMore = (old: Partial<UtopiaMeta>, next: Partial<UtopiaMeta>) => Object.values(extraAsks(old, next)).some((l) => l.length);

/** Screen-reader gaps: a button showing only icons or images, and an image, each need a label. An empty description ("") or hidden marks an image decorative. */
function a11y(p: UtopiaPackage): string[] {
  const out: string[] = [], PIC = ["Icon", "Glyph", "Image"], BOX = ["Row", "Column"];
  for (const s of creates(p)) {
    const defs = new Map<unknown, Record<string, unknown>>();
    for (const d of isObj(s) && Array.isArray(s.components) ? s.components : []) isObj(d) && defs.set(d.id, d);
    const acc = (d?: Record<string, unknown>) => (d && isObj(d["@accessibility"]) ? d["@accessibility"] : {});
    const kids = (d: Record<string, unknown>) => (Array.isArray(d.children) ? d.children : [d.child]).map((k) => defs.get(k)).filter((x) => x !== undefined);
    const onlyPictures = (d: Record<string, unknown>, seen = new Set<unknown>()): boolean => { // icons/images below, at least one, no text
      if (seen.has(d.id)) return false;
      seen.add(d.id);
      if (PIC.includes(String(d.component))) return true;
      const sub = BOX.includes(String(d.component)) ? kids(d) : [];
      return sub.length > 0 && sub.every((x) => PIC.includes(String(x.component)) || BOX.includes(String(x.component))) && sub.some((x) => onlyPictures(x, seen));
    };
    for (const d of defs.values()) {
      const a = acc(d), child = defs.get(d.child);
      if (d.component === "Button" && child && onlyPictures(child) && a.label === undefined && acc(child).label === undefined) out.push(`icon button with no label at ${d.id}`);
      if (d.component === "Image" && d.description === undefined && a.label === undefined && a.hidden === undefined) out.push(`image with no description at ${d.id}`);
    }
  }
  return out;
}

/** Warnings for a package that passed check(): it installs and runs, but something looks like a mistake. AI repair gets them; the gate counts them. */
export function lint(p: UtopiaPackage, provider?: (app: string) => UtopiaPackage | undefined): string[] {
  const out: string[] = [], events = new Set<unknown>(), data = initialData(p);
  JSON.stringify(expandMessages(p.messages, blockMap(p.utopia.blocks)), (_, v) => (isObj(v) && isObj(v.event) && events.add(v.event.name), v)); // every component's event (an action, a Board's open…), blocks' too, at any depth
  (Array.isArray(p.utopia.schedule) ? p.utopia.schedule : []).forEach((s: unknown) => isObj(s) && events.add(s.run)); // a schedule triggers its run
  JSON.stringify(p.utopia.actions, (_, v) => (isObj(v) && typeof v.call === "string" && events.add(v.call), v)); // an action another calls is triggered
  Object.keys(p.utopia).forEach((k) => KEYS.utopia.includes(k) || out.push(`utopia: unknown key "${k}"; ${suggest(k, KEYS.utopia)}`));
  const walk = (ops: Op[], at: string, migration = false): void => ops.forEach((op, i) => {
    if (!isObj(op)) return; // check() names it (a migration's: below)
    const kind = OPS.find((k) => k in op);
    if (kind) Object.keys(op).forEach((k) => k === kind || KEYS[kind].includes(k) || out.push(`${at} op ${i}: ${kind} has no "${k}"; ${suggest(k, KEYS[kind])}`));
    if (migration && kind && !DATA_OPS.includes(kind)) out.push(`${at} op ${i}: a migration only changes data, so ${kind} fails it; use ${DATA_OPS.join(", ")}`);
    if (typeof op.remove === "string" && !("id" in op) && op.all !== true && Array.isArray(getAt(data, parsePointer(op.remove) ?? [])))
      out.push(`${at} op ${i}: remove without "id" empties the whole list; add "all": true if that's meant`);
    const rep = op.native === "notify" && isObj(op.args) ? op.args.repeat : undefined; // a value worked out at run time is checked then
    if (rep !== undefined && !isObj(rep) && !String(rep).includes("${") && !repeatOf(rep)) out.push(`${at} op ${i}: notify repeat ${JSON.stringify(rep).slice(0, 40)} isn't known, so it fires once; use day, week, month, year or weekdays like ["mon","thu"]`);
    if (typeof op.call === "string") { if (!Object.hasOwn(isObj(p.utopia.actions) ? p.utopia.actions : {}, op.call)) out.push(`${at} op ${i}: call "${op.call}" isn't one of its actions`); }
    ["then", "else", "do"].forEach((b) => Array.isArray(op[b]) && walk(op[b] as Op[], `${at} op ${i} ${b}`, migration));
  });
  for (const [name, ops] of Object.entries(isObj(p.utopia.actions) ? p.utopia.actions : {})) {
    if (!events.has(name)) out.push(`action ${name}: no button triggers it`);
    walk(ops, `action ${name}`);
  }
  if ((p.utopia.widget?.length ?? 0) > 3) out.push("widget: the home screen shows only the first 3 entries");
  const cat = p.utopia.category;
  if (cat !== undefined && categoryOf(p) === "Other") out.push(`category: unknown category ${JSON.stringify(cat)}; ${suggest(String(cat), CATEGORIES)}`);
  const need = neededPerms(p);
  (p.utopia.permissions ?? []).forEach((x) => x === "flows" || need.has(x) || !(PERMISSIONS as readonly string[]).includes(x) || out.push(`permission ${x}: no op needs it; remove it`));
  const needs: unknown = p.utopia.needs;
  if (needs !== undefined && !(Array.isArray(needs) ? needs.every((n) => typeof n === "string") : Number.isInteger(needs) && (needs as number) >= 0)) out.push(`needs: must be a whole number, 0 or more, or a list of feature names like "component:Gauge", not ${JSON.stringify(needs)?.slice(0, 40)}`);
  const wants: unknown = p.utopia.wants;
  if (wants !== undefined && !(Array.isArray(wants) && wants.every((n) => typeof n === "string" && /^(component|function|op|native|key):\S+$/.test(n)))) out.push('wants: must be a list of feature names like "component:Gauge" or "native:nfc"');
  const words: unknown = p.utopia.strings;
  if (words !== undefined) {
    if (!isObj(words) || !Object.values(words).every((l) => isObj(l) && Object.values(l).every((v) => typeof v === "string"))) out.push('strings: must look like {"en": {"key": "text"}, "de": {"key": "Text"}}');
    else if (isObj(words.en)) for (const [l, t] of Object.entries(words)) for (const k of Object.keys(isObj(t) ? t : {})) k in words.en || out.push(`strings.${l}.${k}: English has no "${k}" (the fallback); add it to "en"`);
  }
  const dv: unknown = p.utopia.dataVersion, migs: unknown = p.utopia.migrations;
  if (dv !== undefined && !(Number.isInteger(dv) && (dv as number) >= 0)) out.push(`dataVersion: must be a whole number, 0 or more, not ${JSON.stringify(dv)?.slice(0, 40)}`);
  if (migs !== undefined && !isObj(migs)) out.push('migrations: must look like {"<version>": [ops]}');
  for (const [k, ops] of Object.entries(isObj(migs) ? migs : {})) { // install never fails on these: a bad migration fails on open and keeps the data
    const at = `migrations ${k}`;
    if (!/^[1-9]\d*$/.test(k)) out.push(`${at}: "${k}" isn't a whole-number version, so it never runs`);
    else if (+k > dataVersionOf(p)) out.push(`${at}: it's above dataVersion (${dataVersionOf(p)}), so it never runs`);
    checkOps(ops, at, surfaces(p), p.utopia.permissions ?? [], out);
    if (Array.isArray(ops)) walk(ops, at, true);
  }
  const sch: unknown = p.utopia.schedule;
  if (sch !== undefined && !Array.isArray(sch)) out.push('schedule: must look like [{"run": "<action>", "every": "day", "at": "HH:MM"}]');
  (Array.isArray(sch) ? sch : []).forEach((s: unknown, i) => { // a newer Utopia's entry still installs; this one skips what it can't read
    if (!isObj(s)) return; // check() names it
    const at = `schedule ${i}`;
    Object.keys(s).forEach((k) => KEYS.schedule.includes(k) || out.push(`${at}: unknown key "${k}"; ${suggest(k, KEYS.schedule)}`));
    if (s.every !== undefined && !(EVERY as readonly unknown[]).includes(s.every)) out.push(`${at}: every ${JSON.stringify(s.every)?.slice(0, 40)} isn't known, so it never runs; use ${EVERY.join(", ")}`);
    if (s.at !== undefined && !HHMM.test(String(s.at))) out.push(`${at}: at ${JSON.stringify(s.at)?.slice(0, 40)} isn't a time like "07:30", so it never runs`);
    if (s.days !== undefined && s.every === "month") out.push(`${at}: a month runs on the 1st, so days are left out`);
    else if (s.days !== undefined && !(Array.isArray(s.days) && repeatOf(s.days))) out.push(`${at}: days must be weekdays like ["mon","thu"], so it never runs`);
  });
  out.push(...a11y(p));
  for (const u of p.utopia.uses ?? []) { // a read of another app's list: its key and the fields this app names must exist there (skipped when the provider isn't known)
    const [app, key] = String(u).split("/"), prov = provider?.(app);
    if (!prov || !key) continue;
    if (!(prov.utopia.shares ?? []).includes(key)) { out.push(`uses ${u}: ${prov.name} doesn't share "${key}"`); continue; }
    const shape = shapeOf(prov, key);
    if (shape) for (const f of readsOf(p, app, key)) Object.hasOwn(shape, f) || out.push(`uses ${u}: reads "${f}", which ${prov.name}'s ${key} doesn't have; ${suggest(f, Object.keys(shape))}`);
  }
  for (const s of creates(p)) for (const d of isObj(s) && Array.isArray(s.components) ? s.components : []) // an unknown TextField variant shows as plain text
    if (isObj(d) && d.component === "TextField" && typeof d.variant === "string" && !TEXT_VARIANTS.includes(d.variant)) out.push(`TextField ${d.id}: unknown variant "${d.variant}", shown as plain text; ${suggest(d.variant, TEXT_VARIANTS)}`);
  const lists = p.utopia.lists;
  if (lists !== undefined && !isObj(lists)) out.push('lists: must look like {"<list key>": {"<field>": "<type>"}}');
  for (const [key, shape] of Object.entries(isObj(lists) ? lists : {})) {
    const items = data[key], at = `lists ${key}`, told = new Set<string>(); // one warning per field
    if (!isObj(shape)) { out.push(`${at}: must look like {"<field>": "<type>"}`); continue; }
    Object.entries(shape).forEach(([f, t]) => FIELD_TYPES.includes(t) || out.push(`${at}: ${f} has an unknown type "${t}"; ${suggest(String(t), FIELD_TYPES)}`));
    if (!Array.isArray(items)) {
      const near = nearest(key, Object.keys(data).filter((k) => Array.isArray(data[k])));
      out.push(`${at}: the starting data has no list "${key}"${near ? `; did you mean ${near}?` : ""}`);
      continue;
    }
    items.forEach((item, i) => isObj(item) ? Object.entries(item).forEach(([f, v]) => {
      if (f === "id" || f === "at" || told.has(f)) return;
      const t = Object.hasOwn(shape, f) ? shape[f] : undefined;
      if (t === undefined) out.push(`${at}: item ${i} has "${f}", which isn't in its shape; ${suggest(f, Object.keys(shape))}`);
      else if (FIELD_TYPES.includes(t) && !fits(t, v)) out.push(`${at}: item ${i} ${f} is ${JSON.stringify(v).slice(0, 40)}, not ${t}`);
      else return;
      told.add(f);
    }) : told.has("") || (told.add(""), out.push(`${at}: item ${i} isn't an object`)));
  }
  const typ: unknown = p.utopia.types, known = [...new Set([...Object.keys(isObj(lists) ? lists : {}), ...Object.keys(data).filter((k) => Array.isArray(data[k]))])];
  if (typ !== undefined && !isObj(typ)) out.push('types: must look like {"<list key>": "<type name>"}');
  for (const [key, t] of Object.entries(isObj(typ) ? typ : {})) {
    const at = `types ${key}`;
    if (!known.includes(key)) out.push(`${at}: no list "${key}" in lists or the starting data; ${suggest(key, known)}`);
    else if (typeof t !== "string" || !knownType(t)) out.push(`${at}: unknown type ${JSON.stringify(t)?.slice(0, 40)}; ${suggest(String(t), TYPE_IDS)}`);
  }
  const acc: unknown = p.utopia.accepts;
  if (acc !== undefined && !isObj(acc)) out.push('accepts: must look like {"<list key>": {"text": "<field>", "url": "<field>", "file": "<field>", "date": "<field>"}}');
  for (const [key, roles] of Object.entries(isObj(acc) ? acc : {})) {
    const at = `accepts ${key}`, shape = shapeOf(p, key); // an empty undeclared list has no shape: its fields aren't checked
    if (!known.includes(key)) { out.push(`${at}: no list "${key}" in lists or the starting data; ${suggest(key, known)}`); continue; }
    if (!isObj(roles)) { out.push(`${at}: must look like {"text": "<field>", "url": "<field>", "file": "<field>", "date": "<field>"}`); continue; }
    for (const [r, f] of Object.entries(roles))
      if (!(ROLES as readonly string[]).includes(r)) out.push(`${at}: unknown role "${r}"; ${suggest(r, ROLES)}`);
      else if (typeof f !== "string" || !f) out.push(`${at}: ${r} must name a field`);
      else if (shape && !Object.hasOwn(shape, f)) out.push(`${at}: ${r} is "${f}", which ${key} doesn't have; ${suggest(f, Object.keys(shape))}`);
  }
  return out;
}

/** `utopia.functions` problems: a list of {params, body}, named apart from the built-ins (they'd never run). */
function functionProblems(fns: unknown): string[] {
  if (fns === undefined) return [];
  if (!isObj(fns)) return ["functions: must be an object of name → {params, body}"];
  const out = Object.keys(fns).length > LIMITS.functions ? [`functions: more than ${LIMITS.functions}`] : [];
  for (const [name, f] of Object.entries(fns)) {
    const at = `function ${name}`;
    if (!/^[A-Za-z_]\w*$/.test(name) || name in utopiaCatalogSpec.functions) out.push(`${at}: pick a plain name that isn't a built-in function`);
    if (!isObj(f) || !("body" in f)) out.push(`${at}: needs a "body" expression`);
    else if (f.params !== undefined && (!Array.isArray(f.params) || f.params.some((x) => typeof x !== "string" || !/^\w+$/.test(x)))) out.push(`${at}: params must be a list of plain names`);
  }
  return out;
}

function checkOps(ops: unknown, at: string, ids: string[], perms: string[], out: string[], system = false, depth = 1) {
  if (!Array.isArray(ops)) return void out.push(`${at}: must be a list of ops`);
  if (depth > LIMITS.depth) return void out.push(`${at}: ops nested more than ${LIMITS.depth} deep`);
  ops.forEach((op, i) => {
    const kind = isObj(op) ? OPS.find((k) => k in op) : undefined;
    const where = `${at} op ${i}`;
    if (!kind) return void out.push(`${where}: unknown op ${JSON.stringify(op).slice(0, 80)}; use one of ${OPS.join(", ")}`);
    const target = (op as Op)[kind];
    if (["set", "add", "remove", "patch", "toggle", "inc", "reset"].includes(kind) && (typeof target !== "string" || (!target.includes("${") && !parsePointer(target)?.length)))
      out.push(`${where}: ${kind} needs an absolute data path like "/items"`);
    if (["set", "add", "remove", "patch", "toggle", "inc", "reset"].includes(kind) && /^\/\$(apps|sys)(\/|$)/.test(String(target))) out.push(`${where}: ${String(target).split("/")[1]} is read-only`);
    if (kind === "go" && !ids.includes(target as string)) out.push(`${where}: go to unknown surface ${String(target)}`);
    if (kind === "if") ["then", "else"].forEach((b) => (op as Op)[b] !== undefined && checkOps((op as Op)[b], `${where} ${b}`, ids, perms, out, system, depth + 1));
    if (kind === "each") checkOps((op as Op).do, `${where} do`, ids, perms, out, system, depth + 1);
    if (kind === "call" && (typeof target !== "string" || !target)) out.push(`${where}: call needs the name of one of the app's actions`);
    if (kind === "script") {
      if (typeof target !== "string" || !target.trim()) out.push(`${where}: script needs JavaScript that returns a value`);
      if (typeof (op as Op).into !== "string" || !parsePointer((op as Op).into as string)?.length || /^\/\$(apps|sys)(\/|$)/.test((op as Op).into as string)) out.push(`${where}: script needs "into": an absolute data path like "/result"`);
    }
    if (kind === "ask" && !perms.includes("ai")) out.push(`${where}: ask needs permission "ai"`);
    if (kind === "native") {
      const need = NATIVE[target as keyof typeof NATIVE];
      if (need === undefined && !(system && String(target).startsWith("sys.")) && !wantedNow.includes(`native:${String(target)}`)) out.push(`${where}: unknown native ${String(target)}; use ${Object.keys(NATIVE).join(", ")}`);
      else if (need && !perms.includes(need)) out.push(`${where}: native ${String(target)} needs permission "${need}"`);
    }
  });
}
