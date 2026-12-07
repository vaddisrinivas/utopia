// What the home screen shows across apps: widgets, what's coming up, and where a shared thing can go.
import { getAt, parsePointer, type JsonObject } from "../a2ui";
import { library } from "./device";
import { initialData, type UtopiaPackage } from "./package";
import { AppRuntime } from "./runtime";

type Row = Record<string, unknown>;
const SKIP = ["view", "ui", "draft", "stats", "$apps"];
const lists = (pkg: UtopiaPackage) => (Object.entries(library.data(pkg.utopia.id) ?? initialData(pkg)) as [string, unknown][]).filter((e): e is [string, Row[]] => Array.isArray(e[1]) && !SKIP.includes(e[0]) && !e[0].startsWith("$"));

/** The shared data an app asked for (`uses`), from apps that agreed to share it (`shares`). */
export const linked = (pkg: UtopiaPackage) => {
  const out: Record<string, Row> = {};
  for (const use of pkg.utopia.uses ?? []) {
    const [app, key] = use.split("/"), src = library.get(app);
    if (src?.utopia.shares?.includes(key)) (out[app] ??= {})[key] = (library.data(app) ?? initialData(src))[key] ?? null;
  }
  return out as JsonObject;
};

export type Widget = { app: UtopiaPackage; stats: { label: string; value: string; pct?: number }[] };
const fmt = (v: unknown, unit = "") => (typeof v === "number" ? `${+v.toFixed(v < 10 ? 1 : 0)}` : String(v ?? "–")) + unit;

/** No declared widget: the Stat tiles on the app's first screen are its widget. */
const stats = (app: UtopiaPackage): NonNullable<UtopiaPackage["utopia"]["widget"]> =>
  ((app.messages.find((m) => "createSurface" in m) as { createSurface?: { components?: Row[] } } | undefined)?.createSurface?.components ?? [])
    .filter((x) => x.component === "Stat" && typeof x.label === "string" && typeof (x.value as Row)?.["@path"] === "string")
    .slice(0, 3).map((x) => ({ label: x.label as string, value: (x.value as Row)["@path"] as string }));

/** An app's widget (declared, or its Stat tiles), computed fresh (the app's own computed values, with its linked data) without opening it. */
export function widget(app: UtopiaPackage): Widget | null {
  const w = app.utopia.widget ?? stats(app);
  if (!w.length) return null;
  try {
    const d = new AppRuntime(app, library.data(app.utopia.id), { linked: () => linked(app) }).data, at = (p?: string) => (p ? getAt(d, parsePointer(p) ?? []) : undefined);
    return { app, stats: w.slice(0, 3).map((s) => { const v = at(s.value), of = Number(at(s.of)); return { label: s.label, value: fmt(v, s.unit), pct: of > 0 ? Math.min(1, Number(v) / of) : undefined }; }) };
  } catch {
    return null;
  }
}

const day = (offset: number) => new Date(Date.now() + offset * 864e5 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
export const when = (d: string) => (d === day(0) ? "Today" : d === day(1) ? "Tomorrow" : new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }));
export const isToday = (d: string) => d === day(0);

/** Anything dated in the next week, from every app's lists. */
export function comingUp(apps: UtopiaPackage[]) {
  const from = day(0), to = day(7), out: { app: UtopiaPackage; date: string; text: string; key: string }[] = [];
  for (const app of apps)
    for (const [, items] of lists(app))
      for (const item of items) {
        if (!item || typeof item !== "object" || item.done === true) continue;
        const vals = Object.entries(item).filter(([f]) => f !== "id").map(([, v]) => v);
        const date = vals.find((v): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) && v.slice(0, 10) >= from && v.slice(0, 10) <= to);
        const text = vals.find((v) => typeof v === "string" && v !== date && !/^\d{4}-/.test(v));
        if (date && text) out.push({ app, date: date.slice(0, 10), text: String(text), key: `${app.utopia.id}/${String(item.id)}/${date}` });
      }
  return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
}

/** Every list in every app: where something shared from another app (share sheet) can be dropped. */
export const dropTargets = (apps: UtopiaPackage[]) => apps.flatMap((app) => lists(app).map(([key, items]) => ({ app, key, n: items.length })));

export type Shared = { text?: string; url?: string; file?: string; name?: string };
const TEXT = /^(title|name|text|note|body|label|what|content|caption|description)$/i, BODY = /^(body|notes?|content|description|details|text)$/i, URL_ = /^(url|link|href|source|web)$/i, FILE = /^(image|photo|picture|uri|file|media|img)$/i;

/** Adds a shared thing to an app's list, shaped like the items already there. */
export function drop(app: UtopiaPackage, key: string, s: Shared) {
  const d = library.data(app.utopia.id) ?? initialData(app), items = (d[key] ?? []) as Row[], like = items.find((i) => i && typeof i === "object") ?? {};
  const keys = Object.keys(like).filter((k) => k !== "id"), first = (re: RegExp) => keys.find((k) => re.test(k));
  const text = s.text?.trim() || s.name || s.url || "", row: Row = {};
  const t = first(TEXT) ?? (keys.length ? keys.find((k) => typeof like[k] === "string" && !/^\d{4}-/.test(String(like[k]))) : "text") ?? "text";
  row[t] = text;
  const u = first(URL_) ?? keys.find((k) => k !== t && BODY.test(k)) ?? (keys.length ? undefined : "url"); // no link field: the body, else the title
  if (s.url && s.url !== text) u ? (row[u] = s.url) : (row[t] = `${text} ${s.url}`);
  if (s.file) row[first(FILE) ?? "image"] = s.file;
  for (const k of keys) if (!(k in row)) row[k] = typeof like[k] === "boolean" ? false : typeof like[k] === "string" && /^\d{4}-\d{2}-\d{2}/.test(String(like[k])) ? day(0) : (row[k] ?? (typeof like[k] === "number" ? 0 : ""));
  library.save(app.utopia.id, { ...d, [key]: [{ id: Date.now().toString(36), ...row }, ...items] } as JsonObject);
}

/** The home layout you picked in Settings. */
export const HOMES = { springboard: "Springboard", index: "Index", command: "Command" } as const;
export type HomeStyle = keyof typeof HOMES;
export const homeStyle = (): HomeStyle => (globalThis.localStorage.getItem("utopia:home") as HomeStyle) || "springboard";
