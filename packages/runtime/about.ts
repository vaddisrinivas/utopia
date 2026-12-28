import type { UtopiaPackage } from "@utopia/spec/src/format";
import { isObj } from "@utopia/util/obj";
import { same } from "@utopia/util/json";

/** What an app says about itself (utopia.about): shown on its page, kept through every edit; the assistant and updates are held to it. */
const strings = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "string");

/** What is wrong with an `about` block (check() reports these). */
export function aboutProblems(a: unknown): string[] {
  if (!isObj(a)) return ["utopia.about must be an object"];
  const out = Object.keys(a).filter((k) => !["purpose", "doneWhen", "nonGoals", "assumptions", "reasons", "protected"].includes(k)).map((k) => `utopia.about: unknown key "${k}"`);
  for (const k of ["purpose", "doneWhen"]) if (a[k] !== undefined && typeof a[k] !== "string") out.push(`utopia.about.${k} must be text`);
  for (const k of ["nonGoals", "assumptions", "protected"]) if (a[k] !== undefined && !strings(a[k])) out.push(`utopia.about.${k} must be a list of text`);
  if (a.reasons !== undefined && !(isObj(a.reasons) && Object.values(a.reasons).every((v) => typeof v === "string"))) out.push("utopia.about.reasons must map a name to its reason");
  return out;
}

const made = (p: UtopiaPackage) => p.messages.flatMap((m) => ("createSurface" in m ? [m.createSurface] : []));
const components = (p: UtopiaPackage) => made(p).flatMap((s) => (s.components ?? []) as { id?: string; [k: string]: unknown }[]);
const surface = (p: UtopiaPackage, id: string) => made(p).find((s) => s.surfaceId === id);

/** The part of `p` one protected name points at: "list.field" (its type), "action:<name>", "screen:<id>" or "computed:/path". */
function part(p: UtopiaPackage, name: string): unknown {
  const u = p.utopia;
  if (name.startsWith("action:")) return u.actions?.[name.slice(7)];
  if (name.startsWith("screen:")) return surface(p, name.slice(7));
  if (name.startsWith("computed:")) return u.computed?.[name.slice(9)];
  const [list, field] = name.split(".");
  return field ? u.lists?.[list]?.[field] : u.lists?.[list];
}
/** What `next` changed of what `base` protects (its `about.protected`): the names, so an update that touches one can be sent back or refused. */
export const protectedChanges = (base: UtopiaPackage, next: UtopiaPackage): string[] => (base.utopia.about?.protected ?? []).filter((n) => !same(part(base, n), part(next, n)));

/** The shown words of `base` that `next` changed on the same component: an update keeps the person's wording unless asked. */
export function labelChanges(base: UtopiaPackage, next: UtopiaPackage): string[] {
  const now = new Map(components(next).map((c) => [c.id, c])), out: string[] = [];
  for (const c of components(base)) {
    const n = now.get(c.id);
    for (const k of ["label", "text", "title", "placeholder"]) if (n && typeof c[k] === "string" && typeof n[k] === "string" && c[k] !== n[k]) out.push(`${c.id}.${k}: "${c[k]}" → "${n[k]}"`);
  }
  return out;
}

const keys = (o: unknown) => Object.keys(isObj(o) ? o : {});
const gone = (a: string[], b: string[]) => a.filter((x) => !b.includes(x));
/** What an update does, in plain lines: lists, fields, actions, screens, permissions and rules it removes or adds. Removals first; nothing when nothing changed. */
export function changes(base: UtopiaPackage, next: UtopiaPackage): string[] {
  const a = base.utopia, b = next.utopia, out: string[] = [], lists = (u: UtopiaPackage["utopia"]) => keys(u.lists);
  const screens = (p: UtopiaPackage) => made(p).map((s) => s.surfaceId as string);
  const pairs = (u: UtopiaPackage["utopia"]) => lists(u).flatMap((l) => keys(u.lists![l]).map((f) => `${l}.${f}`));
  const rm = (what: string, xs: string[]) => xs.length && out.push(`Removes ${what}: ${xs.join(", ")}`), add = (what: string, xs: string[]) => xs.length && out.push(`Adds ${what}: ${xs.join(", ")}`);
  rm("lists", gone(lists(a), lists(b))); rm("fields", gone(pairs(a), pairs(b).concat(gone(lists(a), lists(b)).flatMap((l) => keys(a.lists![l]).map((f) => `${l}.${f}`)))));
  rm("actions", gone(keys(a.actions), keys(b.actions))); rm("screens", gone(screens(base), screens(next)));
  rm("computed values", gone(keys(a.computed), keys(b.computed))); rm("schedules", gone((a.schedule ?? []).map((s) => s.run), (b.schedule ?? []).map((s) => s.run)));
  rm("permissions", gone(a.permissions ?? [], b.permissions ?? []));
  add("lists", gone(lists(b), lists(a))); add("actions", gone(keys(b.actions), keys(a.actions))); add("screens", gone(screens(next), screens(base)));
  add("permissions", gone(b.permissions ?? [], a.permissions ?? [])); add("schedules", gone((b.schedule ?? []).map((s) => s.run), (a.schedule ?? []).map((s) => s.run)));
  const sc = (p: UtopiaPackage) => Object.fromEntries(made(p).map((s) => [s.surfaceId as string, s.components]));
  const edited = (x: Record<string, unknown>, y: Record<string, unknown>) => keys(x).filter((k) => k in y && !same(x[k], y[k])); // kept but changed: a tweak ("harder", "blue") is not nothing
  const ea = edited(a.actions ?? {}, b.actions ?? {}), es = edited(sc(base), sc(next));
  if (ea.length) out.push(`Changes actions: ${ea.join(", ")}`);
  if (es.length) out.push(`Changes screens: ${es.join(", ")}`);
  return out;
}

