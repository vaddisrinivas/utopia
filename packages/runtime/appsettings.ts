// An app's own options (`utopia.settings`, ADR 0029): read from and written to the app's data at each field's path, so they sync, back up
// and reach the running app like any other data. The page that draws them is src/shell/appsettings.
import { getAt, parsePointer, setAt } from "@utopia/a2ui";
import { library } from "@utopia/util/libraryPort";
import { HHMM } from "@utopia/spec/src/format";
import { UserError } from "@utopia/util/say";
import { isShut } from "./shut";
import { mayOpen } from "@utopia/net/rules";
import { initialData, type SettingField, type UtopiaPackage } from "./package";

const seg = (f: SettingField) => parsePointer(f.path) ?? [];
/** A choice's options as {label, value}: plain strings are both. */
export const choices = (f: SettingField) => (f.options ?? []).map((o) => (typeof o === "string" ? { label: o, value: o } : o));
/** What the app has at the field's path now: its saved data, else its starting data (which holds the field's `default`). */
const raw = (pkg: UtopiaPackage, id: string, f: SettingField): unknown => getAt(library.data(id), seg(f)) ?? getAt(initialData(pkg), seg(f));
/** A choice an app's own picker wrote is a one-item list ("mutually exclusive" pickers keep lists): shown as that item, and written back the same way. */
export const optionValue = (pkg: UtopiaPackage, id: string, f: SettingField): unknown => { const v = raw(pkg, id, f); return f.type === "choice" && Array.isArray(v) ? v[0] : v; };
/** `v` as this field keeps it (a number inside min and max, a time as HH:MM, a choice that is one of its options), or undefined when it can't be. */
export function clean(f: SettingField, v: unknown): unknown {
  const text = typeof v === "string" ? v.trim() : v;
  if (f.type === "switch") return typeof v === "boolean" ? v : undefined;
  if (f.type === "number") { const n = typeof v === "number" ? v : text === "" ? NaN : Number(text); return Number.isFinite(n) ? Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, n)) : undefined; }
  if (f.type === "time") return typeof text === "string" && HHMM.test(text) ? text.padStart(5, "0") : undefined;
  if (f.type === "choice") return choices(f).some((o) => o.value === v) ? v : undefined;
  return typeof v === "string" ? v : undefined;
}
/** Saves one option into the app's data (kept in History if a later update reshapes it, like any save). False when the value isn't one this field keeps; throws when the device refuses the write. */
export function setOption(pkg: UtopiaPackage, id: string, f: SettingField, v: unknown): boolean {
  if (f.path === "/settings/lock" && v !== true && isShut(id)) throw new UserError("Unlock {name} first", { name: pkg.name });
  if (!mayOpen(id)) throw new UserError("{name} is closed on this device", { name: pkg.name });
  const c = clean(f, v);
  if (c === undefined) return false;
  const value = f.type === "choice" && Array.isArray(raw(pkg, id, f)) ? [c] : c;
  const out = library.change(id, (now) => setAt(now, seg(f), value) as typeof now, () => initialData(pkg));
  if (!out.ok) throw new Error(out.text);
  return true;
}

const OPENED = "utopia:openedAt";
const stamps = (): Record<string, number> => { try { return JSON.parse(globalThis.localStorage.getItem(OPENED) ?? "{}") ?? {}; } catch { return {}; } };
/** Notes that an app was opened now. Kept on this device only (a habit of this device, not the app's data), for Settings › Apps' "Recently used". */
export const stamp = (id: string) => globalThis.localStorage.setItem(OPENED, JSON.stringify({ ...stamps(), [id]: Date.now() }));
/** When this device last opened the app, or 0. */
export const openedAt = (id: string) => stamps()[id] ?? 0;
