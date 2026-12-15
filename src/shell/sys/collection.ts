// The installed apps as a collection (shared capability `library`): rows with size and last use for lists, and the ops that change several apps at once.
// Settings › Apps and an app's own settings use it; removing and clearing keep an Undo in the toast (undo.ts).
import { toast } from "../../renderer/ui";
import { isGameApp } from "../../games/entry";
import { openedAt } from "../../../packages/runtime/appsettings";
import { library } from "../../../packages/device/device";
import { people } from "../../../packages/sync/shared";
import { ops, provide } from "../capabilities";
import { nm, w } from "../strings/localize";
import { removeMany, resetMany } from "../undo";
import { tile } from "./kit";

const DAY = 86_400_000;
let room: number | null = null; // what this browser allows, if it says
/** A size in the unit it reads best in. */
const bytesText = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.ceil(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const sizeOf = (id: string) => JSON.stringify(library.get(id) ?? {}).length + JSON.stringify(library.data(id) ?? {}).length;
const usedText = (at: number) => {
  if (!at) return w("Not opened here yet");
  const d = Math.floor((Date.now() - at) / DAY);
  return d <= 0 ? w("Opened today") : d === 1 ? w("Opened yesterday") : w("Opened {n} days ago", { n: d });
};

provide("library", "Every installed app as a row (id, name, icon tile, size, shared, last opened, `system` for hidden game-save apps) and the totals", () => {
  const all = library.all(), rows = all.map((a) => {
    const id = a.utopia.id, size = sizeOf(id), at = openedAt(id), p = people(library.sharedBase(id), library.shareOf(id)), name = nm(a);
    return { id, name, ...tile(a), size, at, system: isGameApp(id), label: `${name} · ${bytesText(size)}`, value: id, sub: [bytesText(size), p.on ? w("shared with {n}", { n: p.count }) : "", usedText(at)].filter(Boolean).join(" · ") };
  });
  const total = rows.reduce((n, r) => n + r.size, 0);
  return { rows, count: rows.length, head: w("Apps use {size}", { size: bytesText(total) }), about: room ? w("of {room} this browser allows, across {n} apps", { room: bytesText(room), n: rows.length }) : w("across {n} apps", { n: rows.length }) };
}, { warm: async () => { room = (await (globalThis as { navigator?: { storage?: { estimate?: () => Promise<{ quota?: number }> } } }).navigator?.storage?.estimate?.().catch(() => undefined))?.quota ?? null; } });

const ids = (a: Record<string, unknown>) => (Array.isArray(a.ids) ? a.ids.map(String) : []).filter((id) => library.get(id));
ops("library", {
  removeMany: ["Remove apps (with their data); the toast's Undo brings them back", "ids:array", (a) => {
    const list = ids(a);
    toast(list.length === 1 ? w("Removed {name}", { name: nm(library.get(list[0])) }) : w("Removed {n} apps", { n: list.length }), removeMany(list));
  }],
  clear: ["Empty apps' data so they start as new; History keeps a copy and the toast's Undo puts it back", "ids:array", (a) => {
    const list = ids(a);
    toast(list.length === 1 ? w("Reset {name}", { name: nm(library.get(list[0])) }) : w("Cleared data of {n} apps", { n: list.length }), resetMany(list));
  }],
});
