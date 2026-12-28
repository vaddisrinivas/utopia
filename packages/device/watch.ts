// What a watch sends the phone, and what the phone tells the watch (docs/decisions/0033-watch-companions.md). The wire format is
// ADR 0032's: one JSON object under 4 KB with `v: 1` and a type `t`. The
// watch apps (targets/watch, plugins/wear) and the native module (modules/utopia-watch) only carry this text; it is read here.
import { tryParse } from "@utopia/util/json";

const MAX = 4096;

/** Phone to watch: the glance (packages/device/glance.ts) cut to what a watch draws: the one number, today's items and each app's view. Under what WatchConnectivity and the Data Layer carry. */
export const watchGlance = (g: { at: number; stat: unknown; items: unknown[]; apps: { id: string; name: string; icon: string; view: unknown }[] }) =>
  JSON.stringify({ v: 1, t: "glance", at: g.at, stat: g.stat, items: g.items.slice(0, 8), apps: g.apps.slice(0, 6).map(({ id, name, icon, view }) => ({ id, name, icon, view })) });
/** Phone to watch: what an ask came to (`id` as the watch sent it), shown as a line of text. */
export const watchDone = (id: string, text: string) => JSON.stringify({ v: 1, t: "done", id, text: text.slice(0, 200) });

/** What a watch may ask of the phone: run an app's action, check an item off, or send what was said. Anything else, and every field's length, is bounded here. */
export type WatchAsk = { id: string; do: "run" | "check" | "say"; app?: string; action?: string; item?: string; text?: string };
const str = (v: unknown, n = 200) => (typeof v === "string" && v.length <= n ? v : undefined);
/** A watch's ask as a request, or null. Watch asks that were queued while the phone was away arrive late and are read the same way. */
export function decodeAsk(raw: string): WatchAsk | null {
  if (typeof raw !== "string" || raw.length > MAX) return null;
  let m: Record<string, unknown>;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!m || typeof m !== "object" || m.v !== 1 || m.t !== "ask" || !["run", "check", "say"].includes(m.do as string)) return null;
  const a: WatchAsk = { id: str(m.id, 40) ?? "", do: m.do as WatchAsk["do"], app: str(m.app), action: str(m.action), item: str(m.item), text: str(m.text, 500) };
  return (a.do === "run" ? a.app && a.action : a.do === "check" ? a.app && a.item : a.text) ? a : null;
}

/** The ids of asks already taken, in `store` so they outlive a restart: true when this one came before, else it is noted. */
export function askSeen(store: { get(k: string): string | null; set(k: string, v: string): void }, keep = 200) {
  return (id: string) => {
    if (!id) return false;
    let ids: string[] = [];
    ids = tryParse(store.get("utopia:watchAsks"), ids); // unreadable: start over
    if (ids.includes(id)) return true;
    store.set("utopia:watchAsks", JSON.stringify([...ids, id].slice(-keep)));
    return false;
  };
}

/** A watch resends an ask until it hears back, and sends it by the link and the mailbox: each id is answered once (D1: an ask that runs an action must not change records twice). The repeat answers with no text. */
export function once(answer: (a: WatchAsk) => Promise<string>, seen: (id: string) => boolean = askSeen(memory())): (a: WatchAsk) => Promise<string> {
  return async (a) => (seen(a.id) ? "" : answer(a));
}
const memory = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v) }; };
