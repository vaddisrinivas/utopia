import { parseNumber, type NumberHint } from "@utopia/util/decimal";
import { BASIC_COMPONENT_TYPES, MessageProcessor, basicFunctions, getAt, parsePointer, setAt, type CatalogSpec, type JsonObject } from "@utopia/a2ui";
import { conditionWarnings } from "./conditions";
import { aboutProblems } from "./about";
import { isStepList, migrateData } from "@utopia/spec/src/migrate";
import { toolInfo } from "./toolhost";
import { blockMap, blocksProblems, expandMessages } from "@utopia/spec/src/blocks";
import { connectorProblems } from "./connector";
import { utopiaFunctions } from "./functions";
import { CANVAS as CAP_CANVAS, CAP_COMPONENTS, capGate, specOf } from "@utopia/capabilities";
import { typeCallProblems } from "./typefns";
import { NOTION_CATALOG_ID, NOTION_COMPONENT_TYPES } from "@utopia/blocks/notionCatalog";
import { keysProblems } from "@utopia/blocks/hotkeys";
import { sessionProblems } from "./session/session";
import COMPONENT_PROPS from "@utopia/spec/component-props.json";
import { authoringLint, isExtensionKey } from "./authoring";
import { missing, modelOf, modelProblems, problems, flat } from "./model";
import { knownType, TYPE_IDS, typeAccepts, typeShape } from "@utopia/blocks/types";
import { contributesProblems, pointersOf } from "./contributes";
import { targetProblems, type Op, type UtopiaMeta, CATEGORIES, categoryOf, FIELD_TYPES, type FieldType, type Shape, ROLES, type Accepts, type UtopiaPackage, EVERY, CATALOG_ID, UTOPIA_COMPONENTS, KIT_COMPONENTS, PERMISSIONS, type Permission, OPS, KEYS, DATA_OPS, DATA_VERSION, LEVEL, LIMITS, repeatOf, needsScreen, connectorIds, connectorAsks, kb, HHMM, SETTING_TYPES, type SettingField } from "@utopia/spec/src/format";
import { OP_V2 } from "@utopia/spec/src/language.gen";
import { isObj, objRows as rowsOf } from "@utopia/util/obj";
import { majorOf, PERMISSION_V2, v2to1 } from "@utopia/spec/src/v1to2";
import { v3to2 } from "@utopia/spec/src/deprecated";
import { fileOf, follows, revOf, verify, type Signed } from "@utopia/spec/sign";
import { lower } from "@utopia/net/build";
import { NATIVE as NATIVES } from "./natives";
/** The `data` tool family (packages/native/toolData.ts, ADR 0065 D1): built in, so not in the tool list (and with no tool list at all, a build without the tools package, a tool id cannot be judged); test/showcase-fitfood.test.tsx checks this equal to DATA_TOOLS. */
const DATA_TOOL_IDS = new Set(["data.filter", "data.sort", "data.group", "data.join", "data.stats", "data.csv.parse", "data.csv.stringify"]);
export { type Op, type UtopiaMeta, CATEGORIES, type Category, categoryOf, EXTRA_CATEGORIES, FIELD_TYPES, type FieldType, type Shape, ROLES, type Accepts, type UtopiaPackage, EVERY,  CATALOG_ID, UTOPIA_COMPONENTS, KIT_COMPONENTS, PERMISSIONS, type Permission, OPS, KEYS, DATA_OPS, DATA_VERSION, LEVEL, LIMITS, type Repeat, repeatOf, SCREEN, needsScreen, scheduleOf, schedules, connectorAsks, type SettingField } from "@utopia/spec/src/format";
/** Op → the permission it needs (null: none), derived from the native registry (packages/native/registry.ts): each native says its own. */
export const NATIVE = NATIVES as Record<string, Permission | null | undefined>;
/** Asked for by using the op: an app need not name it in its file (older files don't, and an older Utopia refuses a name it doesn't know). */
export const IMPLIED = new Set<string>(["paste"]);
const pastes = (u: Partial<UtopiaMeta>) => JSON.stringify(u.actions ?? {}).includes('"native":"paste"');
/** What a person is asked to allow: the permissions the file names, and the ones its ops imply. */
export const permsAsked = (u: Partial<UtopiaMeta>): string[] => [...new Set<string>([...(u.permissions ?? []), ...(pastes(u) ? ["paste"] : [])])];
/** Natives that open a file by its address: a web address there is a request like fetch's, so it needs a declared host too. */
const OPENS = new Set(["play", "loop", "ocr", "thumbnail", "savePhoto", "docOpen", "packInstall", "mapRegionAdd", "visionAsk", "transcribe", "shareFile"]);
const onHost = (u: URL, hosts: readonly string[] = []) => u.protocol === "https:" && hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
/** The first web address in `v` (its words left out) that is on no declared host. */
const strange = (v: unknown, hosts?: readonly string[]): string | undefined => {
  if (v && typeof v === "object") { for (const [k, x] of Object.entries(v)) { const bad = ["title", "name", "text", "ask"].includes(k) ? undefined : strange(x, hosts); if (bad) return bad; } return; }
  const s = typeof v === "string" && !["data:", "blob:", "file:", "media:"].some((x) => v.trimStart().toLowerCase().startsWith(x)) ? v.replace(/[\t\n\r]/g, "").replace(/^[^!-\uffff]+/, "").replace(/\\/g, "/") : "", web = /^https?:/i.test(s) ? s : s.startsWith("//") ? `https:${s}` : ""; // as a browser reads it
  if (!web) return;
  try { const u = new URL(web); return onHost(u, hosts) ? undefined : u.hostname; } catch { return s.slice(0, 60); } // error-ok: not readable, so on no host
};
/** For a native that loads a web address: why it can't, or null. */
function reach(meta: UtopiaMeta, kind: string, args: unknown): string | null {
  if (OPENS.has(kind)) { const host = strange(args, meta.hosts); return host ? `can't reach ${host}: not in its hosts` : null; }
  if (kind !== "fetch") return null;
  let url: URL;
  try {
    url = new URL(String(isObj(args) ? args.url : args));
  } catch {
    return "fetch needs a full https:// URL";
  }
  return onHost(url, meta.hosts) ? null : `can't reach ${url.hostname}: not in its hosts`;
}
/** The host's gate for every native call: declared permission, and for a web address it loads an https URL on a declared host. Null = allowed. */
export function gate(meta: UtopiaMeta, kind: string, args: unknown): string | null {
  const need = NATIVE[kind as keyof typeof NATIVE];
  if (need === undefined) return `Unknown native ${kind}`;
  if (need && !(meta.permissions ?? []).includes(need)) return `needs a permission: ${need}`;
  if (IMPLIED.has(kind) && !permsAsked(meta).includes(kind)) return `needs a permission: ${kind}`; // called from a page: the person was never asked
  if (kind === "connector") {
    const id = String(isObj(args) ? args.use : "").split(".")[0];
    return connectorIds(meta).includes(id) ? null : `can't use connector ${id || "(none)"}: not in its connectors`;
  }
  return capGate(meta, kind, args) /* a building block's own checks on its natives (packages/capabilities) */ || reach(meta, kind, args);
}

export const utopiaCatalogSpec: CatalogSpec = {
  id: CATALOG_ID,
  components: new Set([...BASIC_COMPONENT_TYPES, ...UTOPIA_COMPONENTS, ...KIT_COMPONENTS]),
  functions: { ...basicFunctions, ...utopiaFunctions },
};

/** Arguments added to a function that was already there, where a Utopia without them keeps or shows the wrong thing instead of failing. */
const ARGS = ["arg:importIcs.date", "arg:importIcs.title", "arg:statement.skipped"];
/** Every feature this build has, by name, for `needs` and `wants`: component:Name, function:name, op:name, native:name, key:name (a `utopia` block key). A new feature joins by being in those lists. */
const kindOf = (n: string) => (utopiaCatalogSpec.components.has(n) ? "component" : n in utopiaCatalogSpec.functions ? "function" : (OPS as readonly string[]).includes(n) ? "op" : n in NATIVE ? "native" : "key");
export const CAPABILITIES: ReadonlySet<string> = new Set([...utopiaCatalogSpec.components, ...Object.keys(utopiaCatalogSpec.functions), ...OPS, ...Object.keys(NATIVE), ...KEYS.utopia].map((n) => `${kindOf(n)}:${n}`).concat(ARGS));
/** The names an app asks for (`needs` as a list, or `wants`) that this build lacks. */
export const lacking = (names: unknown): string[] => (Array.isArray(names) ? names.filter((n): n is string => typeof n === "string" && !CAPABILITIES.has(n)) : []);
/** The catalog for one app: the optional components it `wants` but this build lacks are let through (the renderer draws a note), so the app still opens. */
export const catalogFor = (meta: Partial<UtopiaMeta>): CatalogSpec => {
  const extra = lacking(meta.wants).filter((n) => n.startsWith("component:")).map((n) => n.slice(10));
  return extra.length ? { ...utopiaCatalogSpec, components: new Set([...utopiaCatalogSpec.components, ...extra]) } : utopiaCatalogSpec;
};
/** The Notion catalog (ADR 0073): Utopia's components plus the Notion views and blocks; a surface names it with its catalogId. */
export const notionCatalogSpec: CatalogSpec = { ...utopiaCatalogSpec, id: NOTION_CATALOG_ID, components: new Set([...utopiaCatalogSpec.components, ...NOTION_COMPONENT_TYPES]) };
export const CATALOG_IDS: readonly string[] = [CATALOG_ID, NOTION_CATALOG_ID];
/** The app's words in a language, English filling what it lacks. */
export const appStrings = (meta: Partial<UtopiaMeta>, lang: string): Record<string, string> => {
  const all = isObj(meta.strings) ? meta.strings : {};
  return { ...(isObj(all.en) ? all.en : {}), ...(lang !== "en" && isObj(all[lang]) ? all[lang] : {}) } as Record<string, string>;
};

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
const BUTTON_VARIANTS = ["default", "primary", "borderless", "danger"];
const TEXT_VARIANTS = ["shortText", "longText", "number", "obscured", "email", "phone", "url", "code"];
/** Component keys that would restyle chrome: type, spacing, corners and fills belong to the theme (`style`, fontSize, padding, gap, radius, backgroundColor…). */
const CHROME = /^(style|font\w*|lineHeight|letterSpacing|textAlign|padding\w*|margin\w*|gap|rowGap|columnGap|radius|border\w*|background\w*|elevation|shadow\w*|opacity)$/;
const CANVAS = [...CAP_CANVAS, "Skia", "Svg", "Sketch", "Rive", "Lottie", "VegaChart", "Embed", "Gradient"];
const TEXT_ROLES = ["text", "muted", "accent", "danger", "good", "warn", "onFill"];
const creates = (p: UtopiaPackage) => p.messages.flatMap((m) => ("createSurface" in m ? [m.createSurface] : []));
export const surfaces = (p: UtopiaPackage) => creates(p).map((s) => s.surfaceId);
/** The starting data is at the app's dataVersion, so data first saved from it (a workflow, the share sheet, a fresh install) runs no migrations. */
const SETTING_KEYS = ["label", "type", "path", "default", "options", "min", "max", "step", "unit", "hint", "run"];
/** The options an app declares that this Utopia can draw: a known type and a data path (lint says why one is left out). */
export const optionsOf = (p: UtopiaPackage): SettingField[] => (Array.isArray(p.utopia.settings) ? p.utopia.settings : []).filter((f) => isObj(f) && typeof f.label === "string" && (SETTING_TYPES as readonly unknown[]).includes(f.type) && !!parsePointer(String(f.path))?.length);
/** The app's starting data: its screens' data models, then each declared option's `default` where nothing starts there. */
export const initialData = (p: UtopiaPackage): JsonObject => {
  let d: JsonObject = Object.assign({}, ...creates(p).map((s) => s.dataModel ?? {}), dataVersionOf(p) ? { [DATA_VERSION]: dataVersionOf(p) } : {});
  for (const f of optionsOf(p)) if (f.default !== undefined && getAt(d, parsePointer(f.path)!) === undefined) d = setAt(d, parsePointer(f.path)!, f.default);
  return d;
};
/** The app's data version: a whole number, 0 when it declares none or a bad one (lint flags that). */
export const dataVersionOf = (p: UtopiaPackage) => { const v: unknown = p.utopia?.dataVersion; return Number.isInteger(v) && (v as number) > 0 ? (v as number) : 0; };
/** Its data was saved by a newer version of the app: this one may show it, never write into it. */
export const olderThan = (p: UtopiaPackage, saved: JsonObject | undefined) => dataVersionOf(p) > 0 && above(p, saved); // an app without a number may have lost it in an edit, so its data's number says nothing about it
const above = (p: UtopiaPackage, saved: JsonObject | undefined) => (Number(saved?.[DATA_VERSION]) || 0) > dataVersionOf(p);
/** Data from somebody else with a number that would shut this app over `mine`, now or once the app has its first number. */
export const tooNew = (p: UtopiaPackage, sent: JsonObject | undefined, mine: JsonObject | undefined) => above(p, sent) && sent?.[DATA_VERSION] !== mine?.[DATA_VERSION] && (dataVersionOf(p) > 0 || !!mine);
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
const fits = (t: FieldType, v: unknown): boolean => missing(v) !== undefined
  || (t === "number" ? typeof v === "number" : t === "bool" ? typeof v === "boolean"
  : t === "choice" && Array.isArray(v) ? v.every((x) => typeof x === "string")
  : typeof v === "string" && (!v || t === "text" || t === "id" || t === "longtext" || t === "choice" || (t === "date" ? isDate(v) : /^[a-z][a-z\d+.-]*:\S+$/i.test(v))));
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
export function parsePackage(input: unknown, system = false, v1 = false): UtopiaPackage {
  const { errors, pkg } = validatePackage(input, { system, v1 });
  if (errors.length) throw new Error(errors.slice(0, 20).join("\n"));
  return pkg as UtopiaPackage;
}
/**
 * The one rule set (VAL-C): install (parsePackage), utopia-check, the catalog review and the SDK all ask here, so they cannot disagree.
 * errors = check() (refuse install); warnings = lint() (install anyway, the catalog gate refuses), only when `lint` is set and there are no errors.
 */
export function validatePackage(input: unknown, o: { system?: boolean; v1?: boolean; lint?: boolean; provider?: (app: string) => UtopiaPackage | undefined; strict?: boolean } = {}): { errors: string[]; warnings: string[]; pkg: UtopiaPackage | undefined } {
  const errors = check(input, o.system ?? false, o.v1 ?? false);
  if (errors.length) return { errors, warnings: [], pkg: undefined };
  let pkg: UtopiaPackage;
  try { pkg = upgrade(input) as UtopiaPackage; } catch (e) { return { errors: [e instanceof Error ? e.message : "unreadable"], warnings: [], pkg: undefined }; }
  return { errors, warnings: o.lint ? lint(pkg, o.provider, o.strict ?? false) : [], pkg };
}
/**
 * A file downloaded from a catalog: its signature and rev are taken on the file exactly as published (spec 1 or 2), before anything converts it.
 * The published catalog may still be spec 1: that is compiled only when its signature holds and is the key that signed the index it was listed in (`by`, or a key it moved to/from);
 * any other signature, a throwaway key included, and a spec 1 file from anywhere else, are refused as ever.
 */
export function catalogFile(file: unknown, by?: string): { app: UtopiaPackage; signer: string | null | false; rev: string } {
  const signer = isObj(file) ? verify(file as Signed) : null;
  return { app: parsePackage(file, false, majorOf(file) === "1" && typeof signer === "string" && !!by && (follows(by, signer) || follows(signer, by))), signer, rev: revOf(file as object) };
}
/** Spec 2 is the only source format (ADR 0037). The runtime compiles it to its internal v1 shape; a v2 file is converted when loaded (packages/spec/src/v1to2.ts). */
export const upgrade = (input: unknown): unknown => { if (!isObj(input)) return input; if (majorOf(input) === "3") { const b = v3to2(input); if ("refuse" in b) throw new Error(b.refuse); const app = v2to1(b.app); fileOf(app, input); return app; } if (majorOf(input) !== "2") return input; const app = v2to1(input); fileOf(app, input); return app; }; // the compiled app remembers its file: signatures and revs are over that, exactly

const DEPTH = 64;
const deeper = (v: unknown, n = 0): boolean => n > DEPTH || (!!v && typeof v === "object" && Object.values(v).some((x) => deeper(x, n + 1)));

/** The `wants` of the package being checked (check runs to the end without awaiting, so one shared list is safe). */
let wantedNow: unknown[] = [];
export function check(input: unknown, system = false, v1 = false): string[] {
  try { return checkAll(input, system, v1); } catch (e) { return [`the file is malformed (${e instanceof Error ? e.message : "unreadable"}): a crafted file must be refused, not crash`]; } // fuzzed: a value of the wrong type in a place no rule names (permissions as an object, a key called toString) used to throw out of check()
}
/** `utopia.capabilities` (ADR 0036): system apps only; every `sys.<name>` native and `/$sys/<name>` read must be listed. Which names exist is the shell registry's to say (src/shell/capabilities.ts). */
function capabilityProblems(c: unknown, p: UtopiaPackage, system: boolean): string[] {
  if (!system) return ["capabilities is only for Utopia's own apps"];
  if (!Array.isArray(c) || !c.every((x) => typeof x === "string")) return ["capabilities: a list of capability names"];
  const text = JSON.stringify(p.messages) + JSON.stringify(p.utopia.actions ?? {}) + JSON.stringify(p.utopia.computed ?? {});
  const used = new Set([...text.matchAll(/"native":\s*"sys\.([^"]+)"/g), ...text.matchAll(/\/\$sys\/([A-Za-z.]+)/g)].map((m) => m[1]));
  return [...used].filter((n) => !c.includes(n)).map((n) => `capabilities: "${n}" is used but not listed`);
}
/** Topic owners on the data channel (sync/channel.ts) that are never an app. */
export const RESERVED: ReadonlySet<string> = new Set(["shell", "settings", "command", "secret", "webhook", "mcp"]);
/** `look`: page colours for light and dark, each a #rrggbb; `bg` and `text` go together. */
const lookProblems = (look: unknown): string[] => (look === undefined ? [] : !isObj(look) ? ["look: must look like {\"light\": {\"bg\": \"#ffffff\", \"text\": \"#111111\"}}"] : Object.entries(look).flatMap(([m, c]) =>
  m !== "light" && m !== "dark" ? [`look.${m}: unknown; use light and dark`] : !isObj(c) ? [`look.${m}: must be colours`]
    : [...new Set(["bg", "text", ...Object.keys(c)])].flatMap((k) => (!["bg", "text", "muted", "accent"].includes(k) ? [`look.${m}.${k}: unknown; use bg, text, muted and accent`] : /^#[0-9a-f]{6}$/i.test(String(c[k])) ? [] : [`look.${m}.${k}: must be a colour like #1b1b1b`]))));
/** `v1`: internal only, for code that builds an app in the runtime's own (v1) shape in memory; no file or import ever passes it. */
function checkAll(file: unknown, system: boolean, v1: boolean): string[] {
  if (!isObj(file)) return ["package must be a JSON object"];
  const other = otherFormat(file, system, v1);
  if (other) return other;
  const grants = v1GrantNames(file);
  const p = upgrade(file) as UtopiaPackage;
  const names = nameProblems(p);
  const newer = newerNeeded(p);
  if (newer) return [newer];
  wantedNow = isObj(p.utopia) && Array.isArray(p.utopia.wants) ? p.utopia.wants : [];
  const out = [...grants, ...names, ...idProblems(p), ...metaProblems(p, system)];
  if (!Array.isArray(p.messages) || !p.messages.length) return [...out, "messages must be a non-empty A2UI message list"];
  if (out.length) return out;
  const big = tooBig(p);
  return big ? [big] : bodyProblems(p, system);
}

/** Spec 1 and unknown versions are refused; spec 3 = v3to2, then the spec 2 checks (ADR 0065, 0048). */
function otherFormat(file: Record<string, unknown>, system: boolean, v1: boolean): string[] | null {
  const major = majorOf(file);
  if (major === "1" && !v1) return ["This app is an old format (spec 1): get it again from Discover"];
  if (major === "3") { const b = v3to2(file); return "refuse" in b ? [b.refuse as string] : checkAll(b.app, system, v1); }
  return ["1", "2"].includes(major) ? null : [`This app is spec ${JSON.stringify(file.spec)}: update Utopia to open it (this one reads spec 2)`];
}

/** Spec 2 names are W3C's; a v1 name here would not survive a round trip, so its signature would stop holding. */
function v1GrantNames(file: Record<string, unknown>): string[] {
  const grants = isObj(file.permissions) ? file.permissions.grants : undefined;
  if (majorOf(file) !== "2" || !Array.isArray(grants)) return [];
  return grants.filter((g): g is string => typeof g === "string" && Object.hasOwn(PERMISSION_V2, g)).map((g) => `permissions.grants: "${g}" is "${PERMISSION_V2[g as keyof typeof PERMISSION_V2]}" in spec 2`);
}

const nameProblems = (p: UtopiaPackage): string[] => [
  ...(typeof p.name !== "string" || !p.name ? ["name is required"] : []),
  ...(typeof p.description !== "string" ? ["description is required"] : []),
];

function newerNeeded(p: UtopiaPackage): string | null {
  if (!isObj(p.utopia)) return null;
  const needs = p.utopia.needs;
  if (typeof needs === "number" && Number.isInteger(needs) && needs > LEVEL) return "This app needs a newer Utopia";
  const unknown = lacking(needs);
  return unknown.length ? `This app needs a newer Utopia: it uses ${unknown.join(", ")}` : null;
}

const KEBAB = /^[a-z0-9][a-z0-9-]*$/;
function idProblems(p: UtopiaPackage): string[] {
  const u = isObj(p.utopia) ? p.utopia : undefined, id: unknown = u?.id;
  if (u?.v === 1 && typeof id === "string" && KEBAB.test(id)) return id === "utopia" || RESERVED.has(id) ? [`id "${id}" is Utopia's own (its system apps run as it); pick another`] : []; // reserved: never installed, imported, synced or restored
  if (typeof id === "string" && !KEBAB.test(id)) return [`utopia.id ${JSON.stringify(id).slice(0, 60)} must be small letters, digits and dashes, like my-counter`];
  return ['utopia needs an "id" of small letters, digits and dashes, like my-counter'];
}

/** What can be said before the screens are read. */
function metaProblems(p: UtopiaPackage, system: boolean): string[] {
  const u = p.utopia;
  const own = isObj(u) ? [
    ...(u.about !== undefined ? aboutProblems(u.about) : []),
    ...(u.capabilities !== undefined ? capabilityProblems(u.capabilities, p, system) : []),
    ...unsupportedData(u),
  ] : [];
  return [...own, ...unsupportedRepeats(u)]; // a file with no "utopia" at all throws here, and check() refuses it as malformed
}
/** v2to1 marks what a v1 field cannot hold (packages/spec/src/v1to2.ts). */
const unsupportedData = (u: UtopiaMeta): string[] =>
  [...JSON.stringify([u.lists, u.settings]).matchAll(/\((?:list: unsupported |unsupported: )([^)]*)\)/g)].map((m) => `data: the JSON Schema keyword ${m[1]} can't be applied by this Utopia, so the app is refused rather than run without it`);
/** v2to1 keeps an RRULE it cannot say exactly. */
const unsupportedRepeats = (u: UtopiaMeta): string[] => (Array.isArray(u.schedule) ? u.schedule : []).flatMap((s: unknown, i) =>
  isObj(s) && typeof s.rrule === "string" ? [`schedule ${i}: the repeat "${s.rrule.slice(0, 60)}" is more than this Utopia can run (hourly, daily or weekly on set days, monthly on the 1st, at a time), so the app is refused rather than run differently`] : []);

function tooBig(p: UtopiaPackage): string | null {
  if (deeper(p)) return `the file is nested more than ${DEPTH} levels deep`; // fuzzed: 5,000 levels passed check() and then overflowed the stack in rev() and signing
  const size = kb(p), maxKB = lower("fileKB", LIMITS.fileKB);
  return size > maxKB ? `the file is ${size} KB; the limit is ${maxKB} KB: split the app, or load big starting data from a file at run time` : null;
}

type Checked = { p: UtopiaPackage; system: boolean; processor: MessageProcessor; ids: string[]; actions: Record<string, unknown>; whole: boolean; start: ReturnType<typeof initialData> };
function bodyProblems(p: UtopiaPackage, system: boolean): string[] {
  const processor = new MessageProcessor({ catalogs: [catalogFor(isObj(p.utopia) ? p.utopia : {}), notionCatalogSpec], limits: { componentsPerSurface: 400 } });
  const packs = blocksProblems(p.utopia.blocks, utopiaCatalogSpec.components); // component packs (renderer/blocks.ts), then expand each block into built-in components so the rest checks what renders
  const a2ui = processor.process(expandMessages(p.messages, blockMap(p.utopia.blocks))).map((e) => `A2UI ${e.path ?? ""}: ${e.message}`);
  const ids = processor.surfaceIds();
  const actions = isObj(p.utopia.actions) ? p.utopia.actions : {};
  const whole = p.messages.every(isObj), start = whole ? initialData(p) : {}; // the starting data is inside the file, so the file limit already bounds it
  const c = { p, system, processor, ids, actions, whole, start } as Checked;
  return [...packs, ...a2ui, ...(ids.length ? [] : ["no createSurface message"]), ...BODY_CHECKS.flatMap((rule) => rule(c))];
}

const permissionNames = ({ p }: Checked) => (p.utopia.permissions ?? []).filter((x) => !PERMISSIONS.includes(x)).map((x) => `unknown permission ${x}`);
function useProblem(u: unknown): string[] {
  const s = String(u);
  if (s.includes("/")) return /^[a-z0-9][a-z0-9-]*\/[A-Za-z0-9_]+$/.test(s) ? [] : [`uses: "${u}" must look like "food/meals"`];
  return DATA_TOOL_IDS.has(s) || !toolInfo().length || toolInfo().some((t) => t.id === u) ? [] : [`uses: no tool "${u}" (a tool is like "pdf.merge"; another app's data is like "food/meals")`];
}
const useProblems = ({ p }: Checked) => (p.utopia.uses ?? []).flatMap(useProblem);
const topicProblems = ({ p }: Checked) => (["reads", "writes", "subscribes"] as const).flatMap((k) =>
  (p.utopia[k] ?? []).filter((t) => !/^[a-z0-9][a-z0-9-]*\.([A-Za-z0-9_-]+|\*)$/.test(String(t))).map((t) => `${k}: "${t}" must be a topic like "food.meals" or "food.*"`));
const replaceProblems = ({ p }: Checked) => (p.utopia.replaces ?? []).filter((r) => !KEBAB.test(String(r)) || r === p.utopia.id).map((r) => `replaces: "${r}" must be another app's kebab id`);
const hostProblems = ({ p }: Checked) => [
  ...(p.utopia.hosts ?? []).filter((h) => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(String(h))).map((h) => `hosts: "${h}" must be a hostname like "openlibrary.org"`),
  ...(p.utopia.hosts?.length && !(p.utopia.permissions ?? []).includes("web") ? ['hosts need permission "web"'] : []),
];
const targetRules = ({ p }: Checked) => (p.utopia.targets !== undefined ? targetProblems(p.utopia.targets) : []);
function connectorRules({ p }: Checked): string[] {
  if (p.utopia.connectors === undefined) return [];
  if (!Array.isArray(p.utopia.connectors)) return ["connectors must be a list"];
  const each = p.utopia.connectors.flatMap((c, i) => (typeof c !== "string" ? connectorProblems(c, `connectors[${i}]`) : KEBAB.test(c) ? [] : [`connectors: "${c}" must be a connector id like "notion"`]));
  const seen = connectorIds(p.utopia);
  return [...each, ...(new Set(seen).size !== seen.length ? ["connectors: each id once"] : []), ...(seen.length && !(p.utopia.permissions ?? []).includes("web") ? ['connectors need permission "web"'] : [])];
}
const rowReads = (rule: unknown) => reads(rule).filter((r) => r.startsWith("/$row/")).map((r) => r.slice(6).split("/")[0]);
function modelRules({ p, start }: Checked): string[] {
  if (p.utopia.model === undefined) return [];
  const bad = modelProblems(p.utopia.model, (k) => shapeOf(p, k), rowReads);
  if (bad.length) return bad;
  return Object.keys(p.utopia.model).flatMap((key) => rowsOf(start[key]).flatMap((row) => // the starting data holds together
    flat(problems(modelOf(p.utopia), start, key, row, { was: row, test: () => true })).map((e) => `model ${key}: starting item ${String(row.id ?? "")}: ${e}`)));
}
const lookRules = ({ p }: Checked) => lookProblems(p.utopia.look);
const keyRules = ({ p }: Checked) => keysProblems(p.utopia.keys, p.utopia.actions);
const sessionRules = ({ p, start }: Checked) => sessionProblems(p.utopia.session, p.utopia.actions, JSON.stringify([p.messages, p.utopia.computed, p.utopia.actions, p.utopia.functions]).includes('"@call":"session'), isObj(p.utopia.lists) ? { ...p.utopia.lists, ...start } : start);
const shareProblems = ({ p }: Checked) => (p.utopia.shares ?? []).filter((k) => !/^[A-Za-z0-9_]+$/.test(String(k))).map((k) => `shares: "${k}" must be a top-level data key`);

type Def = Record<string, any>; // a component before it is known to be well formed
/** Every component a definition points at. */
function refsOf(def: Def): unknown[] {
  const tabs = Array.isArray(def.tabs) ? def.tabs.map((t: unknown) => (t as { child?: unknown }).child) : [];
  const refs = [def.child, def.trigger, def.content, ...(Array.isArray(def.children) ? def.children : []), ...tabs];
  return isObj(def.children) ? [...refs, def.children.componentId] : refs;
}
function eventProblem(def: Def, actions: Record<string, unknown>, at: string): string[] {
  const ev = isObj(def.action) && isObj(def.action.event) ? def.action.event.name : undefined;
  return ev !== undefined && (typeof ev !== "string" || (!actions[ev] && ev !== "go" && ev !== "back")) ? [`${at}: event "${String(ev)}" has no utopia.actions entry`] : [];
}
function componentProblems({ p, actions }: Checked, components: Def, at: string, def: Def): string[] {
  const own = specOf(def.component)?.check?.(def, { at, meta: p.utopia, suggest }) ?? []; // a building block's own checks (packages/capabilities)
  const absent = refsOf(def).filter((r) => r !== undefined && !(typeof r === "string" && components[r])).map((r) => `${at}: references missing component ${JSON.stringify(r)}`);
  return [...own, ...absent, ...eventProblem(def, actions, at)];
}
function surfaceProblems(c: Checked, id: string): string[] {
  const s = c.processor.getSurface(id)!;
  return [
    ...(CATALOG_IDS.includes(s.catalogId ?? "") ? [] : [`surface ${id}: catalogId must be "${CATALOG_ID}" or "${NOTION_CATALOG_ID}"`]),
    ...(s.components.root ? [] : [`surface ${id}: needs a component with id "root"`]),
    ...Object.entries(s.components).flatMap(([cid, def]) => componentProblems(c, s.components, `surface ${id} component ${cid}`, def as Def)),
  ];
}
const screenProblems = (c: Checked) => c.ids.flatMap((id) => surfaceProblems(c, id));
function actionProblems({ p, system, ids, actions }: Checked): string[] {
  const out: string[] = [];
  for (const [name, ops] of Object.entries(actions)) {
    if (name === "go" || name === "back") out.push(`action ${name}: "${name}" is built in (navigation); pick another name`);
    checkOps(ops, `action ${name}`, ids, p.utopia.permissions ?? [], out, system);
  }
  return out;
}
const sysPathProblems = ({ p, system, whole }: Checked) => (system || !whole ? [] : dataPaths(p, true)).filter(([path]) => /^\/\$sys(\/|\$\{|$)/.test(path)).map(([path, at]) => `${at}: ${path}: /$sys is only for Utopia's own apps`);
/** A schedule runs without the screen, so never a picker or prompt nobody is there to answer. */
function scheduledRun(actions: Checked["actions"], s: unknown, i: number): string[] {
  const run = isObj(s) ? s.run : undefined, screen = typeof run === "string" && Object.hasOwn(actions, run) ? needsScreen(actions[run] as Op[]) : null;
  const names = Object.keys(actions), hint = names.length ? suggest(String(run), names) : "add it to actions";
  if (screen === null) return [`schedule ${i}: run ${typeof run === "string" ? `"${run}" isn't one of its actions` : "must name one of its actions"}; ${hint}`];
  return screen ? [`schedule ${i}: ${String(run)} uses ${screen}, which needs the app on screen; a schedule runs without it`] : [];
}
const scheduleRuns = ({ p, actions }: Checked) => (Array.isArray(p.utopia.schedule) ? p.utopia.schedule : []).flatMap((s: unknown, i) => scheduledRun(actions, s, i));
const functionRules = ({ p }: Checked) => functionProblems(p.utopia.functions);
const loopProblem = (loop: string[]) => `computed: ${loop.length > 1 ? `${loop.slice(0, -1).join(", ")} and ${loop.at(-1)} read each other` : `${loop[0]} reads itself`}`;
const computedProblems = ({ p }: Checked) => [
  ...Object.keys(p.utopia.computed ?? {}).filter((path) => !parsePointer(path)?.length).map((path) => `computed: bad path ${path}`),
  ...computedOrder(isObj(p.utopia.computed) ? p.utopia.computed : {}).loops.map(loopProblem), // no order gives each a fresh value
];
const widgetPaths = ({ p }: Checked) => (p.utopia.widget ?? []).flatMap((w) => [w?.value, w?.of]).filter((ptr) => ptr !== undefined && !parsePointer(ptr)?.length).map((ptr) => `widget: bad path ${String(ptr)}`);
const contributeRules = ({ p, actions }: Checked) => contributesProblems(p.utopia.contributes, surfaces(p), Object.keys(actions), FIELD_TYPES, TYPE_IDS, CATEGORIES);
function pathProblem(start: Checked["start"], roots: string[], [path, at, listOp]: [path: string, at: string, listOp?: string]): string[] {
  const seg = parsePointer(path);
  if (!seg?.length) return []; // a bad path is reported above
  const cur = getAt(start, seg);
  if (!roots.includes(seg[0])) {
    const near = nearest(seg[0], roots);
    return [`${at}: ${path}: "${seg[0]}" isn't in the starting data or computed; ${near ? `did you mean ${near}?` : "add it to a dataModel"}`];
  }
  return listOp && cur != null && !Array.isArray(cur) ? [`${at}: ${listOp} needs a list at ${path}, but it starts as ${JSON.stringify(cur).slice(0, 40)}`] : [];
}
/** Every path starts at data the app has (or computes), so a typo fails here instead of showing blank; a list op meets a list or nothing yet. */
function dataPathProblems({ p, whole, start }: Checked): string[] {
  const roots = [...Object.keys(start), ...Object.keys(p.utopia.computed ?? {}).flatMap((k) => parsePointer(k)?.slice(0, 1) ?? [])];
  return (whole ? dataPaths(p) : []).flatMap((row) => pathProblem(start, roots, row));
}
/** In the order their messages are listed. */
const BODY_CHECKS: ((c: Checked) => string[])[] = [
  permissionNames, useProblems, topicProblems, replaceProblems, hostProblems, targetRules, connectorRules, modelRules, lookRules, keyRules, sessionRules, shareProblems,
  screenProblems, actionProblems, sysPathProblems, scheduleRuns, functionRules, computedProblems, widgetPaths, contributeRules, dataPathProblems,
];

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
  const see = (path: unknown, at: string, listOp?: string) => void (typeof path === "string" && path.startsWith("/") && (all || (!path.includes("${") && !/^\/\$(apps|event|sys|row|model|me)(\/|$)/.test(path))) && out.push([path, at, listOp]));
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
    const skip = specOf(isObj(def) ? def.component : undefined)?.noRefs ?? [];
    refs(skip.length ? { ...(def as object), ...Object.fromEntries(skip.map((k) => [k, undefined])) } : def, at); // a block's own data (a game's rules read its own state, /self, /v/…) isn't a path into the app's
    if (isObj(def) && isObj(def.children)) see(def.children.path, at); // a List's rows
  }
  return out;
}

/** The permissions an app's ops can use: from each native op's NATIVE entry, "ai" for ask, and "web" for hosts. "flows" is read by the Workflows app, not by ops. */
export function neededPerms(p: UtopiaPackage): Set<string> {
  const need = new Set<string>(p.utopia.hosts?.length || connectorIds(p.utopia).length ? ["web"] : []);
  const shown = JSON.stringify(p.messages);
  for (const c of CAP_COMPONENTS) if (c.permission && shown.includes(`"component":"${c.name}"`)) need.add(c.permission); // e.g. the AR scene opens the camera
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
/** Text into a field of a declared type (an AI answer, a CSV cell): "1,200" and "Rs. 1,200" are 1200 ("007" is not a number, and an `id` is never one), a cell that is a missing-value marker ({"missing":"unknown"}) is that marker, "yes" is true, "[…]" a choice list; anything else stays as it came. */
export function coerce(v: unknown, t: string | undefined, hint?: NumberHint): unknown {
  if (typeof v !== "string") return v;
  const s = v.trim();
  if (t === "number" && !/^-?0\d/.test(s)) { const n = parseNumber(s, hint); if (n !== null) return n; }
  if (/^\{\s*"missing"/.test(s)) try { const m = JSON.parse(s); if (missing(m) && missing(m) !== "unset") return m; } catch { /* plain text */ }
  if (t === "bool") return /^(yes|true)$/i.test(s) ? true : /^(no|false)$/i.test(s) ? false : v;
  if (t === "choice" && s.startsWith("[")) try { const a = JSON.parse(s); if (Array.isArray(a)) return a; } catch { /* plain text */ }
  return v;
}

/** Saved data without what is mounted at run time: other apps' shared data (`$apps`), the app's own words (`$t`), that its lock was opened (`$open`: it asks at every opening) and the declared model (`$model`, read by the model functions). */
export const ownData = (d: JsonObject): JsonObject => { const { $apps: _a, $me: _me, $t: _t, $model: _m, $session: _s, $open: _o, ...own } = d; return own; };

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
  reads: [...(u.reads ?? []), ...(u.uses ?? []).filter((x) => x.includes("/")).map((x) => x.replace("/", "."))],
  writes: u.writes ?? [],
  subscribes: u.subscribes ?? [],
});
/** True when the manifest asks for anything of the channel (so the app waits for the consent screen). */
export const asksAny = (u: Partial<UtopiaMeta>) => pastes(u) || Object.values(asks(u)).some((l) => l.length);
/** The methods an app's own connections use that change things, each as "connection: METHOD". */
const changes = (u: Partial<UtopiaMeta>) => (Array.isArray(u.connectors) ? u.connectors : []).flatMap((c) => (isObj(c) && isObj(c.ops) ? [...new Set(Object.values(c.ops).map((o) => String((isObj(o) && o.method) || "GET").toUpperCase()))].filter((m) => m !== "GET").map((m) => `${connectorAsks({ connectors: [c] } as Partial<UtopiaMeta>)[0]}: ${m}`) : []));
/** What `next` may touch that `old` couldn't: permissions, web hosts, other apps' data. */
export const extraAsks = (old: Partial<UtopiaMeta>, next: Partial<UtopiaMeta>) => {
  const extra = (k: "hosts" | "uses" | "reads" | "writes" | "subscribes" | "shares") => ((next[k] ?? []) as string[]).filter((x) => !((old[k] ?? []) as string[]).includes(x));
  const had0 = permsAsked(old), permissions = permsAsked(next).filter((x) => !had0.includes(x));
  const ran = new Set((old.schedule ?? []).map((s) => JSON.stringify(s))), timed = (next.schedule ?? []).filter((s) => !ran.has(JSON.stringify(s))); // runs on its own: a new or changed time asks again
  const had = new Set(connectorAsks(old)), moved = connectorAsks(next).filter((c) => !had.has(c)); // an own connector that moved host asks again
  const could = new Set(changes(old)), connectors = [...moved, ...changes(next).filter((c) => !could.has(c) && !moved.some((m) => c.startsWith(`${m}: `)))]; // one that starts changing things too
  return { permissions, hosts: extra("hosts"), uses: extra("uses"), reads: extra("reads"), writes: extra("writes"), subscribes: extra("subscribes"), shares: extra("shares"), schedule: timed, connectors };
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

/** Calls of functions nothing provides (screens, actions, computed values, `${fn()}` text): they work out to nothing, silently. */
export function unknownFunctions(p: UtopiaPackage): string[] {
  const known = new Set(["@index", ...Object.keys(catalogFor(p.utopia).functions), ...Object.keys(isObj(p.utopia.functions) ? p.utopia.functions : {})]), found = new Set<string>();
  const see = (name: string) => void (known.has(name) || found.add(name));
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!isObj(v)) return;
    const call = v["@call"], text = isObj(v.args) ? v.args.value : undefined;
    if (typeof call === "string") see(call);
    if (call === "formatString" && typeof text === "string") for (const m of text.replace(/\\\$\{/g, "").matchAll(/\$\{\s*(@?[\p{L}_][\p{L}\p{N}_]*)\s*\(/gu)) see(m[1]);
    const skip = specOf(v.component)?.noRefs ?? []; // a block's own rules have their own functions
    for (const [k, x] of Object.entries(v)) if (!skip.includes(k)) walk(x);
  };
  creates(p).forEach((s) => isObj(s) && walk(s.components));
  [p.utopia.actions, p.utopia.computed, p.utopia.functions].forEach(walk);
  return [...found];
}
/** Starting lists an app marks as real content, each new person's from the start (`x-utopia-real`, docs/reference/app-file.md). Told by that key, not a format field: an older Utopia keeps the rows as it did. */
const realLists = (p: UtopiaPackage) => listOf((p.utopia as Dict)["x-utopia-real"]);
/** What only a person's own rows hold: people, money, a day, a result. A name in a list, or a value of that kind. */
const PERSONAL = /^(people|persons?|members|contacts|clients|customers|kids|students|friends|players|who|owner|by|email|phone|amount|price|cost|balance|budget|limit|paid|spent|kg|weight|pr|e1rm|prdate|score|streak|runs|last|date|due|at)$/i;
const ownRow = (r: Dict) => Object.entries(r).find(([f, v]) => v && (PERSONAL.test(f) || (typeof v === "string" && /^(\d{4}-\d\d-\d\d\b|\S+@\S+\.\w+$|\+\d[\d ]{6,}$)/.test(v))))?.[0];
/** Lists with starting rows that neither `sample` nor the app's own mark names: kept as real content. utopia-check says so, in case they were meant as demo data. */
export const rowLists = (p: UtopiaPackage): string[] =>
  Object.entries(initialData(p)).filter(([k, v]) => !k.startsWith("$") && !(p.utopia.sample ?? []).includes(k) && !realLists(p).includes(k) && Array.isArray(v) && v.length > 0 && v.every((r) => isObj(r) && typeof r.id === "string")).map(([k]) => k);
export const unmarkedLists = (p: UtopiaPackage): string[] => [
  ...rowLists(p).map((k) => `${k}: this list is kept as real content, rows and all; mark it sample (utopia.data.sample) if it is demo data`),
  ...realLists(p).flatMap((k) => { const rows = listOf(initialData(p)[String(k)]).filter(isObj), f = PERSONAL.test(String(k)) ? k : rows.map(ownRow).find(Boolean); return !rows.length || (p.utopia.sample ?? []).includes(String(k)) ? [`${k}: x-utopia-real names a list with no starting rows, or one that is sample too`] : f ? [`${k}: marked as real content (x-utopia-real), but "${f}" reads as somebody's own entry; leave it out or mark the list sample`] : []; }),
];

type Linted = { p: UtopiaPackage; data: ReturnType<typeof initialData>; provider?: (app: string) => UtopiaPackage | undefined; strict: boolean };
type Dict = Record<string, unknown>;
const record = (v: unknown): Dict => (isObj(v) ? v : {});
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const short = (v: unknown) => JSON.stringify(v)?.slice(0, 40);

/** A warning, never a refusal: a big real app still installs. */
function sizeWarnings({ p }: Linted): string[] {
  const nAct = Object.keys(record(p.utopia.actions)).length, nFn = Object.keys(record(p.utopia.functions)).length;
  return [
    ...(nAct > LIMITS.actions ? [`${nAct} actions; past ${LIMITS.actions} the action list is hard to read: split the app into child apps`] : []),
    ...(nFn > LIMITS.functions ? [`functions: ${nFn}; past ${LIMITS.functions} they are hard to read: fold similar ones together`] : []),
  ];
}
const keyWarnings = ({ p }: Linted) => Object.keys(p.utopia).filter((k) => !(KEYS.utopia.includes(k) || k === "capabilities" || isExtensionKey(k)))
  .map((k) => `utopia: unknown key "${k}"; ${suggest(k, KEYS.utopia)}${nearest(k, KEYS.utopia) ? "" : `; a key of your own is named x-<you>-${k} or com.example.${k}`}`);

/** What runs each action: a button, a schedule, an option, a shortcut, another action. */
function triggered(p: UtopiaPackage): Set<unknown> {
  const events = new Set<unknown>();
  JSON.stringify(expandMessages(p.messages, blockMap(p.utopia.blocks)), (_, v) => (isObj(v) && isObj(v.event) && events.add(v.event.name), v)); // every component's event (an action, a Board's open…), blocks' too, at any depth
  const named = (rows: unknown, key: string) => listOf(rows).filter(isObj).forEach((r) => events.add(r[key]));
  named(p.utopia.schedule, "run"); // a schedule triggers its run
  named(p.utopia.settings, "run"); // so does a changed option
  named(record(p.utopia.contributes).shortcuts, "action"); // a widget or voice shortcut runs the action
  JSON.stringify(p.utopia.actions, (_, v) => (isObj(v) && typeof v.call === "string" && events.add(v.call), v)); // an action another calls is triggered
  return events;
}
function extraOpKeys(op: Op, at: string, migration: boolean): string[] {
  const kind = OPS.find((k) => k in op);
  if (!kind) return [];
  const extra = Object.keys(op).filter((k) => !(k === kind || KEYS[kind].includes(k))).map((k) => `${at}: ${kind} has no "${k}"; ${suggest(k, KEYS[kind])}`);
  return migration && !DATA_OPS.includes(kind) ? [...extra, `${at}: a migration only changes data, so ${kind} fails it; use ${DATA_OPS.join(", ")}`] : extra;
}
const emptiesList = ({ data }: Linted, op: Op) => typeof op.remove === "string" && !("id" in op) && op.all !== true && Array.isArray(getAt(data, parsePointer(op.remove) ?? []));
/** A repeat worked out at run time is checked then. */
function badRepeat(op: Op, at: string): string[] {
  const rep = op.native === "notify" && isObj(op.args) ? op.args.repeat : undefined;
  if (rep === undefined || isObj(rep) || String(rep).includes("${") || repeatOf(rep)) return [];
  return [`${at}: notify repeat ${JSON.stringify(rep).slice(0, 40)} isn't known, so it fires once; use day, week, month, year or weekdays like ["mon","thu"]`];
}
const badCall = (p: UtopiaPackage, op: Op, at: string) => (typeof op.call === "string" && !Object.hasOwn(record(p.utopia.actions), op.call) ? [`${at}: call "${op.call}" isn't one of its actions`] : []);
function opWarnings(c: Linted, ops: Op[], at: string, migration: boolean): string[] {
  return ops.flatMap((op, i) => {
    if (!isObj(op)) return []; // check() names it
    const here = `${at} op ${i}`;
    return [
      ...extraOpKeys(op as Op, here, migration),
      ...(emptiesList(c, op as Op) ? [`${here}: remove without "id" empties the whole list; add "all": true if that's meant`] : []),
      ...badRepeat(op as Op, here),
      ...badCall(c.p, op as Op, here),
      ...["then", "else", "do"].filter((b) => Array.isArray((op as Dict)[b])).flatMap((b) => opWarnings(c, (op as Dict)[b] as Op[], `${here} ${b}`, migration)),
    ];
  });
}
function actionWarnings(c: Linted): string[] {
  const events = triggered(c.p);
  return Object.entries(record(c.p.utopia.actions)).flatMap(([name, ops]) => [...(events.has(name) ? [] : [`action ${name}: no button triggers it`]), ...opWarnings(c, ops as Op[], `action ${name}`, false)]);
}
const ID_LIKE = /(^|_)(zip|postal|postcode|account|acct|phone|tel|pin|isbn|ean|upc|sku|barcode|ssn|iban|code|ref|reference|number|no)$|(zip|postcode|isbn|barcode)/i;
const identifierWarnings = ({ p }: Linted) => Object.entries(record(p.utopia.lists)).flatMap(([key, fields]) =>
  Object.entries(record(fields)).filter(([f, t]) => t === "number" && ID_LIKE.test(f)).map(([f]) => `lists ${key}: ${f} looks like an identifier; type "id" keeps leading zeros and is never summed (a "number" is for amounts)`));

/** The lists some action adds to or patches, and whether it submits the record. */
function listWrites(ops: unknown): { list: string; submit: boolean }[] {
  return listOf(ops).filter(isObj).flatMap((op) => {
    const own = (["add", "patch"] as const).flatMap((k) => {
      const seg = typeof op[k] === "string" ? parsePointer(op[k] as string) : null;
      return seg?.length === 1 ? [{ list: seg[0], submit: op.submit === true }] : [];
    });
    return [...own, ...["then", "else", "do"].flatMap((b) => listWrites(op[b]))];
  });
}
function draftWarnings({ p }: Linted): string[] {
  const model = modelOf(p.utopia);
  const all = Object.values(record(p.utopia.actions)).flatMap(listWrites);
  const has = (key: string, submit: boolean) => all.some((w) => w.list === key && w.submit === submit);
  return Object.entries(isObj(p.utopia.model) ? model : {})
    .filter(([key, m]) => isObj(m) && (m.required?.length || m.checks?.length) && has(key, false) && !has(key, true))
    .map(([key]) => `model ${key}: it has required fields or checks, but no action saves it with "submit": true, so they never run and every record stays a draft`);
}
const widgetWarnings = ({ p }: Linted) => ((p.utopia.widget?.length ?? 0) > 3 ? ["widget: the home screen shows only the first 3 entries"] : []);

/** A changed option's action runs without the screen, like a schedule's. */
function settingRun(acts: Dict, run: unknown, at: string): string[] {
  if (run === undefined) return [];
  const screen = typeof run === "string" && Object.hasOwn(acts, run) ? needsScreen(acts[run], acts) : null;
  if (screen === null) return [`${at}: run ${short(run)} isn't one of its actions`];
  return screen ? [`${at}: run ${String(run)} uses ${screen}, which needs the app on screen; it runs without it`] : [];
}
/** An older or newer Utopia draws what it can read; this says what it can't. */
const SETTING_RULES: [(f: Dict) => boolean, (f: Dict) => string][] = [
  [(f) => typeof f.label !== "string" || !f.label.trim(), () => "needs a label"],
  [(f) => !(SETTING_TYPES as readonly unknown[]).includes(f.type), (f) => `type ${short(f.type)} isn't known; use ${SETTING_TYPES.join(", ")}`],
  [(f) => typeof f.path !== "string" || !parsePointer(f.path)?.length, () => `path must be a data path like "/cfg/mins"`],
  [(f) => f.type === "choice" && !(Array.isArray(f.options) && f.options.length), () => "a choice needs options"],
  [(f) => f.type === "time" && f.default !== undefined && !HHMM.test(String(f.default)), () => `a time's default looks like "07:30"`],
];
function oneSetting(acts: Dict, f: unknown, i: number): string[] {
  const at = `settings ${i}`;
  if (!isObj(f)) return [`${at}: must be an object`];
  return [
    ...Object.keys(f).filter((k) => !SETTING_KEYS.includes(k)).map((k) => `${at}: unknown key "${k}"; ${suggest(k, SETTING_KEYS)}`),
    ...SETTING_RULES.filter(([bad]) => bad(f)).map(([, say]) => `${at}: ${say(f)}`),
    ...settingRun(acts, f.run, at),
  ];
}
function settingWarnings({ p }: Linted): string[] {
  const sett: unknown = p.utopia.settings, acts = record(p.utopia.actions);
  const shape = sett !== undefined && !Array.isArray(sett) ? ['settings: must be a list like [{"label": "Focus minutes", "type": "number", "path": "/cfg/mins"}]'] : [];
  return [...shape, ...listOf(sett).flatMap((f, i) => oneSetting(acts, f, i))];
}
function categoryWarnings({ p }: Linted): string[] {
  const cat = p.utopia.category;
  return cat !== undefined && categoryOf(p) === "Other" ? [`category: unknown category ${JSON.stringify(cat)}; ${suggest(String(cat), CATEGORIES)}`] : [];
}
function permissionWarnings({ p }: Linted): string[] {
  const need = neededPerms(p);
  return (p.utopia.permissions ?? []).filter((x) => !(x === "flows" || need.has(x) || !(PERMISSIONS as readonly string[]).includes(x))).map((x) => `permission ${x}: no op needs it; remove it`);
}
function needsWarnings({ p }: Linted): string[] {
  const needs: unknown = p.utopia.needs;
  if (needs === undefined || (Array.isArray(needs) ? needs.every((n) => typeof n === "string") : Number.isInteger(needs) && (needs as number) >= 0)) return [];
  return [`needs: must be a whole number, 0 or more, or a list of feature names like "component:Gauge", not ${short(needs)}`];
}
function wantsWarnings({ p }: Linted): string[] {
  const wants: unknown = p.utopia.wants;
  if (wants === undefined || (Array.isArray(wants) && wants.every((n) => typeof n === "string" && /^(component|function|op|native|key):\S+$/.test(n)))) return [];
  return ['wants: must be a list of feature names like "component:Gauge" or "native:nfc"'];
}
const isTextTable = (l: unknown) => isObj(l) && Object.values(l).every((v) => typeof v === "string");
function stringWarnings({ p }: Linted): string[] {
  const words: unknown = p.utopia.strings;
  if (words === undefined) return [];
  if (!isObj(words) || !Object.values(words).every(isTextTable)) return ['strings: must look like {"en": {"key": "text"}, "de": {"key": "Text"}}'];
  const en = words.en;
  if (!isObj(en)) return [];
  return Object.entries(words).flatMap(([l, t]) => Object.keys(record(t)).filter((k) => !(k in en)).map((k) => `strings.${l}.${k}: English has no "${k}" (the fallback); add it to "en"`));
}
function versionWarnings({ p }: Linted): string[] {
  const dv: unknown = p.utopia.dataVersion, migs: unknown = p.utopia.migrations;
  return [
    ...(dv !== undefined && !(Number.isInteger(dv) && (dv as number) >= 0) ? [`dataVersion: must be a whole number, 0 or more, not ${short(dv)}`] : []),
    ...(migs !== undefined && !isObj(migs) ? ['migrations: must look like {"<version>": [ops]}'] : []),
  ];
}
function versionKey(p: UtopiaPackage, k: string): string[] {
  if (!/^[1-9]\d*$/.test(k)) return [`migrations ${k}: "${k}" isn't a whole-number version, so it never runs`];
  return +k > dataVersionOf(p) ? [`migrations ${k}: it's above dataVersion (${dataVersionOf(p)}), so it never runs`] : [];
}
/** Install never fails on these: a bad migration fails on open and keeps the data. */
function oneMigration(c: Linted, k: string, ops: unknown, hard = false): string[] {
  const at = `migrations ${k}`, out = versionKey(c.p, k);
  if (isStepList(ops)) return hard && !migrateData({ $version: +k - 1 }, { version: +k, steps: { [k]: ops } }).ok ? [...out, `${at}: it has a step that can't run`] : out; // declarative steps (spec/src/migrate.ts) hold no ops to check
  checkOps(ops, at, surfaces(c.p), c.p.utopia.permissions ?? [], out);
  return Array.isArray(ops) && !hard ? [...out, ...opWarnings(c, ops as Op[], at, true)] : out;
}
export const migrationWarnings = (c: Linted, was?: { migrations?: unknown }) => Object.entries(record(c.p.utopia.migrations)).flatMap(([k, ops]) => (was && JSON.stringify(record(was.migrations)[k]) === JSON.stringify(ops) ? [] : oneMigration(c, k, ops, !!was))); // `was`: only the new or changed steps, and only why they can't run

function scheduleDays(s: Dict, at: string): string[] {
  if (s.days === undefined) return [];
  if (s.every === "month") return [`${at}: a month runs on the 1st, so days are left out`];
  return Array.isArray(s.days) && repeatOf(s.days) ? [] : [`${at}: days must be weekdays like ["mon","thu"], so it never runs`];
}
/** A newer Utopia's entry still installs; this one skips what it can't read. */
function oneScheduled(s: unknown, i: number): string[] {
  if (!isObj(s)) return []; // check() names it
  const at = `schedule ${i}`;
  return [
    ...Object.keys(s).filter((k) => !KEYS.schedule.includes(k)).map((k) => `${at}: unknown key "${k}"; ${suggest(k, KEYS.schedule)}`),
    ...(s.every !== undefined && !(EVERY as readonly unknown[]).includes(s.every) ? [`${at}: every ${short(s.every)} isn't known, so it never runs; use ${EVERY.join(", ")}`] : []),
    ...(s.at !== undefined && !HHMM.test(String(s.at)) ? [`${at}: at ${short(s.at)} isn't a time like "07:30", so it never runs`] : []),
    ...scheduleDays(s, at),
  ];
}
function scheduleWarnings({ p }: Linted): string[] {
  const sch: unknown = p.utopia.schedule;
  const shape = sch !== undefined && !Array.isArray(sch) ? ['schedule: must look like [{"run": "<action>", "every": "day", "at": "HH:MM"}]'] : [];
  return [...shape, ...listOf(sch).flatMap(oneScheduled)];
}
const authorWarnings = ({ p, strict }: Linted) => [...a11y(p), ...authoringLint(p, strict)];
function functionWarnings({ p }: Linted): string[] {
  const names = Object.keys(catalogFor(p.utopia).functions);
  return unknownFunctions(p).map((f) => `unknown function "${f}": it shows nothing; ${suggest(f, [...names, ...Object.keys(p.utopia.functions ?? {})])}`);
}
/** A read of another app's list: its key and the fields this app names must exist there (skipped when the provider isn't known). */
function useWarnings({ p, provider }: Linted, u: unknown): string[] {
  const [app, key] = String(u).split("/"), prov = provider?.(app);
  if (!prov || !key) return [];
  if (!(prov.utopia.shares ?? []).includes(key)) return [`uses ${u}: ${prov.name} doesn't share "${key}"`];
  const shape = shapeOf(prov, key);
  if (!shape) return [];
  return [...readsOf(p, app, key)].filter((f) => !Object.hasOwn(shape, f)).map((f) => `uses ${u}: reads "${f}", which ${prov.name}'s ${key} doesn't have; ${suggest(f, Object.keys(shape))}`);
}
const usesWarnings = (c: Linted) => (c.p.utopia.uses ?? []).flatMap((u) => useWarnings(c, u));

const drawn = (p: UtopiaPackage) => creates(p).flatMap((s) => (isObj(s) && Array.isArray(s.components) ? (s.components as unknown[]) : [])).filter(isObj) as Dict[];
/** An unknown TextField variant shows as plain text. */
const variantWarnings = ({ p }: Linted) => drawn(p).flatMap((d) => ([["TextField", TEXT_VARIANTS, "plain text"], ["Button", BUTTON_VARIANTS, "a plain button"]] as const)
  .filter(([c, known]) => d.component === c && typeof d.variant === "string" && !(known as readonly string[]).includes(d.variant))
  .map(([c, known, shown]) => `${c} ${d.id}: unknown variant "${d.variant}", shown as ${shown}; ${suggest(d.variant as string, known)}`));
const EVERY_COMPONENT = ["id", "component", "weight", "visible", "only", "animate", "from", "exit", "transition", "width", "align", "pin", "maxWidth"]; // the keys any component takes
/** A key no renderer reads is ignored without a word (ADR 0106): name the nearest real one. */
function ignoredKeys(d: Dict): string[] {
  const known = (COMPONENT_PROPS as Record<string, string[] | string>)[String(d.component)];
  if (!Array.isArray(known)) return [];
  return Object.keys(d).filter((k) => !k.startsWith("@") && !EVERY_COMPONENT.includes(k) && !known.includes(k) && !CHROME.test(k))
    .map((k) => `${d.component} ${d.id}: unknown key "${k}", ignored; ${suggest(k, [...known, ...(k === "checks" ? ["@checks"] : [])])}`);
}
/** An app's look is the platform's theme (and its accent): no type or chrome of its own. A canvas draws its own picture. */
function ownLook(d: Dict): string[] {
  if (CANVAS.includes(String(d.component))) return [];
  const own = Object.keys(d).filter((k) => CHROME.test(k));
  return [
    ...(own.length ? [`${d.component} ${d.id}: ${own.join(", ")} would restyle the platform's look; the theme sets type, spacing and corners (an app's own colour is its accent)`] : []),
    ...(d.component === "Text" && typeof d.color === "string" && !TEXT_ROLES.includes(d.color) ? [`Text ${d.id}: color "${d.color}" isn't a theme colour; use ${TEXT_ROLES.join(", ")}`] : []),
  ];
}
const keysIgnored = ({ p }: Linted) => drawn(p).flatMap(ignoredKeys);
const lookWarnings = ({ p }: Linted) => drawn(p).flatMap(ownLook);
const keptRows = ({ p }: Linted) => unmarkedLists(p); // kept as real content: said once, where every maker's check sees it

function itemField(shape: Dict, f: string, v: unknown, i: number, at: string): string | null {
  const t = Object.hasOwn(shape, f) ? (shape[f] as FieldType) : undefined;
  if (t === undefined) return `${at}: item ${i} has "${f}", which isn't in its shape; ${suggest(f, Object.keys(shape))}`;
  return FIELD_TYPES.includes(t) && !fits(t, v) ? `${at}: item ${i} ${f} is ${JSON.stringify(v).slice(0, 40)}, not ${t}` : null;
}
/** One warning per field. */
function itemWarnings(items: unknown[], shape: Dict, at: string): string[] {
  const out: string[] = [], told = new Set<string>();
  const one = (i: number, f: string, v: unknown) => {
    if (f === "id" || f === "at" || told.has(f)) return;
    const said = itemField(shape, f, v, i, at);
    if (said) { out.push(said); told.add(f); }
  };
  items.forEach((item, i) => {
    if (isObj(item)) Object.entries(item).forEach(([f, v]) => one(i, f, v));
    else if (!told.has("")) { told.add(""); out.push(`${at}: item ${i} isn't an object`); }
  });
  return out;
}
function oneList(data: Linted["data"], key: string, shape: unknown): string[] {
  const items = (data as Dict)[key], at = `lists ${key}`;
  if (!isObj(shape)) return [`${at}: must look like {"<field>": "<type>"}`];
  const types = Object.entries(shape).filter(([, t]) => !FIELD_TYPES.includes(t as FieldType)).map(([f, t]) => `${at}: ${f} has an unknown type "${t}"; ${suggest(String(t), FIELD_TYPES)}`);
  if (Array.isArray(items)) return [...types, ...itemWarnings(items, shape, at)];
  const near = nearest(key, Object.keys(data).filter((k) => Array.isArray((data as Dict)[k])));
  return [...types, `${at}: the starting data has no list "${key}"${near ? `; did you mean ${near}?` : ""}`];
}
function listWarnings({ p, data }: Linted): string[] {
  const lists = p.utopia.lists;
  const whole = lists !== undefined && !isObj(lists) ? ['lists: must look like {"<list key>": {"<field>": "<type>"}}'] : [];
  return [...whole, ...Object.entries(record(lists)).flatMap(([key, shape]) => oneList(data, key, shape))];
}
const knownLists = ({ p, data }: Linted) => [...new Set([...Object.keys(record(p.utopia.lists)), ...Object.keys(data).filter((k) => Array.isArray((data as Dict)[k]))])];
function oneType(known: string[], key: string, t: unknown): string[] {
  const at = `types ${key}`;
  if (!known.includes(key)) return [`${at}: no list "${key}" in lists or the starting data; ${suggest(key, known)}`];
  return typeof t !== "string" || !knownType(t) ? [`${at}: unknown type ${short(t)}; ${suggest(String(t), TYPE_IDS)}`] : [];
}
function typeWarnings(c: Linted): string[] {
  const typ: unknown = c.p.utopia.types, known = knownLists(c);
  const whole = typ !== undefined && !isObj(typ) ? ['types: must look like {"<list key>": "<type name>"}'] : [];
  return [...whole, ...Object.entries(record(typ)).flatMap(([key, t]) => oneType(known, key, t))];
}
const ROLE_SHAPE = '{"text": "<field>", "url": "<field>", "file": "<field>", "date": "<field>"}';
function oneRole(shape: object | undefined, key: string, r: string, f: unknown): string[] {
  const at = `accepts ${key}`;
  if (!(ROLES as readonly string[]).includes(r)) return [`${at}: unknown role "${r}"; ${suggest(r, ROLES)}`];
  if (typeof f !== "string" || !f) return [`${at}: ${r} must name a field`];
  return shape && !Object.hasOwn(shape, f) ? [`${at}: ${r} is "${f}", which ${key} doesn't have; ${suggest(f, Object.keys(shape))}`] : [];
}
function oneAccepts(p: UtopiaPackage, known: string[], key: string, roles: unknown): string[] {
  const at = `accepts ${key}`, shape = shapeOf(p, key); // an empty undeclared list has no shape: its fields aren't checked
  if (!known.includes(key)) return [`${at}: no list "${key}" in lists or the starting data; ${suggest(key, known)}`];
  if (!isObj(roles)) return [`${at}: must look like ${ROLE_SHAPE}`];
  return Object.entries(roles).flatMap(([r, f]) => oneRole(shape, key, r, f));
}
function acceptWarnings(c: Linted): string[] {
  const acc: unknown = c.p.utopia.accepts, known = knownLists(c);
  const whole = acc !== undefined && !isObj(acc) ? [`accepts: must look like {"<list key>": ${ROLE_SHAPE}}`] : [];
  return [...whole, ...Object.entries(record(acc)).flatMap(([key, roles]) => oneAccepts(c.p, known, key, roles))];
}
const conditionRules = ({ p, data }: Linted) => conditionWarnings(p, data, catalogFor(p.utopia).functions, (key) => shapeOf(p, key));
/** Money, date, phone, unit and text calls (typefns.ts). */
const typeCallWarnings = ({ p }: Linted) => typeCallProblems([p.messages, p.utopia.computed, p.utopia.actions, p.utopia.functions], Object.keys(record(p.utopia.functions)));

/** In the order their warnings are listed. */
const LINT_RULES: ((c: Linted) => string[])[] = [
  sizeWarnings, keyWarnings, actionWarnings, identifierWarnings, draftWarnings, widgetWarnings, settingWarnings, categoryWarnings, permissionWarnings,
  needsWarnings, wantsWarnings, stringWarnings, versionWarnings, migrationWarnings, scheduleWarnings, authorWarnings, functionWarnings, usesWarnings,
  variantWarnings, keysIgnored, lookWarnings, keptRows, listWarnings, typeWarnings, acceptWarnings, conditionRules, typeCallWarnings,
];
/** Warnings for a package that passed check(): it installs and runs, but something looks like a mistake. AI repair gets them; the gate counts them. */
export function lint(p: UtopiaPackage, provider?: (app: string) => UtopiaPackage | undefined, strict = false): string[] {
  const c: Linted = { p, data: initialData(p), provider, strict };
  return LINT_RULES.flatMap((rule) => rule(c));
}

/** `utopia.functions` problems: a list of {params, body}, named apart from the built-ins (they'd never run). */
function functionProblems(fns: unknown): string[] {
  if (fns === undefined) return [];
  if (!isObj(fns)) return ["functions: must be an object of name → {params, body}"];
  const out: string[] = [];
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
  if (depth > LIMITS.depth) return void out.push(`${at}: ops nested more than ${LIMITS.depth} deep: move the inner ops into their own action and call it`);
  ops.forEach((op, i) => {
    const kind = isObj(op) ? OPS.find((k) => k in op) : undefined;
    const where = `${at} op ${i}`;
    if (!kind) { // a file's step is {"op": name}: answer with the names a file uses
      const named = isObj(op) && typeof op.op === "string" ? op.op : undefined, names = named === undefined ? OPS : OPS.map((k) => OP_V2[k].op);
      return void out.push(`${where}: unknown op ${JSON.stringify(op).slice(0, 80)}; ${named === undefined ? `use one of ${names.join(", ")}` : suggest(named, names)}`);
    }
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

export * from "./manifest"; // ADR 0068: the package manifest, its signature and the plugin API (own file)

/** An app as a catalog lists it: the package, plus where to fetch it and who made it. */
export type Listing = UtopiaPackage & { url?: string; by?: string };
