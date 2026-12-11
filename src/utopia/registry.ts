// The action registry: one stable, typed list of what an outside caller can run on this device's apps.
// Workflows, action links (runlink.ts), Siri / Shortcuts App Intents, Android app actions and the MCP server (N5) all read it,
// so each needn't re-derive the list. It surfaces and types what runlink.ts's `callable()` finds; the switches and gates that
// decide whether a given caller may run an action stay with that caller (a link: linksOn / asked; a workflow: the opt-in).
import { library } from "./device";
import { type FieldType, type Op, type UtopiaPackage, coerce, initialData, shapeOf, typeOf } from "./package";
import { callable } from "./runlink";

/** The kind of value an argument carries, so a caller can shape and validate what it sends. Same vocabulary apps use for list fields. */
export type ArgType = FieldType;
/** One argument an action reads from its `$event`. `type` is best-effort: the field type it lands in, else `text` (links deliver text). */
type Arg = { name: string; type: ArgType };
/** One callable action, fully described for an outside caller. */
export type Action = { app: string; appName: string; icon?: string; action: string; name: string; args: Arg[] };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Every field name an app has and its type, read from each list's shape and each scalar top-level value (first wins). */
function fieldTypes(p: UtopiaPackage): Record<string, ArgType> {
  const out: Record<string, ArgType> = {}, data = initialData(p);
  for (const key of Object.keys(data)) {
    const shape = shapeOf(p, key);
    if (shape) for (const [f, t] of Object.entries(shape)) out[f] ??= t;
    else { const t = typeOf(data[key]); if (t) out[key] ??= t; } // a scalar top-level value an arg may be set into
  }
  return out;
}

/** For each `$event/<arg>` an action reads, the object key it is written under (its destination field), so we can read that field's type. */
function destFields(ops: Op[]): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (v: unknown, key?: string): void => {
    if (typeof v === "string") { for (const m of v.matchAll(/\$event\/(\w+)/g)) if (key) out[m[1]] ??= key; }
    else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (isObj(v)) for (const [k, val] of Object.entries(v)) walk(val, k === "path" || k === "@path" ? key : k); // {path: …} keeps the outer key
  };
  walk(ops);
  return out;
}

/** Type each arg: the field it is written into, else a field or scalar of the same name, else `text`. */
const typeArgs = (p: UtopiaPackage, action: string, args: string[]): Arg[] => {
  const ft = fieldTypes(p), dest = destFields(p.utopia.actions?.[action] ?? []);
  return args.map((name) => ({ name, type: ft[dest[name]] ?? ft[name] ?? "text" }));
};

/**
 * The actions an outside caller can run: one app's (its id) or every installed app's. Each carries the app, its name and icon,
 * the action, its name in words, and its typed args. Discovery and arg names come from `callable()`; this adds the types.
 */
export const actions = (app?: string): Action[] => {
  const pkgs = app ? library.all().filter((p) => p.utopia.id === app) : library.all();
  return pkgs.flatMap((p) => callable([p]).map((c) => ({ app: c.app, appName: c.appName, icon: p.utopia.icon, action: c.action, name: c.name, args: typeArgs(p, c.action, c.args) })));
};

/** One action by app and name, or undefined. */
export const findAction = (app: string, action: string): Action | undefined => actions(app).find((a) => a.action === action);

/**
 * A caller's raw input shaped into an `$event` for the action: known args only, each coerced to its type ("1,200" → 1200, "yes" → true),
 * empty and missing ones dropped. `null` when the action isn't callable here, so the caller can refuse before running.
 */
export const validate = (app: string, action: string, input: Record<string, unknown>): Record<string, unknown> | null => {
  const a = findAction(app, action);
  if (!a) return null;
  const event: Record<string, unknown> = {};
  for (const { name, type } of a.args) { const v = input[name]; if (v != null && v !== "") event[name] = coerce(v, type); }
  return event;
};

/** An action whose name says it takes something away (delete, remove, clear…): every caller asks a person before it runs. */
export const risky = (action: string) => /delete|remove|clear|reset|wipe|erase/i.test(action);
