// Folders as the homes and the sidebar show them (the sidebar is navbar.utopia.json): yours (home.ts), then Tools, worked out from the built-in tools you have.
// Tools is never stored, so it doesn't sync as a folder: each device groups its own tools, and filing one in your own folder takes it out.
import { t as tr } from "./strings";
import type { HomeFolder } from "../../packages/sync/folder";
import { library } from "../../packages/device/device";
import { folders, installed, opened } from "../../packages/device/home";
import type { UtopiaPackage } from "../../packages/runtime/package";
import { toolGroup as hostGroup } from "../../packages/ai/toolhost";

/** The Tools folder's id: a stored folder's id is hex (newId), so it can't be one. */
export const TOOLS_ID = ":tools";
/** A built-in tool app's group as a heading ("Text", "PDF"), else undefined. */
export const toolGroup = (id: string) => (id.startsWith("tool-") ? hostGroup(id) : undefined);

/** A folder with its installed apps. */
export type Shelf = HomeFolder & { list: UtopiaPackage[] };
/** Your folders (installed apps, in their order), then Tools (built-in tools you haven't filed, by group, then name); `loose` is the rest, in the order given. */
export function shelve(apps: UtopiaPackage[]): { shelves: Shelf[]; loose: UtopiaPackage[] } {
  const byId = new Map(apps.map((a) => [a.utopia.id, a])), g = (a: UtopiaPackage) => toolGroup(a.utopia.id) ?? "";
  const shelves: Shelf[] = folders().map((f) => { const list = f.apps.flatMap((id) => byId.get(id) ?? []); return { ...f, apps: list.map((a) => a.utopia.id), list }; });
  const filed = new Set(shelves.flatMap((f) => f.apps));
  const tools = apps.filter((a) => !filed.has(a.utopia.id) && g(a)).sort((a, b) => g(a).localeCompare(g(b)) || a.name.localeCompare(b.name));
  if (tools.length) shelves.push({ id: TOOLS_ID, name: tr("launch.tools"), apps: tools.map((a) => a.utopia.id), list: tools });
  return { shelves, loose: apps.filter((a) => !filed.has(a.utopia.id) && !g(a)) };
}

/** Installed apps as the sidebar ranks them: pinned first, then most used. */
export function ranked(): UtopiaPackage[] {
  const use = library.usage(), pins = library.pinned(), score = (id: string) => (pins.includes(id) ? 1e9 : 0) + (use[id]?.n ?? 0);
  return installed().sort((a, b) => score(b.utopia.id) - score(a.utopia.id));
}
/** App ids in the order the sidebar shows them: loose apps, then each folder's. Apps in a closed folder aren't shown, so they're left out. */
export function railIds(): string[] {
  const { shelves, loose } = shelve(ranked()), open = opened();
  return [...loose, ...shelves.filter((f) => open.includes(f.id)).flatMap((f) => f.list)].map((a) => a.utopia.id);
}
