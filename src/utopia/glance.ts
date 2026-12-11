// What a watch or a car shows of your apps (docs/guide/devices.md): today's open items from every app a voice can reach (it only reads,
// like Home's widgets), and the numbers and screen-free actions of the apps you pinned (else of those with something today). Plain JSON
// the shell hands to modules/utopia-voice when it changes; the watch (Wear OS tile, complication, list) and Android Auto only draw it and send back a VoiceAsk (check, run, say).
import { day, installed, lists, widget } from "./home";
import { library } from "./device";
import { voiceIndex } from "./voice";

type GlanceItem = { key: string; app: string; icon: string; text: string; late?: true };
type GlanceApp = { id: string; name: string; icon: string; stats: { label: string; value: string }[]; actions: { id: string; name: string }[] };
export type Glance = { v: 1; at: number; items: GlanceItem[]; apps: GlanceApp[] };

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

export function glance(max = 20): Glance {
  const reach = new Map(voiceIndex().apps.map((a) => [a.id, a])), all = installed().filter((p) => reach.has(p.utopia.id));
  const pinned = library.pinned().flatMap((id) => all.filter((p) => p.utopia.id === id));
  const today = day(0), items: GlanceItem[] = [];
  for (const p of all)
    for (const [list, rows] of lists(p))
      for (const r of rows) {
        const d = due(r, today);
        if (d && r.id !== undefined) items.push({ key: `${list}/${String(r.id)}`, app: p.utopia.id, icon: p.utopia.icon ?? "", ...d });
      }
  return {
    v: 1, at: Date.now(),
    items: items.sort((a, b) => Number(!!b.late) - Number(!!a.late)).slice(0, max),
    apps: (pinned.length ? pinned : all.filter((p) => items.some((i) => i.app === p.utopia.id))).slice(0, 8).map((p) => ({
      id: p.utopia.id, name: p.name, icon: p.utopia.icon ?? "",
      stats: (widget(p)?.stats ?? []).map(({ label, value }) => ({ label, value })),
      actions: reach.get(p.utopia.id)!.actions.filter((a) => !a.args.length).slice(0, 4).map(({ id, name }) => ({ id, name })),
    })),
  };
}
