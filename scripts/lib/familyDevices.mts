// Per-device behaviour of app families (FAM1, ADR 0089): defaults and overrides live in catalog/families/devices.json; this resolves them and lints compiled apps.
import { readFileSync } from "node:fs";
import { compose, loadTemplate, variantFiles, type Variant } from "./familygen.mjs";

export const CLASSES = ["phone", "tablet", "desktop", "watch", "tv", "car"] as const;
export type DeviceClass = (typeof CLASSES)[number];
export type Status = "supported" | "derived" | "override" | "unsupported";
type Cls = { how: "supported" | "derive"; needs?: string[]; minTarget: number; maxItems?: number; widgetKinds?: string[] };
export type Devices = { classes: Record<DeviceClass, Cls>; families: Record<string, Partial<Record<DeviceClass, { how: "override" | "unsupported"; reason?: string; surface?: string; maxItems?: number }>>> };
export const devices = (): Devices => JSON.parse(readFileSync("catalog/families/devices.json", "utf8"));

/** Families with a template of parts (care.template.json is a variant by mistake: no parts). */
export const familyIds = (names: string[]): string[] => names.filter((f) => Array.isArray(loadTemplate(f)?.parts)).sort();

/** The status of one pair, and why when it is not plain support. A derived pair whose `needs` parts are missing is a gap (status "gap", never allowed). */
export function resolve(d: Devices, family: string, cls: DeviceClass): { status: Status | "gap"; why?: string } {
  const o = d.families[family]?.[cls];
  if (o?.how === "unsupported") return { status: "unsupported", why: o.reason };
  if (o?.how === "override") return { status: "override", why: o.surface };
  const c = d.classes[cls];
  if (c.how === "supported") return { status: "supported" };
  const missing = (c.needs ?? []).filter((p) => !loadTemplate(family).parts.includes(p));
  return missing.length ? { status: "gap", why: `needs part ${missing.join(", ")}` } : { status: "derived" };
}

type App = { utopia: { contributes?: { widget?: { kind?: string; max?: number }[]; shortcuts?: { action: string }[] }; actions?: Record<string, unknown> }; messages: unknown[] };
const hoverKeys = (x: unknown, out: string[] = []): string[] => { if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) { if (/hover/i.test(k)) out.push(k); hoverKeys(v, out); } return out; };
const small = (x: unknown, min: number, out: string[] = []): string[] => {
  if (x && typeof x === "object") {
    const o = x as Record<string, unknown>;
    if (o.action !== undefined || o.onPress !== undefined) for (const k of ["height", "width", "size"]) if (typeof o[k] === "number" && (o[k] as number) < min) out.push(`${String(o.id ?? o.component)}.${k}=${o[k]}`);
    for (const v of Object.values(x)) small(v, min, out);
  }
  return out;
};
/** What is wrong with one compiled app for one device class (empty = fine). Only classes the family does not rule out are linted. */
export function lint(d: Devices, app: App, status: Status | "gap", cls: DeviceClass): string[] {
  if (status === "unsupported") return [];
  const c = d.classes[cls], out: string[] = [];
  const h = hoverKeys(app.messages); if (h.length) out.push(`hover-only: ${h[0]}`);
  const s = small(app.messages, c.minTarget); if (s.length) out.push(`target under ${c.minTarget}dp: ${s[0]}`);
  if (status === "derived" && c.needs?.includes("glance")) {
    const w = app.utopia.contributes?.widget ?? []; // a widget line with no kind is a stat
    if (!w.length) out.push("no glance widget to cut the surface from");
    for (const x of w) {
      if (c.widgetKinds && !c.widgetKinds.includes(x.kind ?? "stat")) out.push(`widget kind ${x.kind} not allowed on ${cls}`);
      if (c.maxItems && (x.max ?? 0) > c.maxItems) out.push(`widget list max ${x.max} over ${c.maxItems} on ${cls}`);
    }
    const sc = app.utopia.contributes?.shortcuts ?? [];
    if (cls === "watch" || cls === "car") { if (!sc.length) out.push("no voice-able action (contributes.shortcuts)"); for (const a of sc) if (!(a.action in (app.utopia.actions ?? {}))) out.push(`shortcut action ${a.action} is not an action`); }
  }
  return out;
}
export const variants = (family: string): { id: string; app: App }[] =>
  variantFiles().filter((v) => v.family === family).map((v) => ({ id: v.id, app: compose(JSON.parse(readFileSync(v.file, "utf8")) as Variant) as unknown as App }));
