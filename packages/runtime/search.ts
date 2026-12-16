// One index over every installed app's list items, for the shell search screen (src/app/find.tsx) and the OS
// (iOS Core Spotlight, Android app search — src/shell/osSearch.ts). Only apps you allowed are read; string/number
// fields only, case and accents ignored. Field labels follow a list's shared type (utopia.types / lists) where present.
import { isLocked } from "../device/applock";
import { library } from "../device/device";
import { shapeOf, type UtopiaPackage } from "./package";
import { TYPES, typeOfList } from "../blocks/types";
import { link } from "../../src/brand";
import { nearby } from "../ai/embed";
import MiniSearch from "minisearch";
import { isGameApp } from "../../src/games/entry";
import { startData } from "./demoData";

// The same non-data lists the home screen skips (ui state, drafts), never a shared mount or private key.
const SKIP = ["view", "ui", "draft", "stats", "$apps", "$me", "$model"];
const TEXT = /^(title|name|text|note|body|label|what|content|caption|description|summary)$/i;
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** "dueDate" / "due_date" → "Due date". */
const prettify = (f: string) => f.replace(/[_-]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim().replace(/^./, (c) => c.toUpperCase());

type FieldVal = { label: string; value: string };
export type IndexItem = {
  appId: string; appName: string; icon?: string; color?: string;
  key: string; // the list it lives in
  type?: string; typeLabel?: string; // its list's shared type (task, event, …), if any
  id: string; title: string; fields: FieldVal[];
  hay: string; // folded searchable text (title + field values)
  url: string; // deep link: utopia://app/<id>?item=<itemId>
};

export const itemUrl = (app: string, id: string) => link(`app/${encodeURIComponent(app)}?item=${encodeURIComponent(id)}`);

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Every list item of one app as index entries. */
export function indexApp(app: UtopiaPackage, data: Record<string, unknown> = library.data(app.utopia.id) ?? startData(app)): IndexItem[] {
  const out: IndexItem[] = [];
  for (const [key, raw] of Object.entries(data)) {
    if (!Array.isArray(raw) || SKIP.includes(key) || key.startsWith("$")) continue;
    const shape = shapeOf(app, key), type = typeOfList(app, key), typeLabel = type ? TYPES[type]?.label : undefined;
    const order = shape ? Object.keys(shape) : []; // a shared type / `lists` gives a stable field order; undeclared lists keep their own
    const rank = (f: string) => { const i = order.indexOf(f); return i < 0 ? order.length : i; };
    raw.forEach((item, i) => {
      if (!isObj(item)) return;
      const entries = Object.entries(item).filter(([f, v]) => f !== "id" && !f.startsWith("$") && (typeof v === "string" || typeof v === "number")).sort((a, b) => rank(a[0]) - rank(b[0]));
      const strs = entries.filter((e): e is [string, string] => typeof e[1] === "string" && !!e[1].trim());
      if (!strs.length && !entries.length) return;
      // title: a text-ish field, else the first non-date string, else the type/list name (numbers stay as fields)
      const titleEntry = strs.find(([f]) => TEXT.test(f)) ?? strs.find(([, v]) => !/^\d{4}-\d{2}-\d{2}/.test(v)) ?? strs[0];
      const title = String(titleEntry?.[1] ?? "").trim() || `${typeLabel ?? prettify(key)} item`;
      const fields = entries.filter(([f]) => f !== titleEntry?.[0]).map(([f, v]) => ({ label: prettify(f), value: String(v) }));
      const id = typeof item.id === "string" || typeof item.id === "number" ? String(item.id) : `${key}:${i}`;
      out.push({ appId: app.utopia.id, appName: app.name, icon: app.utopia.icon, color: app.utopia.color, key, type, typeLabel, id, title, fields, hay: fold([title, ...fields.map((x) => x.value)].join("  ")), url: itemUrl(app.utopia.id, id) });
    });
  }
  return out;
}

/** The whole index: every list item of every app you allowed, in library order. A locked app is never in it, open or not (nor in the OS's search). */
export function buildIndex(apps: UtopiaPackage[] = library.all()): IndexItem[] {
  return apps.filter((a) => library.granted(a.utopia.id) && !isLocked(a.utopia.id) && !isGameApp(a.utopia.id)).flatMap((a) => indexApp(a));
}

// One MiniSearch per index array (the index is rebuilt per request, so the cache is keyed on the array, not the app list).
const fuzzyCache = new WeakMap<IndexItem[], MiniSearch<IndexItem & { _i: number }>>();
const fuzzyFor = (index: IndexItem[]) => {
  let ms = fuzzyCache.get(index);
  if (!ms) {
    ms = new MiniSearch<IndexItem & { _i: number }>({ fields: ["title", "hay"], storeFields: ["_i"], idField: "_i", processTerm: (t) => fold(t) });
    ms.addAll(index.map((it, _i) => ({ ...it, _i })));
    fuzzyCache.set(index, ms);
  }
  return ms;
};

/** Index entries matching `q`, best first: a title-prefix beats a title match beats a body match, then typo-tolerant
 *  and partial-word hits (MiniSearch). Every exact substring hit is kept. Capped at `max`. */
export function searchIndex(index: IndexItem[], q: string, max = 100): IndexItem[] {
  const needle = fold(q.trim());
  if (!needle) return [];
  const scored: { it: IndexItem; s: number }[] = [], seen = new Set<IndexItem>();
  for (const it of index) {
    const ti = fold(it.title).indexOf(needle), hi = ti >= 0 ? ti : it.hay.indexOf(needle);
    if (hi < 0) continue;
    scored.push({ it, s: ti === 0 ? 3 : ti > 0 ? 2 : 1 });
    seen.add(it);
  }
  // fuzzy extras rank below every exact hit; within them, MiniSearch's own score decides
  for (const h of fuzzyFor(index).search(needle, { prefix: true, fuzzy: 0.2 })) {
    const it = index[h._i];
    if (!seen.has(it)) { seen.add(it); scored.push({ it, s: 0.5 * (h.score / (h.score + 1)) }); }
  }
  return scored.sort((a, b) => b.s - a.s).slice(0, max).map((x) => x.it);
}

export type Group = { app: UtopiaPackage; items: IndexItem[] };
/** Hits grouped by their app, apps in the order they first appear in the hits. */
export function groupByApp(hits: IndexItem[], apps: UtopiaPackage[]): Group[] {
  const byId = new Map(apps.map((a) => [a.utopia.id, a])), order: string[] = [], map = new Map<string, IndexItem[]>();
  for (const h of hits) {
    if (!map.has(h.appId)) { map.set(h.appId, []); order.push(h.appId); }
    map.get(h.appId)!.push(h);
  }
  return order.flatMap((id) => { const a = byId.get(id); return a ? [{ app: a, items: map.get(id)! }] : []; });
}

// --- the OS offer: a plain payload the native boundary (src/shell/osSearch.ts) hands to Core Spotlight / AppSearch ---
export type OSItem = { id: string; app: string; appName: string; title: string; subtitle: string; url: string; keywords: string[] };
/** The index as flat OS-searchable items. Pure, so it's unit-tested without any native module. */
export function osItems(index: IndexItem[]): OSItem[] {
  return index.map((it) => ({
    id: `${it.appId}/${it.id}`, app: it.appId, appName: it.appName, title: it.title,
    subtitle: [it.typeLabel ?? it.appName, it.fields[0]?.value].filter(Boolean).join(" · "),
    url: it.url, keywords: [it.appName, it.typeLabel, it.key].filter((x): x is string => !!x),
  }));
}

// --- ranking anything by words: the assistant's tool search (agent.ts) over the action registry ---
const STOP = new Set(["the", "and", "for", "you", "your", "with", "from", "this", "that", "what", "please", "can", "into", "app", "apps", "utopia"]);
/** The query's words, folded, short and common ones dropped; each cut to its first five letters so "syncing" finds "sync". */
const words = (q: string) => fold(q).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.slice(0, 5));
/** `all` ranked by how many of the query's words their text holds, best first (ties keep their order); those with none are dropped. */
export function rank<T>(all: T[], q: string, text: (t: T) => string, max = 10): T[] {
  const w = words(q);
  return all.map((t, i) => { const hay = fold(text(t)); return { t, i, s: w.filter((x) => hay.includes(x)).length }; })
    .filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, max).map((x) => x.t);
}

/** The words index of one list of apps, built once per array: the one box asks on every keystroke, and building it over a thousand catalog apps each time cost hundreds of ms a key. */
const appIndex = new WeakMap<UtopiaPackage[], MiniSearch<{ i: number; name: string; text: string }>>();
const appsFor = (apps: UtopiaPackage[]) => {
  let ms = appIndex.get(apps);
  if (!ms) {
    ms = new MiniSearch({ fields: ["name", "text"], idField: "i", processTerm: (t) => fold(t), searchOptions: { prefix: true, fuzzy: 0.2, boost: { name: 2 } } });
    ms.addAll(apps.map((a, i) => ({ i, name: a.name, text: [a.description, a.utopia.about?.purpose, a.utopia.about?.doneWhen, a.utopia.category].filter(Boolean).join(" ") })));
    appIndex.set(apps, ms);
  }
  return ms;
};

/** Apps found by what they say about themselves: name, description, purpose, "done when", category (so "reimbursements" finds the expense app). Partial words and small typos too; best first. */
export function searchApps(apps: UtopiaPackage[], q: string, max = 8): UtopiaPackage[] {
  if (!q.trim()) return [];
  const hits = appsFor(apps).search(q).slice(0, max).map((r) => apps[r.id as number]);
  return [...new Set([...hits, ...nearby(q, apps, (a) => `${a.name}. ${a.description ?? ""}`, max)])].slice(0, max); // by meaning too, once the embed tool is there
}
