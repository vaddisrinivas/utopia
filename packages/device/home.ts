// What the home screen shows across apps: widgets, what's coming up, and where a shared thing can go.
import { workOf } from "@utopia/net/manage";
import { heldBy } from "@utopia/net/rules";
import { fold } from "@utopia/util/text";
import { ymd } from "@utopia/util/date";
import { isPrivate, isShut, openRows, outside } from "@utopia/runtime/shut";
import { textMark } from "@utopia/blocks/mark";
import { isGameApp } from "@utopia/spec/gameEntry";
import { getAt, parsePointer, type JsonObject } from "@utopia/a2ui";
import { open } from "@utopia/sync/channel";
import type { DataHit } from "@utopia/runtime/onebox";
import { library } from "./device";
import { homeFolders } from "@utopia/sync/folder";
import type { HomeFolder } from "@utopia/util/homeFolder";
import { newId } from "@utopia/util/id";
import { acceptsOf, EXTRA_CATEGORIES, initialData, type Accepts, type UtopiaPackage } from "@utopia/runtime/package";
import { categoriesOf, contributors, typesOf, type Draw, type Part } from "@utopia/runtime/contributes";
import { adoptTypes } from "@utopia/blocks/types";
import { links } from "@utopia/runtime/perms";
import { usable } from "@utopia/runtime/ran";
import { AppRuntime } from "@utopia/runtime/runtime";
import { link } from "@utopia/util/brand";
import { locale, nm, w } from "@utopia/util/say";
import { hasSeed, isDemo, removable, prepare, seedLists, startData, withoutDemo } from "@utopia/runtime/demoData";

type Row = Record<string, unknown>;

// Home and the sidebar read every app on each redraw. A file (or an app's data) is parsed again only when its stored text
// changes, so every way it can change (install, update, remove, sync, Undo, a restore, another tab) shows at once without
// telling these caches; on the web the stored text is the same string each read, so checking it costs nothing.
// What they return is shared: read it, never change it.
const raw = (k: string) => globalThis.localStorage?.getItem(k) ?? null;
const parsed = new Map<string, { text: string; v: unknown }>();
const kept = <T,>(k: string, load: () => T): T => {
  const text = raw(k), hit = parsed.get(k);
  if (text === null) return (parsed.delete(k), load()); // nothing stored there: ask the library as it is
  if (hit?.text === text) return hit.v as T;
  const v = load();
  parsed.set(k, { text, v });
  return v;
};
/** The installed apps, in order (as `library.all()`), each file parsed once until it changes. */
export function installed(): UtopiaPackage[] {
  const ids = library.ids().filter((id) => !isGameApp(id)), have = new Set(ids);
  for (const k of parsed.keys()) if (!have.has(k.replace(/^utopia:(pkg|data):/, ""))) parsed.delete(k); // removed apps
  const all = ids.flatMap((id) => kept(`utopia:pkg:${id}`, () => library.get(id)) ?? []);
  adopt(all);
  return all;
}
/** What installed, allowed apps contribute (contributes.ts): their apps, in install order. */
export const contributing = (apps = installed()) => contributors(apps, usable);
/** Their shared types and Discover categories join the registries (a removed or revoked app's leave). */
const adopt = (apps: UtopiaPackage[]) => {
  const c = contributing(apps);
  adoptTypes(typesOf(c));
  EXTRA_CATEGORIES.splice(0, EXTRA_CATEGORIES.length, ...categoriesOf(c));
};
const dataOf = (id: string) => (isShut(id) ? library.data(id) : kept(`utopia:data:${id}`, () => library.data(id))); // locked and shut: its stored text doesn't change, so never the copy read while open
/** A result per app, kept while what it's worked out from stays the same: the app file, its stored data and `more`. Not kept when it has no stored data, as nothing would say when that changes. */
const per = <T,>(cache: Map<string, { at: unknown[]; v: T }>, app: UtopiaPackage, more: unknown[], make: () => T): T => {
  const text = raw(`utopia:data:${app.utopia.id}`), at = [app, text, isShut(app.utopia.id), ...more], hit = cache.get(app.utopia.id);
  if (text !== null && hit && hit.at.length === at.length && hit.at.every((x, i) => x === at[i])) return hit.v;
  const v = make();
  if (text === null) cache.delete(app.utopia.id);
  else cache.set(app.utopia.id, { at, v });
  return v;
};

const SKIP = ["view", "ui", "draft", "stats", "$apps", "$me", "$model"];
/** An app's lists as other places may show them (search, Coming up, the watch and the car): none of an app with a lock, no row the person locked. */
export const lists = (pkg: UtopiaPackage) => (isPrivate(pkg.utopia.id) ? [] : stored(pkg).map(([k, rows]): [string, Row[]] => [k, openRows(rows, pkg.utopia.id)]));
/** One list of an app for a page of the person's own, with the same two rules. */
export const rowsOf = (id: string, list: string) => (isPrivate(id) ? [] : openRows((library.data(id)?.[list] ?? []) as Row[], id));
const stored = (pkg: UtopiaPackage) => (Object.entries(dataOf(pkg.utopia.id) ?? startData(pkg)) as [string, unknown][]).filter((e): e is [string, Row[]] => Array.isArray(e[1]) && !SKIP.includes(e[0]) && !e[0].startsWith("$"));

/** The shared data an app asked for (`uses`), from apps that agreed to share it (`shares`); nothing unless you allowed the reading app, and not links you switched off. */
/** Other apps' granted data for this app, read through its channel handle (channel.ts), mounted at /$apps. */
export const linked = (pkg: UtopiaPackage) => open(pkg.utopia.id).linked();

/** Each `uses` entry that would read nothing, with why: the app isn't installed, or doesn't share that key. */
export const linkProblems = (pkg: UtopiaPackage): Record<string, string> =>
  Object.fromEntries((pkg.utopia.uses ?? []).filter((use) => use.includes("/")).flatMap((use) => {
    const [app, key] = use.split("/"), src = library.get(app);
    return !src ? [[use, w("install it to connect")]] : isShut(app) ? [[use, w("{name} is locked", { name: nm(src) })]] : library.narrow(src).utopia.shares?.includes(key) ? [] : [[use, w("{name} doesn't share it", { name: nm(src) })]];
  }));

/** `pic` is what a picture line draws (the `picture` native's arguments); the phone turns it into `image`, a file the widget shows. */
type Stat = { label: string; value: string; pct?: number; pic?: Draw & { values?: unknown; data?: unknown }; image?: string };
export type Widget = { app: UtopiaPackage; stats: Stat[] };
const fmt = (v: unknown, unit = "") => (typeof v === "number" ? `${+v.toFixed(v < 10 ? 1 : 0)}` : String(v ?? "–")) + (/^[\p{L}]/u.test(unit) ? ` ${unit}` : unit); // "6 glasses" but "72%" / "$"

/** No declared widget: the Stat tiles on the app's first screen are its widget. */
const stats = (app: UtopiaPackage): NonNullable<UtopiaPackage["utopia"]["widget"]> =>
  ((app.messages.find((m) => "createSurface" in m) as { createSurface?: { components?: Row[] } } | undefined)?.createSurface?.components ?? [])
    .filter((x) => x.component === "Stat" && typeof x.label === "string" && typeof (x.value as Row)?.["@path"] === "string")
    .slice(0, 3).map((x) => ({ label: x.label as string, value: (x.value as Row)["@path"] as string }));

const widgets = new Map<string, { at: unknown[]; v: Widget | null }>();
/** What the lists other apps share with it are worked out from: when one of these changes, so may its widget and card. */
const given = (app: UtopiaPackage) => [...(app.utopia.uses ?? []), ...(app.utopia.reads ?? [])].flatMap((u) => { const id = u.split(/[/.]/)[0]; return [raw(`utopia:had:${id}`), links.isOff(app.utopia.id, u), raw(`utopia:pkg:${id}`), raw(`utopia:data:${id}`), isPrivate(id)]; });
/**
 * An app's widget (declared, or its Stat tiles): the app's own computed values, with its linked data, without opening it.
 * Kept until the app, its data, the minute (formulas read today() and now()) or what `linked` reads changes.
 */
export const widget = (app: UtopiaPackage): Widget | null =>
  per(widgets, app, [Math.floor(Date.now() / 6e4), library.granted(app.utopia.id), raw(`utopia:had:${app.utopia.id}`), ...given(app)], () => compute(app));
/** A widget or card line as the widgets draw it: a number (a progress with `of`), a text, or a list's first items, one line each. */
const line = (app: string, at: (p?: string) => unknown, s: Part): Widget["stats"] => {
  const v = at(s.value);
  if (s.kind === "list") return openRows(Array.isArray(v) ? v : [], app).slice(0, s.max ?? 3).map((x, i) => ({ label: i ? "" : s.label, value: typeof x === "object" && x ? String((s.field ? (x as Row)[s.field] : Object.values(x).find((y) => typeof y === "string")) ?? "") : String(x) }));
  if (s.kind === "picture" && s.draw) return [{ label: s.label, value: "", pic: { ...s.draw, values: v, data: v } }];
  if (s.kind === "text") return [{ label: s.label, value: String(v ?? "") }];
  const of = Number(at(s.of));
  return [{ label: s.label, value: fmt(v, s.unit), pct: of > 0 ? Math.min(1, Number(v) / of) : undefined }];
};
/** An app's data while it still holds sample rows, tagged; never a locked app's. */
export const sampleData = (app: UtopiaPackage): JsonObject | undefined => {
  const saved = dataOf(app.utopia.id), d = saved?.$locked || isShut(app.utopia.id) ? undefined : prepare(app, saved);
  return d && removable(app, d) ? d : undefined;
};
export const hasSamples = () => installed().some((a) => sampleData(a));
/** No row of the person's own yet in the lists the app keeps (sample rows don't count), so a figure about it could only say 0. */
export function nothingYet(app: UtopiaPackage): boolean {
  const saved = dataOf(app.utopia.id), d = saved?.$locked || isShut(app.utopia.id) ? undefined : prepare(app, saved) ?? initialData(app);
  const seeds = Object.keys(seedLists(app)), keys = seeds.length ? seeds : lists(app).map(([k]) => k);
  return !!d && keys.length > 0 && keys.every((k) => !(Array.isArray(d[k]) ? (d[k] as unknown[]) : []).some((r) => !isDemo(r)));
}
/** An app that brings examples and has nothing of the person's own: widgets and the watch show its name, not a 0. */
export const onlySamples = (app: UtopiaPackage) => hasSeed(app) && nothingYet(app);
/** An app's lines worked out from its own data, without opening it (a locked app's numbers stay in it). */
const lines = (app: UtopiaPackage, parts: Part[], max: number): Widget["stats"] | null => {
  if (isPrivate(app.utopia.id)) return [{ label: w("Open it to see"), value: workOf(app.utopia.id) ? "" : "Locked" }];
  try {
    const saved = prepare(app, library.data(app.utopia.id)); // no sample rows, from this app or a linked one, and nothing of a linked one with a lock
    const d = AppRuntime.values(app, saved && withoutDemo(saved), () => Object.fromEntries(Object.entries(linked(app)).map(([k, v]) => [k, isPrivate(k) ? {} : withoutDemo(v as JsonObject)]))), at = (p?: string) => (p ? getAt(d, parsePointer(p) ?? []) : undefined);
    return parts.flatMap((s) => line(app.utopia.id, at, s)).slice(0, max);
  } catch {
    return null;
  }
};
function compute(app: UtopiaPackage): Widget | null {
  const rich = library.granted(app.utopia.id) ? app.utopia.contributes?.widget : undefined, w: Part[] = rich ?? app.utopia.widget ?? stats(app);
  if (!w.length) return null;
  const s = onlySamples(app) ? [] : lines(app, w, rich ? 6 : 3); // nothing of the person's own: the app's name, not a 0
  return s && { app, stats: s };
}

/** Home cards from allowed apps (`contributes.home`): a title, up to 3 lines of the app's own data, and where a tap goes. */
export type Card = { app: UtopiaPackage; title: string; to: { id: string; screen?: string }; stats: Widget["stats"] };
const cards = new Map<string, { at: unknown[]; v: Card | null }>();
export const homeCards = (apps: UtopiaPackage[] = installed()): Card[] => contributing(apps).flatMap((app) => {
  const c = app.utopia.contributes?.home;
  return c && !onlySamples(app) ? per(cards, app, [Math.floor(Date.now() / 6e4), ...given(app)], () => { const s = lines(app, c.lines ?? [], 3); return s && { app, title: c.title ?? app.name, to: { id: app.utopia.id, screen: c.screen }, stats: s }; }) ?? [] : [];
});

/**
 * What the phone's home-screen widget shows (P17 iOS, P18 Android read the same): plain JSON, written by the app, never app code.
 * The first 4 pinned apps that have a widget (small shows 1, medium 2, large 4); a tap opens `url`. A managed workspace's app: its name only, since the phone keeps and backs up what a widget is handed.
 */
export type WidgetSnapshot = { v: 1; at: number; apps: { id: string; name: string; icon: string; color: string; url: string; stats: Stat[] }[] };
export const widgetSnapshot = (apps: UtopiaPackage[] = heldBy() ? [] : installed(), pinned: string[] = library.pinned()): WidgetSnapshot => outside("kept", () => ({
  v: 1, at: Date.now(),
  apps: pinned.flatMap((id) => { const a = apps.find((p) => p.utopia.id === id), w = a && widget(a); return w ? [w] : []; }).slice(0, 4)
    .map(({ app, stats }) => ({ id: app.utopia.id, name: app.name, icon: textMark(app.utopia.icon), color: app.utopia.color ?? "#4f7cff", url: link(`app/${encodeURIComponent(app.utopia.id)}`), stats: stats.map(({ pct, pic, label, value }) => ({ label, value, ...(pct !== undefined && { pct }), ...(pic && { pic }) })) })),
}));

/** Calendar arithmetic, not +24h: across a daylight-saving change a day is 23 or 25 hours, and the old offset-of-now trick kept the day right. */
export const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return ymd(d); };
export const when = (d: string) => (d === day(0) ? w("Today") : d === day(1) ? w("Tomorrow") : new Date(`${d}T12:00`).toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric" }));
export const isToday = (d: string) => d === day(0);

/** The runtime's mark of when a row was added (runtime.ts append: a full instant, not in the future): not a date the person set. */
const isStamp = (v: unknown) => typeof v === "string" && /T.*\.\d{3}Z$/.test(v) && Date.parse(v) <= Date.now();
type Soon = { app: UtopiaPackage; date: string; text: string; key: string; entry: string };
const soon = new Map<string, { at: unknown[]; v: Soon[] }>();
const first6 = (out: Soon[]) => out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
const isId = (v: string) => /^(?=.*\d)[\da-z]{8,}(-[\da-f]{4}){0,3}(-[\da-f]{12})?$/.test(v);
/** What a row is called: its title or name, else its first words, where the id of another row of the app stands for that row. "" while only an id is known. */
const called = (row: Row, all: () => Row[], follow = true): string => {
  const words = Object.entries(row).filter((e): e is [string, string] => e[0] !== "id" && typeof e[1] === "string" && !!e[1] && !/^\d{4}-/.test(e[1])), own = words.find(([f]) => ["title", "name"].includes(f.toLowerCase())), v = (own ?? words[0])?.[1] ?? "";
  const to = all().find((r) => r && r !== row && r.id === v);
  return to ? (follow ? called(to, all, false) : "") : !own && isId(v) ? "" : v;
};
/** Anything dated in the next week, from every app's lists (each app's soonest kept until its data or the day changes). */
export function comingUp(apps: UtopiaPackage[]) {
  const from = day(0), to = day(7);
  return first6(apps.flatMap((app) => per(soon, app, [from], () => {
    const out: Soon[] = [], mine = lists(app), all = () => mine.flatMap(([, rows]) => rows);
    for (const [list, items] of mine)
      for (const item of items) {
        if (!item || typeof item !== "object" || item.done === true || item.kind === "done" || isDemo(item)) continue; // `kind`: a tick in a log is over as well
        const vals = Object.entries(item).filter(([f, v]) => f !== "id" && !(f === "at" && isStamp(v))).map(([, v]) => v);
        const date = vals.find((v): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) && v.slice(0, 10) >= from && v.slice(0, 10) <= to);
        const text = date && called(item, all);
        if (date && text) out.push({ app, date: date.slice(0, 10), text, key: `${app.utopia.id}/${String(item.id)}/${date}`, entry: `${list}:${String(item.id)}` });
      }
    return first6(out); // an app's 7th soonest can't be among the 6 soonest of all
  })));
}

/**
 * Every list in every app: where something shared from another app (share sheet) can be dropped. Lists that declare
 * `accepts` come first (those that take the shared link or file before the rest), then the apps used last (`recent`).
 */
export function dropTargets(apps: UtopiaPackage[], s: Shared = {}, recent: (app: string) => number = () => 0) {
  const fit = (a?: Accepts) => (a ? 1 + (["url", "file"] as const).filter((r) => s[r] && a[r]).length : 0);
  // an app that says which lists take things is offered with those only, not with its board columns or its checklists' steps
  const open = (app: UtopiaPackage) => { const all = stored(app), said = all.filter(([key]) => acceptsOf(app, key)); return said.length ? said : all; };
  return apps.flatMap((app) => open(app).map(([key, items]) => ({ app, key, n: isShut(app.utopia.id) ? 0 : items.length, fit: fit(acceptsOf(app, key)) })))
    .sort((a, b) => b.fit - a.fit || recent(b.app.utopia.id) - recent(a.app.utopia.id));
}

type Hit = DataHit;
/** Folded text with, for each folded char, where it sits in the original (so a snippet keeps its accents). */
const folded = (s: string) => {
  let f = ""; const at: number[] = [];
  [...s].forEach((ch, i) => { const g = fold(ch); for (let k = 0; k < g.length; k++) at.push(i); f += g; });
  return { f, at, chars: [...s] };
};

/**
 * Text inside your apps' lists, for the home Search: only apps you allowed, string fields only, case and accents ignored.
 * At most `max` hits and `ms` of work; `more` says it stopped early. Never reads `$` keys or the lists `lists()` skips.
 */
export function find(q: string, apps: UtopiaPackage[] = installed(), max = 50, ms = 30) {
  const needle = fold(q.trim()), hits: Hit[] = [], t0 = performance.now();
  let more = false;
  if (!needle) return { hits, more };
  // what the person saved first, then the starting rows of apps never opened: the time limit must never be spent on sample data before their own text is read
  const ordered = [...apps.filter((x) => dataOf(x.utopia.id) != null), ...apps.filter((x) => dataOf(x.utopia.id) == null)];
  for (const app of ordered) {
    if (!usable(app.utopia.id)) continue;
    for (const [key, items] of lists(app))
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        if (hits.length >= max || performance.now() - t0 > ms) return { hits, more: true };
        for (const [field, v] of Object.entries(item)) {
          if (field === "id" || typeof v !== "string" || field.startsWith("$") || !fold(v).includes(needle)) continue; // cheap check first; the char map only for a match
          const { f, at, chars } = folded(v), i = f.indexOf(needle);
          if (i < 0) continue;
          const a = Math.max(0, at[i] - 24), b = Math.min(chars.length, at[i + needle.length - 1] + 40);
          hits.push({ app, key, text: `${a ? "…" : ""}${chars.slice(a, b).join("").trim()}${b < chars.length ? "…" : ""}`, ...(typeof item.id === "string" || typeof item.id === "number" ? { id: String(item.id) } : {}) });
          break;
        }
      }
  }
  return { hits, more };
}

export type Shared = { text?: string; url?: string; file?: string; name?: string };
/** A shared `*.utopia.json` (or `.yaml`) is an app to install (the open screen), not something for /share to drop into a list. */
export const isAppFile = (s: Shared) => !!s.file && [s.name, s.file].some((n) => /\.utopia\.(json|ya?ml)$/i.test(n ?? ""));
const TEXT = /^(title|name|text|note|body|label|what|content|caption|description)$/i, BODY = /^(body|notes?|content|description|details|text)$/i, URL_ = /^(url|link|href|source|web)$/i, FILE = /^(image|photo|picture|uri|file|media|img)$/i;

/** Adds a shared thing to an app's list: into the fields the list declares (`accepts`), else ones guessed from its items' field names. False: not saved. */
export function drop(app: UtopiaPackage, key: string, s: Shared) {
  const d = library.data(app.utopia.id) ?? initialData(app), items = (d[key] ?? []) as Row[], like = items.find((i) => i && typeof i === "object") ?? {};
  const keys = Object.keys(like).filter((k) => k !== "id"), first = (re: RegExp) => keys.find((k) => re.test(k)), a = acceptsOf(app, key) ?? {};
  const text = s.text?.trim() || s.name || s.url || "", row: Row = {};
  const t = a.text ?? first(TEXT) ?? (keys.length ? keys.find((k) => typeof like[k] === "string" && !/^\d{4}-/.test(String(like[k]))) : "text") ?? "text";
  row[t] = text;
  const u = a.url ?? first(URL_) ?? keys.find((k) => k !== t && BODY.test(k)) ?? (keys.length ? undefined : "url"); // no link field: the body, else the title
  if (s.url && u && u !== t && (s.url !== text || a.url)) row[u] = s.url; // a declared link field keeps even a bare link
  else if (s.url && s.url !== text) row[t] = `${text} ${s.url}`;
  if (s.file) row[a.file ?? first(FILE) ?? "image"] = s.file;
  if (a.date && !(a.date in row)) row[a.date] = day(0);
  for (const k of keys) if (!(k in row)) row[k] = typeof like[k] === "boolean" ? false : typeof like[k] === "string" && /^\d{4}-\d{2}-\d{2}/.test(String(like[k])) ? day(0) : (row[k] ?? (typeof like[k] === "number" ? 0 : ""));
  return library.save(app.utopia.id, { ...d, [key]: [{ id: Date.now().toString(36), ...row }, ...items] } as JsonObject) !== false; // save returns nothing when stored
}

/** The home layout you picked in Settings. */
export const HOMES = { springboard: "Springboard", index: "Index", command: "Command" } as const;
export type HomeStyle = keyof typeof HOMES;
export const homeStyle = (): HomeStyle => (globalThis.localStorage.getItem("utopia:home") as HomeStyle) || "springboard";

// --- folders: { id, name, apps } on the home screen, kept with the home order so they sync (snapshot, folder index, backup) ---
const FOLDERS = "utopia:folders", ARCHIVED = "utopia:archived", FROZEN = "utopia:homeFrozen", homes = new Set<() => void>();
const tell = () => homes.forEach((f) => f());
/** Screens that show folders or pins redraw when either changes. */
export const onHome = (f: () => void) => (homes.add(f), () => void homes.delete(f));
const put = (all: HomeFolder[]) => (globalThis.localStorage.setItem(FOLDERS, JSON.stringify(homeFolders(all))), library.syncSoon(), tell());
const clean = (n: string) => Array.from(n.trim().replace(/\s+/g, " ")).slice(0, 40).join("");
/** Apps put away: off Home's grid and lists, still found by search and openable, with their data and reminders as they were. This device only. */
export const archived = (): string[] => { try { const l = JSON.parse(globalThis.localStorage.getItem(ARCHIVED) ?? "[]"); return Array.isArray(l) ? l : []; } catch { return []; } };
export function setArchived(id: string, on: boolean) {
  globalThis.localStorage.setItem(ARCHIVED, JSON.stringify(on ? [...new Set([...archived(), id])] : archived().filter((x) => x !== id)));
  tell();
}
/** A frozen Home keeps its layout (pins, folders, order) as you left it: a sync from another device, the assistant, a workflow or voice cannot move anything; only you, by hand, here. */
export const homeFrozen = (): boolean => globalThis.localStorage.getItem(FROZEN) === "1";
export function freezeHome(on: boolean) {
  if (on) globalThis.localStorage.setItem(FROZEN, "1"); else globalThis.localStorage.removeItem(FROZEN);
  tell();
}
/** Your folders. A removed app keeps its place in one, so Undo (or getting it again) puts it back there; screens show installed apps only. */
export const folders = (): HomeFolder[] => {
  try {
    return homeFolders(JSON.parse(globalThis.localStorage.getItem(FOLDERS) ?? "[]"));
  } catch {
    return [];
  }
};
export const folderOf = (app: string) => folders().find((f) => f.apps.includes(app));
/** Moves an app to the end of a folder, or with no folder back to the top level. */
export const moveTo = (app: string, folder?: string) => put(folders().map((f) => ({ ...f, apps: [...f.apps.filter((a) => a !== app), ...(f.id === folder ? [app] : [])] })));
/** A new folder, last, holding the apps given (out of any other folder). Returns its id. */
export function newFolder(n: string, ...apps: string[]) {
  const id = newId();
  put([...folders().map((f) => ({ ...f, apps: f.apps.filter((a) => !apps.includes(a)) })), { id, name: clean(n) || "Folder", apps }]);
  return id;
}
export const renameFolder = (id: string, n: string) => void (clean(n) && put(folders().map((f) => (f.id === id ? { ...f, name: clean(n) } : f))));
/** Deletes a folder; its apps return to the top level. Returns an Undo: the folder back in its place, with those of its apps not since filed elsewhere. */
export function deleteFolder(id: string) {
  const all = folders(), at = all.findIndex((f) => f.id === id), gone = all[at];
  if (!gone) return () => undefined;
  put(all.filter((f) => f.id !== id));
  return () => {
    const now = folders().filter((f) => f.id !== id), filed = new Set(now.flatMap((f) => f.apps));
    now.splice(at, 0, { ...gone, apps: gone.apps.filter((a) => !filed.has(a)) });
    put(now);
  };
}
/** Pins or unpins an app (pins stay on this device). True when it's pinned now. */
export const togglePin = (id: string) => (library.pin(id), tell(), library.pinned().includes(id));
const OPENED = "utopia:folders:open";
/** Folders you opened in a list (the sidebar, the Index home); they start closed. This device only: how a screen looks, not your data. */
export const opened = (): string[] => {
  try {
    const x = JSON.parse(globalThis.localStorage.getItem(OPENED) ?? "[]");
    return Array.isArray(x) ? x : [];
  } catch {
    return [];
  }
};
export const toggleOpen = (id: string) => (globalThis.localStorage.setItem(OPENED, JSON.stringify(opened().includes(id) ? opened().filter((x) => x !== id) : [...opened(), id])), tell());

// --- per-app icon overrides: your own glyph, emoji or image (and colour) for an app, kept with the home layout (this
// key), never in the app file — so an update, which rewrites the app and its data, leaves it untouched. Keyed by app id;
// `resolveIcon` falls back to the app's own icon/colour. Lives on this device (device.ts owns the sync snapshot). ---
const ICONS = "utopia:icons";
/** One of glyph/emoji/image (checked in that order by `resolveIcon`), with an optional colour. */
export type IconOverride = { glyph?: string; emoji?: string; image?: string; color?: string };
/** Every app's icon override, by app id. Shared: read it, don't change it. */
export const iconOverrides = (): Record<string, IconOverride> => {
  try {
    const x = JSON.parse(globalThis.localStorage.getItem(ICONS) ?? "{}");
    return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, IconOverride>) : {};
  } catch {
    return {};
  }
};
/** The override set for one app, if any. */
export const iconOverride = (id: string): IconOverride | undefined => iconOverrides()[id];
const putIcons = (all: Record<string, IconOverride>) => (globalThis.localStorage.setItem(ICONS, JSON.stringify(all)), tell());
/** Sets an app's icon override (image wins over glyph over emoji); an override with nothing in it clears it. */
export function setIconOverride(id: string, o: IconOverride) {
  const clean: IconOverride = {};
  if (o.image) clean.image = o.image;
  else if (o.glyph) clean.glyph = o.glyph;
  else if (o.emoji?.trim()) clean.emoji = o.emoji.trim().slice(0, 16);
  if (o.color) clean.color = o.color;
  const all = iconOverrides();
  if (!Object.keys(clean).length) delete all[id];
  else all[id] = clean;
  putIcons(all);
}
/** Removes an app's icon override, back to the app's own icon. */
export const clearIconOverride = (id: string) => { const all = iconOverrides(); if (id in all) (delete all[id], putIcons(all)); };

// --- U4 home-screen customization: how the home grid looks, kept with the home layout (this key), on this device. Grid
// size (icon size / columns), app labels on/off, larger widget tiles, a background (colour or image) and per-folder cover
// images. Read fresh on each home redraw; a change fires `onHome`, so the grid, dock and folders redraw at once. ---
const CUSTOM = "utopia:home-custom";
/** The three grid sizes, each a per-column min width, the icon size, and the fewest columns. `medium` is the current grid. */
export type GridSize = "small" | "medium" | "large";
const GRID: Record<GridSize, { min: number; icon: number; cols: number }> = {
  small: { min: 92, icon: 44, cols: 5 },
  medium: { min: 112, icon: 56, cols: 4 },
  large: { min: 140, icon: 68, cols: 3 },
};
/** A colour or an image behind the home grid. */
export type HomeBackground = { color?: string; image?: string };
/** Everything you can change about the home screen's look. All optional; an old (or empty) file keeps the defaults. */
export type HomeCustom = { size?: GridSize; labels?: boolean; bigWidgets?: boolean; bg?: HomeBackground; covers?: Record<string, string> };
/** Your home-screen look. Shared: read it, don't change it. Falls back to {} on a missing or broken value. */
export const homeCustom = (): HomeCustom => {
  try {
    const x = JSON.parse(globalThis.localStorage.getItem(CUSTOM) ?? "{}");
    return x && typeof x === "object" && !Array.isArray(x) ? (x as HomeCustom) : {};
  } catch {
    return {};
  }
};
// theme.ts's WALLPAPER_ACCENT_KEY — a literal here so this data layer doesn't import the renderer (home-custom test pins it).
const WALLPAPER_ACCENT = "utopia:wallpaperAccent";
const putCustom = (next: HomeCustom) => {
  // Mirror a chosen background colour into the appearance "wallpaper" accent (theme.ts samples this key on load).
  const col = next.bg?.color;
  if (col && /^#[0-9a-f]{6}$/i.test(col)) globalThis.localStorage.setItem(WALLPAPER_ACCENT, col);
  else if (!next.bg?.color && !next.bg?.image) globalThis.localStorage.removeItem(WALLPAPER_ACCENT);
  globalThis.localStorage.setItem(CUSTOM, JSON.stringify(next));
  tell();
};
/** Merges a patch into the home look; keys set to undefined are dropped so the defaults return. */
export function setHomeCustom(patch: Partial<HomeCustom>) {
  const next: HomeCustom = { ...homeCustom(), ...patch };
  if (next.bg && !next.bg.color && !next.bg.image) delete next.bg;
  if (next.covers && !Object.keys(next.covers).length) delete next.covers;
  for (const k of Object.keys(next) as (keyof HomeCustom)[]) if (next[k] === undefined) delete next[k];
  putCustom(next);
}
/** The grid size you chose, else the default `medium`. */
export const gridSize = (): GridSize => homeCustom().size ?? "medium";
/** The per-column min width, icon size and fewest columns for the current grid size. */
export const gridMetrics = () => GRID[gridSize()];
/** Whether app names show under their icons (default true). */
export const showLabels = () => homeCustom().labels !== false;
/** Whether the home widget tiles are drawn larger (default false). */
export const bigWidgets = () => homeCustom().bigWidgets === true;
/** The home background if one is set (a colour or image), else undefined. */
export const homeBackground = (): HomeBackground | undefined => { const b = homeCustom().bg; return b && (b.color || b.image) ? b : undefined; };
/** A folder's cover image, if you set one. */
export const folderCover = (id: string): string | undefined => homeCustom().covers?.[id];
/** Sets (or, with no uri, clears) a folder's cover image. */
export const setFolderCover = (id: string, uri?: string) => {
  const covers = { ...homeCustom().covers };
  if (uri) covers[id] = uri; else delete covers[id];
  setHomeCustom({ covers });
};
/** What to draw for an app's icon: its override when set, else the app's own icon and colour. Exactly one of image/glyph/emoji. */
export type IconLook = { image?: string; glyph?: string; emoji?: string; color?: string };
export function resolveIcon(pkg: UtopiaPackage): IconLook {
  const o = iconOverride(pkg.utopia.id), color = o?.color ?? pkg.utopia.color;
  if (o?.image) return { image: o.image, color };
  if (o?.glyph) return { glyph: o.glyph, color };
  if (o?.emoji) return { emoji: o.emoji, color };
  return { emoji: pkg.utopia.icon, color };
}
