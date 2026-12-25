// What a watch or a car shows of your apps (docs/guide/devices.md): today's open items from every app a voice can reach (it only reads,
// like Home's widgets), and the numbers and screen-free actions of the apps you pinned (else of those with something today). Plain JSON
// the shell hands to modules/utopia-voice when it changes; the watch (Wear OS tile, complication, list), Android Auto and CarPlay only draw it and send back a VoiceAsk (check, run, say).
// For cars (ADR 0035, docs/guide/cars.md) it also lists audio any app holds (`media`: Android Auto's media browser), saved places (`places`: its point-of-interest screen)
// and the inbox (`messages`: read aloud as messaging notifications, answered by voice).
import { day, installed, lists, onlySamples, widget } from "./home";
import { isDemo } from "@utopia/runtime/demoData";
import { library } from "./device";
import { ownOnly } from "@utopia/net/manage";
import { heldBy, mayOpen } from "@utopia/net/rules"; // locked as lost or being erased: a car or watch is shown nothing
import { BRAND } from "@utopia/util/brand";
import { risky } from "@utopia/runtime/registry";
import { voiceIndex } from "./voice";
import { nodesOf } from "./nodes";
import { dataFor } from "./widgets";

type GlanceItem = { key: string; app: string; icon: string; text: string; late?: true };
/**
 * The glance view: one small spec subset every watch draws (SwiftUI, Compose, Wear tiles, complications; UTOPIA.md Phase 4 "Glance"). Five node kinds,
 * built here from an app's own data, so every app has one with no extra work: its name, a ring for the first number with a progress, its numbers, a short
 * list of what is open and its screen-free actions. A button runs `action` in `app` through the action engine, as a voice ask from the watch or the car
 * (a car draws the same nodes as Car App Library and CarPlay templates, with its list and action counts cut to what a driver may see).
 * A wrist does more than read, so four more kinds ride along (a car skips them): `list.keys` makes each open item a check row; `chart` is the app's
 * first number series; `map` its first saved place; and an action that takes one value is a `stepper` (the Digital Crown or rotary bezel, when that
 * field holds numbers in the app's own rows) or an `input` (dictation, Scribble or the keyboard). Both send their value as the ask's `text`.
 */
type GlanceNode =
  | { t: "text"; text: string }
  | { t: "stat"; label: string; value: string }
  | { t: "ring"; pct: number; label: string }
  | { t: "list"; items: string[]; keys?: string[] }
  | { t: "chart"; label: string; points: number[] }
  | { t: "map"; name: string; lat: number; lon: number }
  | { t: "stepper"; label: string; value: number; step: number; app: string; action: string }
  | { t: "input"; label: string; app: string; action: string }
  | { t: "button"; label: string; app: string; action: string; risky?: true };
type GlanceApp = { id: string; name: string; icon: string; stats: { label: string; value: string }[]; actions: { id: string; name: string }[]; view: GlanceNode[] };
/** The one number the tile and the complication show: the first pinned app's first number, else how many are open today. */
type GlanceStat = { label: string; value: string; pct?: number };
type GlanceMedia = { key: string; app: string; title: string; url: string };
type GlancePlace = { key: string; app: string; name: string; lat: number; lon: number };
type GlanceMessage = { id: string; app: string; from: string; title: string; text: string };
export type Glance = { v: 1; at: number; stat: GlanceStat; items: GlanceItem[]; apps: GlanceApp[]; media: GlanceMedia[]; places: GlancePlace[]; messages: GlanceMessage[] };

const DATE = /^\d{4}-\d{2}-\d{2}/;

/** An open item for today: dated today or before and not done, or in a to-do list (it has `done: false`). */
function due(item: Record<string, unknown>, today: string): { text: string; late?: true } | undefined {
  if (!item || typeof item !== "object" || item.done === true) return;
  const vals = Object.entries(item).filter(([f]) => f !== "id" && f !== "at").map(([, v]) => v);
  const date = vals.find((v): v is string => typeof v === "string" && DATE.test(v))?.slice(0, 10);
  const named = [item.title, item.name, item.text, item.body].find((v): v is string => typeof v === "string" && !!v.trim());
  const text = named ?? vals.find((v): v is string => typeof v === "string" && !!v.trim() && !DATE.test(v));
  if (!text || (date ? date > today : item.done !== false)) return;
  return date && date < today ? { text, late: true } : { text };
}

const AUDIO = /^https?:\/\/\S+\.(mp3|m4a|aac|wav|ogg|opus|flac)(\?\S*)?$/i; // the kit's audio kinds (renderer/kit.tsx)
const nameOf = (r: Record<string, unknown>) => [r.title, r.name, r.text].find((v): v is string => typeof v === "string" && !!v.trim());

/** Audio links and saved places in an app's lists: found by what the rows hold, so any app with audio or a `place` list is in the car. */
function found(p: { utopia: { id: string } }, rows: [string, Record<string, unknown>[]][], media: GlanceMedia[], places: GlancePlace[]) {
  for (const [list, rs] of rows)
    for (const r of rs) {
      const key = `${list}/${String(r.id)}`, app = p.utopia.id, name = nameOf(r), url = Object.values(r).find((v): v is string => typeof v === "string" && AUDIO.test(v));
      const lon = r.lon ?? r.lng;
      if (url && r.id !== undefined) media.push({ key, app, title: name ?? url, url });
      if (typeof r.lat === "number" && typeof lon === "number" && name && r.id !== undefined) places.push({ key, app, name, lat: r.lat, lon });
    }
}

import { clamp01 as clamp } from "@utopia/util/math";
const series = (rows: Record<string, unknown>[], f: string) => rows.map((r) => r[f]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
const SKIP = new Set(["id", "at", "lat", "lon", "lng"]);
/** What a wrist can use beyond reading, from the app's own rows: its first number series as a chart, and each one-value action as a stepper (the field holds numbers) or a text box. */
function more(app: string, rows: [string, Record<string, unknown>[]][], takes: { id: string; name: string; args: string[] }[], places: GlancePlace[]) {
  const all = rows.flatMap(([, rs]) => rs), fields = new Set(all.flatMap((r) => Object.keys(r)));
  const chart = rows.flatMap(([list, rs]) => [...new Set(rs.flatMap((r) => Object.keys(r)))].filter((f) => !SKIP.has(f) && series(rs, f).length >= 3).map((f) => ({ list, f, rs }))).slice(0, 1)
    .map(({ list, f, rs }): GlanceNode => ({ t: "chart", label: `${list} · ${f}`, points: series(rs, f).slice(-8) }));
  const map = places.slice(0, 1).map((p): GlanceNode => ({ t: "map", name: p.name, lat: p.lat, lon: p.lon }));
  const input = takes.filter((a) => a.args.length === 1).slice(0, 2).map((a): GlanceNode => {
    const nums = fields.has(a.args[0]) ? series(all, a.args[0]) : [];
    return nums.length ? { t: "stepper", label: a.name, value: nums[nums.length - 1], step: 1, app, action: a.id } : { t: "input", label: a.name, app, action: a.id };
  });
  return { chart, map, input };
}
/** An app's glance view from its numbers, its open items and its actions. */
function view(name: string, stats: { label: string; value: string; pct?: number }[], open: { text: string; key: string }[], actions: { id: string; name: string }[], app: string, extra: ReturnType<typeof more>): GlanceNode[] {
  const ring = stats.find((s) => typeof s.pct === "number" && Number.isFinite(s.pct));
  return [
    { t: "text", text: name },
    ...(ring ? [{ t: "ring" as const, pct: clamp(ring.pct!), label: ring.label }] : []),
    ...stats.slice(0, 3).map((s) => ({ t: "stat" as const, label: s.label, value: s.value })),
    ...extra.chart,
    ...(open.length ? [{ t: "list" as const, items: open.slice(0, 3).map((o) => o.text), keys: open.slice(0, 3).map((o) => o.key) }] : []),
    ...extra.map, ...extra.input,
    ...actions.slice(0, 3).map((a) => ({ t: "button" as const, label: a.name, app, action: a.id, ...(risky(a.id) && { risky: true as const }) })), // a car holds a risky one for the phone (ADR 0035)
  ];
}

/** An app's lists as the watch and the car see them: the person's own rows, never sample rows (ADR 0077). */
const own = (p: Parameters<typeof lists>[0]) => lists(p).map(([k, rows]): [string, Record<string, unknown>[]] => [k, rows.filter((r) => !isDemo(r))]);

const shownApps = (mine?: boolean) => (heldBy() ? [] : mine ? ownOnly(installed(), (p) => p.utopia.id) : installed()); // a held device shows nothing outside either

const messagesFor = (all: ReturnType<typeof installed>, mine?: boolean) => {
  const inbox = heldBy() ? [] : library.inbox();
  return (mine ? ownOnly(inbox, (n) => n.app) : inbox).filter((n) => !n.info && (mayOpen(n.app) || !installed().some((p) => p.utopia.id === n.app))).slice(0, 5).map((n) => ({ id: String(n.at), app: n.app, from: all.find((p) => p.utopia.id === n.app)?.name ?? BRAND.name, title: n.title, text: n.body ?? n.title }));
};

/** `mine`: for the person's watch, which keeps it: without a managed workspace's apps and what the inbox says of them. */
export function glance(max = 20, mine = false): Glance {
  const reach = new Map(voiceIndex().apps.map((a) => [a.id, a])), all = shownApps(mine).filter((p) => reach.has(p.utopia.id));
  const pinned = library.pinned().flatMap((id) => all.filter((p) => p.utopia.id === id));
  const today = day(0), items: GlanceItem[] = [], media: GlanceMedia[] = [], places: GlancePlace[] = [];
  for (const p of all) {
    found(p, own(p), media, places);
    for (const [list, rows] of own(p))
      for (const r of rows) {
        const d = due(r, today);
        if (d && r.id !== undefined) items.push({ key: `${list}/${String(r.id)}`, app: p.utopia.id, icon: p.utopia.icon ?? "", ...d });
      }
  }
  items.sort((a, b) => Number(!!b.late) - Number(!!a.late));
  const shown = (pinned.length ? pinned : all.filter((p) => items.some((i) => i.app === p.utopia.id))).slice(0, 8).map((p) => {
    const raw = widget(p)?.stats ?? [], acts = reach.get(p.utopia.id)!.actions.filter((a) => !a.args.length).slice(0, 4).map(({ id, name }) => ({ id, name }));
    return {
      id: p.utopia.id, name: p.name, icon: p.utopia.icon ?? "",
      stats: raw.map(({ label, value }) => ({ label, value })), actions: acts,
      view: p.utopia.widgets?.[0] && !onlySamples(p) ? [{ t: "text" as const, text: p.name }, ...nodesOf(p.utopia.widgets[0], dataFor(p.utopia.widgets[0], p))] : view(p.name, raw, items.filter((i) => i.app === p.utopia.id), acts, p.utopia.id, more(p.utopia.id, own(p), reach.get(p.utopia.id)!.actions.filter((a) => a.args.length === 1), places.filter((x) => x.app === p.utopia.id))),
    };
  });
  const first = (pinned.length ? widget(pinned[0])?.stats[0] : undefined) ?? undefined;
  return {
    v: 1, at: Date.now(),
    stat: first ? { label: first.label, value: first.value, ...(typeof first.pct === "number" && { pct: clamp(first.pct) }) } : { label: "today", value: String(items.length) },
    media: media.slice(0, max), places: places.slice(0, max), messages: messagesFor(all, mine),
    items: items.slice(0, max),
    apps: shown,
  };
}
