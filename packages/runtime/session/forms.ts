import { DEVICE_STATE, FORM } from "@utopia/util/keys";
import { initialData, type UtopiaPackage } from "@utopia/runtime/package";
import { isObj } from "@utopia/util/obj";

// Which parts of an app's data are a form: half-typed text, which is one device's own and nobody else's.

const INPUTS = new Set(["TextField", "RichText", "DateTimeInput", "ChoicePicker", "CheckBox", "Slider"]);
const each = (v: unknown, f: (o: Record<string, unknown>) => void): void => { if (Array.isArray(v)) v.forEach((x) => each(x, f)); else if (isObj(v)) { f(v); Object.values(v).forEach((x) => each(x, f)); } };
function read(pkg: UtopiaPackage): string[] {
  const start = initialData(pkg), typed = new Set<string>(), used = new Set<string>(), emptied = new Set<string>();
  const part = (p: unknown) => { const [, top, key] = typeof p === "string" ? p.split("/") : []; return top === "ui" && key ? `/ui/${key}` : top ? `/${top}` : ""; };
  each(pkg.messages, (o) => { if (INPUTS.has(String(o.component))) for (const v of Object.values(o)) if (isObj(v)) typed.add(part(v["@path"])); });
  each(pkg.utopia.actions, (o) => {
    if (typeof o.reset === "string" && part(o.reset) === o.reset) emptied.add(o.reset);
    if (o.to === "" && part(o.set) === o.set) emptied.add(o.set as string);
    if ("item" in o || "with" in o) each(o, (x) => used.add(part(x["@path"])));
  });
  return ["/draft", ...[...typed].filter((p) => p !== "/draft" && used.has(p) && emptied.has(p) && (p.startsWith("/ui/") || (isObj(start[p.slice(1)]) && !FORM.has(p.slice(1)))))];
}
const known = new WeakMap<object, string[]>();
/** The forms of an app, as paths: `/draft`, any other part and any text under `/ui` that an input fills, an action writes into an entry, and an action empties. A setting or goal an input writes straight into the data is none: it syncs as always. */
export function formsOf(pkg: unknown): string[] {
  if (!isObj(pkg) || !Array.isArray(pkg.messages) || !pkg.messages.every(isObj) || !isObj(pkg.utopia)) return ["/draft"];
  const had = known.get(pkg) ?? read(pkg as unknown as UtopiaPackage);
  known.set(pkg, had);
  return had;
}
/** The same as parts of its data, without the texts under `ui` (all of `ui` is one device's). */
export const partsOf = (pkg: unknown): string[] => formsOf(pkg).filter((p) => !p.startsWith("/ui/")).map((p) => p.slice(1));
/** The parts of its data that are one device's screen: nobody else gets them, and someone who only reads a share may still fill them. */
export const screenOf = (pkg: unknown) => new Set([...DEVICE_STATE, ...partsOf(pkg)]);
/** The days (0: today) an app itself puts into the field `path` of a form when it opens it. */
export function daysPut(pkg: UtopiaPackage, path: string): number[] {
  const out: number[] = [], call = (v: unknown, name: string) => isObj(v) && v["@call"] === name;
  const day = (to: unknown): void => {
    const args = isObj(to) && isObj(to.args) ? to.args : {};
    if (call(to, "today")) out.push(0);
    else if (call(to, "addDays") && call(args.date, "today") && typeof args.days === "number") out.push(args.days);
    else if (call(to, "if")) [args.then, args.else].forEach(day);
  };
  each(pkg.utopia.actions, (o) => { if (o.set === path) day(o.to); else if (isObj(o.to) && typeof o.set === "string" && path.startsWith(`${o.set}/`)) day(o.to[path.slice(o.set.length + 1)]); });
  return out;
}
