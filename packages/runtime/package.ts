import { decimalText } from "@utopia/util/decimal";
import { BASIC_COMPONENT_TYPES, MessageProcessor, basicFunctions, getAt, parsePointer, setAt, type CatalogSpec, type JsonObject } from "@utopia/a2ui";
import { aboutProblems } from "./about";
import { isStepList } from "@utopia/spec/src/migrate";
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
import { isObj } from "@utopia/util/obj";
import { majorOf, PERMISSION_V2, v2to1 } from "@utopia/spec/src/v1to2";
import { v3to2 } from "@utopia/spec/src/deprecated";
import { fileOf, follows, revOf, verify, type Signed } from "@utopia/spec/sign";
import { NATIVE as NATIVES } from "./natives";
/** The `data` tool family (packages/native/toolData.ts, ADR 0065 D1): built in, so not in the tool list (and with no tool list at all, a build without the tools package, a tool id cannot be judged); test/showcase-fitfood.test.tsx checks this equal to DATA_TOOLS. */
const DATA_TOOL_IDS = new Set(["data.filter", "data.sort", "data.group", "data.join", "data.stats", "data.csv.parse", "data.csv.stringify"]);
export { type Op, type UtopiaMeta, CATEGORIES, type Category, categoryOf, EXTRA_CATEGORIES, FIELD_TYPES, type FieldType, type Shape, ROLES, type Accepts, type UtopiaPackage, EVERY,  CATALOG_ID, UTOPIA_COMPONENTS, KIT_COMPONENTS, PERMISSIONS, type Permission, OPS, KEYS, DATA_OPS, DATA_VERSION, LEVEL, LIMITS, type Repeat, repeatOf, SCREEN, needsScreen, scheduleOf, schedules, connectorAsks, type SettingField } from "@utopia/spec/src/format";
/** Op → the permission it needs (null: none), derived from the native registry (packages/native/registry.ts): each native says its own. */
export const NATIVE = NATIVES as Record<string, Permission | null | undefined>;
/** The host's gate for every native call: declared permission, and for fetch an https URL on a declared host. Null = allowed. */
export function gate(meta: UtopiaMeta, kind: string, args: unknown): string | null {
  const need = NATIVE[kind as keyof typeof NATIVE];
  if (need === undefined) return `Unknown native ${kind}`;
  if (need && !(meta.permissions ?? []).includes(need)) return `needs a permission: ${need}`;
  if (kind === "connector") {
    const id = String(isObj(args) ? args.use : "").split(".")[0];
    return connectorIds(meta).includes(id) ? null : `can't use connector ${id || "(none)"}: not in its connectors`;
  }
  const refused = capGate(meta, kind, args); // a building block's own checks on its natives (packages/capabilities)
  if (refused) return refused;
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
/** `v1`: internal only, for code that builds an app in the runtime's own (v1) shape in memory; no file or import ever passes it. */
function checkAll(file: unknown, system: boolean, v1: boolean): string[] {
  const out: string[] = [];
  if (!isObj(file)) return ["package must be a JSON object"];
  if (majorOf(file) === "1" && !v1) return ["This app is an old format (spec 1): get it again from Discover"];
  if (majorOf(file) === "3") { const b = v3to2(file); if ("refuse" in b) return [b.refuse]; const rest = checkAll(b.app, system, v1); return rest; } // spec 3 = v3to2, then the spec 2 checks (ADR 0065, 0048)
  if (!["1", "2"].includes(majorOf(file))) return [`This app is spec ${JSON.stringify(file.spec)}: update Utopia to open it (this one reads spec 2)`];
  const grants = isObj(file.permissions) ? file.permissions.grants : undefined;
  if (majorOf(file) === "2" && Array.isArray(grants)) for (const g of grants) if (typeof g === "string" && Object.hasOwn(PERMISSION_V2, g)) out.push(`permissions.grants: "${g}" is "${PERMISSION_V2[g]}" in spec 2`); // spec 2 names are W3C's; a v1 name here would not survive a round trip, so its signature would stop holding
  const p = upgrade(file) as UtopiaPackage;
  if (typeof p.name !== "string" || !p.name) out.push("name is required");
  if (typeof p.description !== "string") out.push("description is required");
  if (isObj(p.utopia) && typeof p.utopia.needs === "number" && Number.isInteger(p.utopia.needs) && p.utopia.needs > LEVEL) return ["This app needs a newer Utopia"];
  if (isObj(p.utopia) && lacking(p.utopia.needs).length) return [`This app needs a newer Utopia: it uses ${lacking(p.utopia.needs).join(", ")}`];
  wantedNow = isObj(p.utopia) && Array.isArray(p.utopia.wants) ? p.utopia.wants : [];
  if (!isObj(p.utopia) || p.utopia.v !== 1 || typeof p.utopia.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(p.utopia.id))
    out.push('utopia must be {"v":1,"id":"kebab-id",...}');
  else if (p.utopia.id === "utopia") out.push('id "utopia" is Utopia\'s own (its system apps run as it); pick another'); // reserved: never installed, imported, synced or restored
  if (isObj(p.utopia) && p.utopia.about !== undefined) out.push(...aboutProblems(p.utopia.about));
  if (isObj(p.utopia) && p.utopia.capabilities !== undefined) out.push(...capabilityProblems(p.utopia.capabilities, p, system));
  if (isObj(p.utopia)) for (const m of JSON.stringify([p.utopia.lists, p.utopia.settings]).matchAll(/\((?:list: unsupported |unsupported: )([^)]*)\)/g)) out.push(`data: the JSON Schema keyword ${m[1]} can't be applied by this Utopia, so the app is refused rather than run without it`); // v2to1 marks what a v1 field cannot hold (packages/spec/src/v1to2.ts)
  (Array.isArray(p.utopia.schedule) ? p.utopia.schedule : []).forEach((s: unknown, i) => isObj(s) && typeof s.rrule === "string" && out.push(`schedule ${i}: the repeat "${s.rrule.slice(0, 60)}" is more than this Utopia can run (hourly, daily or weekly on set days, monthly on the 1st, at a time), so the app is refused rather than run differently`)); // v2to1 keeps an RRULE it cannot say exactly
  if (!Array.isArray(p.messages) || !p.messages.length) return [...out, "messages must be a non-empty A2UI message list"];
  if (out.length) return out;
  if (deeper(p)) return [`the file is nested more than ${DEPTH} levels deep`]; // fuzzed: 5,000 levels passed check() and then overflowed the stack in rev() and signing
  const size = kb(p);
  if (size > LIMITS.fileKB) return [`the file is ${size} KB; the limit is ${LIMITS.fileKB} KB: split the app, or load big starting data from a file at run time`];

  const processor = new MessageProcessor({ catalogs: [catalogFor(isObj(p.utopia) ? p.utopia : {}), notionCatalogSpec], limits: { componentsPerSurface: 400 } });
  out.push(...blocksProblems(p.utopia.blocks, utopiaCatalogSpec.components)); // component packs (renderer/blocks.ts), then expand each block into built-in components so the rest checks what renders
  processor.process(expandMessages(p.messages, blockMap(p.utopia.blocks))).forEach((e) => out.push(`A2UI ${e.path ?? ""}: ${e.message}`));
  const ids = processor.surfaceIds();
  if (!ids.length) out.push("no createSurface message");
  const actions = isObj(p.utopia.actions) ? p.utopia.actions : {};
  const whole = p.messages.every(isObj), start = whole ? initialData(p) : {}; // the starting data is inside the file, so the file limit already bounds it
  (p.utopia.permissions ?? []).forEach((x) => PERMISSIONS.includes(x) || out.push(`unknown permission ${x}`));
  (p.utopia.uses ?? []).forEach((u) => String(u).includes("/") ? /^[a-z0-9][a-z0-9-]*\/[A-Za-z0-9_]+$/.test(String(u)) || out.push(`uses: "${u}" must look like "food/meals"`) : DATA_TOOL_IDS.has(String(u)) || !toolInfo().length || toolInfo().some((t) => t.id === u) || out.push(`uses: no tool "${u}" (a tool is like "pdf.merge"; another app's data is like "food/meals")`));
  (["reads", "writes", "subscribes"] as const).forEach((k) => (p.utopia[k] ?? []).forEach((t) => /^[a-z0-9][a-z0-9-]*\.([A-Za-z0-9_-]+|\*)$/.test(String(t)) || out.push(`${k}: "${t}" must be a topic like "food.meals" or "food.*"`)));
  (p.utopia.replaces ?? []).forEach((r) => (!/^[a-z0-9][a-z0-9-]*$/.test(String(r)) || r === p.utopia.id) && out.push(`replaces: "${r}" must be another app's kebab id`));
  (p.utopia.hosts ?? []).forEach((h) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(String(h)) || out.push(`hosts: "${h}" must be a hostname like "openlibrary.org"`));
  if (p.utopia.hosts?.length && !(p.utopia.permissions ?? []).includes("web")) out.push('hosts need permission "web"');
  if (p.utopia.targets !== undefined) out.push(...targetProblems(p.utopia.targets));
  if (p.utopia.connectors !== undefined) {
    if (!Array.isArray(p.utopia.connectors)) out.push("connectors must be a list");
    else {
      p.utopia.connectors.forEach((c, i) => (typeof c === "string" ? /^[a-z0-9][a-z0-9-]*$/.test(c) || out.push(`connectors: "${c}" must be a connector id like "notion"`) : out.push(...connectorProblems(c, `connectors[${i}]`))));
      const seen = connectorIds(p.utopia);
      if (new Set(seen).size !== seen.length) out.push("connectors: each id once");
      if (seen.length && !(p.utopia.permissions ?? []).includes("web")) out.push('connectors need permission "web"');
    }
  }
  if (p.utopia.model !== undefined) {
    const rowReads = (rule: unknown) => reads(rule).filter((r) => r.startsWith("/$row/")).map((r) => r.slice(6).split("/")[0]);
    const bad = modelProblems(p.utopia.model, (k) => shapeOf(p, k), rowReads);
    out.push(...bad);
    if (!bad.length) for (const key of Object.keys(p.utopia.model)) for (const row of (Array.isArray(start[key]) ? start[key] as unknown[] : []).filter(isObj)) // the starting data holds together
      flat(problems(modelOf(p.utopia), start, key, row, { was: row, test: () => true })).forEach((e) => out.push(`model ${key}: starting item ${String(row.id ?? "")}: ${e}`));
  }
  out.push(...keysProblems(p.utopia.keys, p.utopia.actions));
  out.push(...sessionProblems(p.utopia.session, p.utopia.actions, JSON.stringify([p.messages, p.utopia.computed, p.utopia.actions, p.utopia.functions]).includes('"@call":"session'), isObj(p.utopia.lists) ? { ...p.utopia.lists, ...start } : start));
  (p.utopia.shares ?? []).forEach((k) => /^[A-Za-z0-9_]+$/.test(String(k)) || out.push(`shares: "${k}" must be a top-level data key`));

  for (const id of ids) {
    const s = processor.getSurface(id)!;
    if (!CATALOG_IDS.includes(s.catalogId ?? "")) out.push(`surface ${id}: catalogId must be "${CATALOG_ID}" or "${NOTION_CATALOG_ID}"`);
    if (!s.components.root) out.push(`surface ${id}: needs a component with id "root"`);
    for (const [cid, def] of Object.entries(s.components)) {
      const at = `surface ${id} component ${cid}`;
      out.push(...(specOf(def.component)?.check?.(def, { at, meta: p.utopia, suggest }) ?? [])); // a building block's own checks (packages/capabilities)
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
const NUM = /^-?\d[\d,]*(\.\d+)?$|^-?\.\d+$|^-?\d{1,3}(\.\d{3})*,\d+$/;
/** Text into a field of a declared type (an AI answer, a CSV cell): "1,200" is 1200 ("007" is not a number, and an `id` is never one), a cell that is a missing-value marker ({"missing":"unknown"}) is that marker, "yes" is true, "[…]" a choice list; anything else stays as it came. */
export function coerce(v: unknown, t: string | undefined): unknown {
  if (typeof v !== "string") return v;
  const s = v.trim();
  if (t === "number" && NUM.test(s) && !/^-?0\d/.test(s)) return Number(decimalText(s));
  if (/^\{\s*"missing"/.test(s)) try { const m = JSON.parse(s); if (missing(m) && missing(m) !== "unset") return m; } catch { /* plain text */ }
  if (t === "bool") return /^(yes|true)$/i.test(s) ? true : /^(no|false)$/i.test(s) ? false : v;
  if (t === "choice" && s.startsWith("[")) try { const a = JSON.parse(s); if (Array.isArray(a)) return a; } catch { /* plain text */ }
  return v;
}

/** Saved data without what is mounted at run time: other apps' shared data (`$apps`), the app's own words (`$t`) and the declared model (`$model`, read by the model functions). */
export const ownData = (d: JsonObject): JsonObject => { const { $apps: _a, $me: _me, $t: _t, $model: _m, $session: _s, ...own } = d; return own; };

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
/** Lists with starting rows that no `sample` names: kept as real content. utopia-check says so, in case they were meant as demo data. */
export const rowLists = (p: UtopiaPackage): string[] =>
  Object.entries(initialData(p)).filter(([k, v]) => !k.startsWith("$") && !(p.utopia.sample ?? []).includes(k) && Array.isArray(v) && v.length > 0 && v.every((r) => isObj(r) && typeof r.id === "string")).map(([k]) => k);
export const unmarkedLists = (p: UtopiaPackage): string[] =>
  rowLists(p).map((k) => `${k}: this list is kept as real content, rows and all; mark it sample (utopia.data.sample) if it is demo data`);

export function lint(p: UtopiaPackage, provider?: (app: string) => UtopiaPackage | undefined, strict = false): string[] {
  const out: string[] = [], events = new Set<unknown>(), data = initialData(p);
  const nAct = isObj(p.utopia.actions) ? Object.keys(p.utopia.actions).length : 0, nFn = isObj(p.utopia.functions) ? Object.keys(p.utopia.functions).length : 0; // a warning, never a refusal: a big real app still installs
  if (nAct > LIMITS.actions) out.push(`${nAct} actions; past ${LIMITS.actions} the action list is hard to read: split the app into child apps`);
  if (nFn > LIMITS.functions) out.push(`functions: ${nFn}; past ${LIMITS.functions} they are hard to read: fold similar ones together`);
  JSON.stringify(expandMessages(p.messages, blockMap(p.utopia.blocks)), (_, v) => (isObj(v) && isObj(v.event) && events.add(v.event.name), v)); // every component's event (an action, a Board's open…), blocks' too, at any depth
  (Array.isArray(p.utopia.schedule) ? p.utopia.schedule : []).forEach((s: unknown) => isObj(s) && events.add(s.run)); // a schedule triggers its run
  (Array.isArray(p.utopia.settings) ? p.utopia.settings : []).forEach((f: unknown) => isObj(f) && events.add(f.run)); // so does a changed option
  (isObj(p.utopia.contributes) && Array.isArray(p.utopia.contributes.shortcuts) ? p.utopia.contributes.shortcuts : []).forEach((s: unknown) => isObj(s) && events.add(s.action)); // a widget or voice shortcut runs the action
  JSON.stringify(p.utopia.actions, (_, v) => (isObj(v) && typeof v.call === "string" && events.add(v.call), v)); // an action another calls is triggered
  Object.keys(p.utopia).forEach((k) => KEYS.utopia.includes(k) || k === "capabilities" || isExtensionKey(k) || out.push(`utopia: unknown key "${k}"; ${suggest(k, KEYS.utopia)}${nearest(k, KEYS.utopia) ? "" : `; a key of your own is named x-<you>-${k} or com.example.${k}`}`));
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
  const ID_LIKE = /(^|_)(zip|postal|postcode|account|acct|phone|tel|pin|isbn|ean|upc|sku|barcode|ssn|iban|code|ref|reference|number|no)$|(zip|postcode|isbn|barcode)/i;
  for (const [key, fields] of Object.entries(isObj(p.utopia.lists) ? p.utopia.lists : {})) for (const [f, t] of Object.entries(isObj(fields) ? fields : {}))
    if (t === "number" && ID_LIKE.test(f)) out.push(`lists ${key}: ${f} looks like an identifier; type "id" keeps leading zeros and is never summed (a "number" is for amounts)`);
  const model = modelOf(p.utopia), submitted = new Set<string>(), drafted = new Set<string>();
  const sees = (ops: unknown): void => void (Array.isArray(ops) && ops.forEach((op) => isObj(op) && ((["add", "patch"] as const).forEach((k) => { const seg = typeof op[k] === "string" ? parsePointer(op[k] as string) : null; if (seg?.length === 1) (op.submit === true ? submitted : drafted).add(seg[0]); }), ["then", "else", "do"].forEach((b) => sees(op[b])))));
  Object.values(isObj(p.utopia.actions) ? p.utopia.actions : {}).forEach(sees);
  for (const [key, m] of Object.entries(isObj(p.utopia.model) ? model : {})) if (isObj(m) && (m.required?.length || m.checks?.length) && drafted.has(key) && !submitted.has(key))
    out.push(`model ${key}: it has required fields or checks, but no action saves it with "submit": true, so they never run and every record stays a draft`);
  if ((p.utopia.widget?.length ?? 0) > 3) out.push("widget: the home screen shows only the first 3 entries");
  const sett: unknown = p.utopia.settings, acts = isObj(p.utopia.actions) ? p.utopia.actions : {};
  if (sett !== undefined && !Array.isArray(sett)) out.push('settings: must be a list like [{"label": "Focus minutes", "type": "number", "path": "/cfg/mins"}]');
  (Array.isArray(sett) ? sett : []).forEach((f: unknown, i) => { // an older or newer Utopia draws what it can read; this says what it can't
    const at = `settings ${i}`;
    if (!isObj(f)) return void out.push(`${at}: must be an object`);
    Object.keys(f).forEach((k) => SETTING_KEYS.includes(k) || out.push(`${at}: unknown key "${k}"; ${suggest(k, SETTING_KEYS)}`));
    if (typeof f.label !== "string" || !f.label.trim()) out.push(`${at}: needs a label`);
    if (!(SETTING_TYPES as readonly unknown[]).includes(f.type)) out.push(`${at}: type ${JSON.stringify(f.type)?.slice(0, 40)} isn't known; use ${SETTING_TYPES.join(", ")}`);
    if (typeof f.path !== "string" || !parsePointer(f.path)?.length) out.push(`${at}: path must be a data path like "/cfg/mins"`);
    if (f.type === "choice" && !(Array.isArray(f.options) && f.options.length)) out.push(`${at}: a choice needs options`);
    if (f.type === "time" && f.default !== undefined && !HHMM.test(String(f.default))) out.push(`${at}: a time's default looks like "07:30"`);
    if (f.run !== undefined) { // it runs without the screen, like a schedule's
      const screen = typeof f.run === "string" && Object.hasOwn(acts, f.run) ? needsScreen(acts[f.run]) : null;
      if (screen === null) out.push(`${at}: run ${JSON.stringify(f.run)?.slice(0, 40)} isn't one of its actions`);
      else if (screen) out.push(`${at}: run ${String(f.run)} uses ${screen}, which needs the app on screen; it runs without it`);
    }
  });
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
    if (isStepList(ops)) continue; // declarative steps (spec/src/migrate.ts) hold no ops to check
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
  out.push(...a11y(p), ...authoringLint(p, strict));
  for (const u of p.utopia.uses ?? []) { // a read of another app's list: its key and the fields this app names must exist there (skipped when the provider isn't known)
    const [app, key] = String(u).split("/"), prov = provider?.(app);
    if (!prov || !key) continue;
    if (!(prov.utopia.shares ?? []).includes(key)) { out.push(`uses ${u}: ${prov.name} doesn't share "${key}"`); continue; }
    const shape = shapeOf(prov, key);
    if (shape) for (const f of readsOf(p, app, key)) Object.hasOwn(shape, f) || out.push(`uses ${u}: reads "${f}", which ${prov.name}'s ${key} doesn't have; ${suggest(f, Object.keys(shape))}`);
  }
  for (const s of creates(p)) for (const d of isObj(s) && Array.isArray(s.components) ? s.components : []) // an unknown TextField variant shows as plain text
    if (isObj(d) && d.component === "TextField" && typeof d.variant === "string" && !TEXT_VARIANTS.includes(d.variant)) out.push(`TextField ${d.id}: unknown variant "${d.variant}", shown as plain text; ${suggest(d.variant, TEXT_VARIANTS)}`);
  const everyone = ["id", "component", "weight", "visible", "only", "animate", "from", "exit", "transition", "width", "align", "pin", "maxWidth"]; // the keys any component takes
  for (const s of creates(p)) for (const d of isObj(s) && Array.isArray(s.components) ? s.components : []) { // a key no renderer reads is ignored without a word (ADR 0106): name the nearest real one
    const known = isObj(d) ? (COMPONENT_PROPS as Record<string, string[] | string>)[String(d.component)] : undefined;
    if (!isObj(d) || !Array.isArray(known)) continue;
    for (const k of Object.keys(d)) if (!k.startsWith("@") && !everyone.includes(k) && !known.includes(k) && !CHROME.test(k)) out.push(`${d.component} ${d.id}: unknown key "${k}", ignored; ${suggest(k, [...known, ...(k === "checks" ? ["@checks"] : [])])}`);
  }
  for (const s of creates(p)) for (const d of isObj(s) && Array.isArray(s.components) ? s.components : []) { // an app's look is the platform's theme (and its accent): no type or chrome of its own
    if (!isObj(d) || CANVAS.includes(String(d.component))) continue; // a canvas draws its own picture
    const own = Object.keys(d).filter((k) => CHROME.test(k));
    if (own.length) out.push(`${d.component} ${d.id}: ${own.join(", ")} would restyle the platform's look; the theme sets type, spacing and corners (an app's own colour is its accent)`);
    if (d.component === "Text" && typeof d.color === "string" && !TEXT_ROLES.includes(d.color)) out.push(`Text ${d.id}: color "${d.color}" isn't a theme colour; use ${TEXT_ROLES.join(", ")}`);
  }
  out.push(...unmarkedLists(p)); // kept as real content: said once, where every maker's check sees it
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
  out.push(...typeCallProblems([p.messages, p.utopia.computed, p.utopia.actions, p.utopia.functions], isObj(p.utopia.functions) ? Object.keys(p.utopia.functions) : [])); // money, date, phone, unit and text calls (typefns.ts)
  return out;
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

export * from "./manifest"; // ADR 0068: the package manifest, its signature and the plugin API (own file)

/** An app as a catalog lists it: the package, plus where to fetch it and who made it. */
export type Listing = UtopiaPackage & { url?: string; by?: string };
