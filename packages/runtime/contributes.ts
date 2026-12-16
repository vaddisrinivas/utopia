// What an installed app adds to the shell, as data (`utopia.contributes`, docs/reference/format.md): a Settings screen, a home card, a richer
// widget, shortcuts and shared types or Discover categories. Only apps the person installed AND allowed contribute, and only additions: an app
// can't replace or hide a system screen, a built-in type or a built-in category. A part an older Utopia doesn't know is ignored.
import { parsePointer } from "../../src/a2ui";
import type { Quick } from "../device/quick";
import type { Accepts, Shape, UtopiaPackage } from "./package";

/** A drawing for a widget picture: one of `svg` (markup; `{{name}}`s filled from the line's data), `skia` (drawing commands) or `chart` (a Vega-Lite spec; the line's data fills it), as `picture` draws it. */
export type Draw = { svg?: string; skia?: unknown; chart?: unknown; width?: number; height?: number; background?: string };
/** One line of a widget or home card: a number (`of` makes it a progress), a short text, the first `max` items of a list (an item's `field`, else its first text), or (widgets only) a `picture` of `draw` with the data at `value`. */
export type Part = { kind?: "stat" | "progress" | "text" | "list" | "picture"; label: string; value: string; of?: string; unit?: string; field?: string; max?: number; draw?: Draw };
export type Contributes = {
  /** one of the app's screens, listed under Settings with the app's name */
  settings?: { screen: string; title?: string; icon?: string; summary?: string };
  /** a card on the home screen: lines from the app's data, a tap opens `screen` (else the app) */
  home?: { title?: string; screen?: string; lines: Part[] };
  /** replaces `utopia.widget` with up to 6 lines */
  widget?: Part[];
  /** buttons for the Quick actions widget and Android launcher shortcuts; `phrase` is also what a voice request can say */
  shortcuts?: { label: string; action: string; phrase?: string }[];
  /** shared types this app adds to the registry (a built-in one is never replaced) */
  types?: Record<string, { label: string; fields: Shape; accepts?: Accepts }>;
  /** Discover categories this app adds (and may file itself under) */
  categories?: string[];
  /** extension slots this app exposes (ADR 0067): id → the fields an item filled into it carries; other apps fill them with `fills` */
  slots?: Record<string, { label?: string; fields: Shape; max?: number }>;
  /** items this app adds to other apps' slots, keyed "appId.slotId"; only fields the slot declares survive */
  fills?: Record<string, Record<string, unknown>[]>;
};
const LIMITS = { widget: 6, shortcuts: 8, types: 8, categories: 4 };
const KINDS = ["stat", "progress", "text", "list", "picture"], KEYS = ["settings", "home", "widget", "shortcuts", "types", "categories", "slots", "fills"];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Why `utopia.contributes` is wrong, for check/lint. The app's own screens and actions, and what is built in, are passed in so this file stays free of package.ts. */
export function contributesProblems(c: unknown, screens: string[], actions: string[], fieldTypes: readonly string[], builtinTypes: string[] = [], builtinCats: readonly string[] = []): string[] {
  if (c === undefined) return [];
  if (!isObj(c)) return ["contributes must be an object"];
  const out: string[] = [], at = (s: string) => `contributes.${s}`;
  Object.keys(c).forEach((k) => KEYS.includes(k) || out.push(`${at(k)}: unknown (${KEYS.join(", ")})`));
  const parts = (v: unknown, where: string, max: number, pictures = false) => {
    if (!Array.isArray(v)) return void out.push(`${at(where)} must be a list`);
    if (v.length > max) out.push(`${at(where)}: at most ${max} lines`);
    v.forEach((p, i) => {
      if (!isObj(p) || typeof p.label !== "string" || typeof p.value !== "string") return void out.push(`${at(where)}[${i}] needs a label and a value path`);
      if (p.kind !== undefined && !KINDS.includes(p.kind as string)) out.push(`${at(where)}[${i}]: kind must be ${KINDS.join(", ")}`);
      if (p.kind === "picture") {
        const d = p.draw, n = isObj(d) ? ["svg", "skia", "chart"].filter((k) => d[k] !== undefined).length : 0;
        if (!pictures) out.push(`${at(where)}[${i}]: a picture is for the widget only`);
        if (n !== 1) out.push(`${at(where)}[${i}]: a picture needs draw with one of svg, skia or chart`);
      }
      for (const ptr of [p.value, p.of]) if (ptr !== undefined && !parsePointer(String(ptr))?.length) out.push(`${at(where)}[${i}]: bad path ${String(ptr)}`);
    });
  };
  const s = c.settings;
  if (s !== undefined && (!isObj(s) || !screens.includes(s.screen as string))) out.push(`${at("settings")}.screen must be one of the app's screens (${screens.join(", ")})`);
  const h = c.home;
  if (h !== undefined) {
    if (!isObj(h)) out.push(`${at("home")} must be an object`);
    else {
      parts(h.lines, "home.lines", 3);
      if (h.screen !== undefined && !screens.includes(h.screen as string)) out.push(`${at("home")}.screen must be one of the app's screens`);
    }
  }
  if (c.widget !== undefined) parts(c.widget, "widget", LIMITS.widget, true);
  const sc = c.shortcuts;
  if (sc !== undefined) {
    if (!Array.isArray(sc) || sc.length > LIMITS.shortcuts) out.push(`${at("shortcuts")} must be a list of at most ${LIMITS.shortcuts}`);
    else sc.forEach((x, i) => (isObj(x) && typeof x.label === "string" && typeof x.action === "string" && actions.includes(x.action)) || out.push(`${at("shortcuts")}[${i}] needs a label and one of the app's actions`));
  }
  const ty = c.types;
  if (ty !== undefined) {
    if (!isObj(ty) || Object.keys(ty).length > LIMITS.types) out.push(`${at("types")} must be an object of at most ${LIMITS.types} types`);
    else for (const [id, d] of Object.entries(ty)) {
      if (!/^[a-z][a-z0-9-]*$/.test(id)) out.push(`${at("types")}: "${id}" must be kebab-case`);
      else if (builtinTypes.includes(id)) out.push(`${at("types")}: "${id}" is a built-in type and can't be replaced`);
      if (!isObj(d) || typeof d.label !== "string" || !isObj(d.fields) || !Object.values(d.fields).every((f) => fieldTypes.includes(f as string))) out.push(`${at("types")}.${id} needs a label and fields of ${fieldTypes.join(", ")}`);
    }
  }
  const ca = c.categories;
  if (ca !== undefined) {
    if (!Array.isArray(ca) || ca.length > LIMITS.categories || !ca.every((x) => typeof x === "string" && /^[A-Z][A-Za-z ]{1,19}$/.test(x))) out.push(`${at("categories")} must be up to ${LIMITS.categories} short capitalised names`);
    else ca.forEach((x) => builtinCats.includes(x) && out.push(`${at("categories")}: "${x}" is built in`));
  }
  const sl = c.slots;
  if (sl !== undefined) {
    if (!isObj(sl) || Object.keys(sl).length > LIMITS.types) out.push(`${at("slots")} must be an object of at most ${LIMITS.types} slots`);
    else for (const [id, d] of Object.entries(sl)) if (!/^[a-z][a-z0-9-]*$/.test(id) || !isObj(d) || !isObj(d.fields) || !Object.values(d.fields).every((f) => fieldTypes.includes(f as string))) out.push(`${at("slots")}.${id} needs a kebab-case id and fields of ${fieldTypes.join(", ")}`);
  }
  const fi = c.fills;
  if (fi !== undefined && (!isObj(fi) || !Object.entries(fi).every(([k, v]) => /^[a-z0-9-]+\.[a-z][a-z0-9-]*$/.test(k) && Array.isArray(v) && v.every(isObj)))) out.push(`${at("fills")} must map "appId.slotId" to a list of items`);
  return out;
}

/** The pointers a contribution reads, for the format's data-path check. */
export const pointersOf = (c: Contributes | undefined): string[] => [...(c?.widget ?? []), ...(c?.home?.lines ?? [])].flatMap((p) => [p.value, p.of ?? ""]).filter(Boolean);

/** The apps that contribute: installed, with `contributes`, and allowed (granted). */
export const contributors = (apps: UtopiaPackage[], granted: (id: string) => boolean) =>
  apps.filter((p) => isObj(p.utopia.contributes) && granted(p.utopia.id));

/** Settings rows for each contributing app: each opens that screen of the app, under the app's name. */
export const settingsOf = (apps: UtopiaPackage[]) => apps.flatMap((p) => {
  const s = p.utopia.contributes?.settings;
  return s ? [{ id: `app-${p.utopia.id}`, category: "apps" as const, icon: s.icon ?? "puzzle-outline", title: s.title ?? p.name, summary: s.summary ?? p.description, keywords: `${p.name} ${p.utopia.id}`, href: `/app/${p.utopia.id}/${s.screen}` }] : [];
});

/** Shortcuts as Quick actions that run the app's action through the generic "run action" request (iOS can't add Siri phrases at runtime, so Shortcuts finds them under Run action). */
export const shortcutsOf = (apps: UtopiaPackage[]): Quick[] => apps.flatMap((p) => (p.utopia.contributes?.shortcuts ?? []).map((x) => ({ key: `${p.utopia.id}:${x.action}`, label: x.label, phrase: x.phrase, ask: { do: "run" as const, app: p.utopia.id, action: x.action } })));

/** Types added by contributors, never over a built-in one; the first app to name one keeps it. */
export const typesOf = (apps: UtopiaPackage[]) => Object.fromEntries(apps.flatMap((p) => Object.entries(p.utopia.contributes?.types ?? {}).map(([id, d]) => [id, { id, ...d }] as const)).reverse());
export const categoriesOf = (apps: UtopiaPackage[]) => [...new Set(apps.flatMap((p) => p.utopia.contributes?.categories ?? []))];


/** What fills one slot ("appId.slotId"): items from contributing apps, cut to the fields the slot declares (the slot's owner must be a contributor too), capped at its `max`. Fillers keep their own order after the first app. */
export const slotItems = (apps: UtopiaPackage[], slot: string): { app: string; item: Record<string, unknown> }[] => {
  const [owner, id] = slot.split(".");
  const def = apps.find((p) => p.utopia.id === owner)?.utopia.contributes?.slots?.[id];
  if (!def) return [];
  const keep = Object.keys(def.fields);
  return apps.flatMap((p) => (p.utopia.contributes?.fills?.[slot] ?? []).map((it) => ({ app: p.utopia.id, item: Object.fromEntries(keep.filter((k) => k in it).map((k) => [k, it[k]])) })))
    .slice(0, def.max ?? 20);
};
