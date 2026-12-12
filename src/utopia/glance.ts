// What a watch or a car shows of your apps (docs/guide/devices.md): today's open items from every app a voice can reach (it only reads,
// like Home's widgets), and the numbers and screen-free actions of the apps you pinned (else of those with something today). Plain JSON
// the shell hands to modules/utopia-voice when it changes; the watch (Wear OS tile, complication, list), Android Auto and CarPlay only draw it and send back a VoiceAsk (check, run, say).
// For cars (ADR 0035, docs/guide/cars.md) it also lists audio any app holds (`media`: Android Auto's media browser), saved places (`places`: its point-of-interest screen)
// and the inbox (`messages`: read aloud as messaging notifications, answered by voice).
import { day, installed, lists, widget } from "./home";
import { library } from "./device";
import { BRAND } from "../brand";
import { voiceIndex } from "./voice";

type GlanceItem = { key: string; app: string; icon: string; text: string; late?: true };
type GlanceApp = { id: string; name: string; icon: string; stats: { label: string; value: string }[]; actions: { id: string; name: string }[] };
type GlanceMedia = { key: string; app: string; title: string; url: string };
type GlancePlace = { key: string; app: string; name: string; lat: number; lon: number };
type GlanceMessage = { id: string; app: string; from: string; title: string; text: string };
export type Glance = { v: 1; at: number; items: GlanceItem[]; apps: GlanceApp[]; media: GlanceMedia[]; places: GlancePlace[]; messages: GlanceMessage[] };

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

export function glance(max = 20): Glance {
  const reach = new Map(voiceIndex().apps.map((a) => [a.id, a])), all = installed().filter((p) => reach.has(p.utopia.id));
  const pinned = library.pinned().flatMap((id) => all.filter((p) => p.utopia.id === id));
  const today = day(0), items: GlanceItem[] = [], media: GlanceMedia[] = [], places: GlancePlace[] = [];
  for (const p of all) {
    found(p, lists(p), media, places);
    for (const [list, rows] of lists(p))
      for (const r of rows) {
        const d = due(r, today);
        if (d && r.id !== undefined) items.push({ key: `${list}/${String(r.id)}`, app: p.utopia.id, icon: p.utopia.icon ?? "", ...d });
      }
  }
  const messages = library.inbox().filter((n) => !n.info).slice(0, 5).map((n) => ({ id: String(n.at), app: n.app, from: all.find((p) => p.utopia.id === n.app)?.name ?? BRAND.name, title: n.title, text: n.body ?? n.title }));
  return {
    v: 1, at: Date.now(),
    media: media.slice(0, max), places: places.slice(0, max), messages,
    items: items.sort((a, b) => Number(!!b.late) - Number(!!a.late)).slice(0, max),
    apps: (pinned.length ? pinned : all.filter((p) => items.some((i) => i.app === p.utopia.id))).slice(0, 8).map((p) => ({
      id: p.utopia.id, name: p.name, icon: p.utopia.icon ?? "",
      stats: (widget(p)?.stats ?? []).map(({ label, value }) => ({ label, value })),
      actions: reach.get(p.utopia.id)!.actions.filter((a) => !a.args.length).slice(0, 4).map(({ id, name }) => ({ id, name })),
    })),
  };
}
