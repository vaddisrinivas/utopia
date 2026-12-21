// `utopia.uses` also lists tools ("pdf.merge"; app data is "app/key", with a slash). ADR 0065: an app runs only the tools it lists, through `tool.call`.
// Installing an app fetches just the families of the tools it lists (the signed, offline-kept scripts of packages/runtime/toolload.ts); removing it frees the ones nothing else needs.
import { library } from "@utopia/util/libraryPort";
import { onLibrary } from "@utopia/device/device";
import { checkFamily, dropFamily, familyOf } from "@utopia/runtime/toolload";
import { isToolApp, toolApps, toolInfo } from "@utopia/runtime/toolhost";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { isDataTool } from "./toolData";

/** The tool ids in a `uses` list. */
export const toolIds = (uses: readonly string[] = []) => uses.filter((u) => !String(u).includes("/"));
/** The ones among them that aren't tools (what the checker reports). */
export const unknownTools = (uses: readonly string[] = []) => toolIds(uses).filter((id) => !isDataTool(id) && !toolInfo().some((t) => t.id === id));

/** Why this app may not run this tool (null: it may). A built-in tool app runs its own tool. */
export function mayCall(app: string, tool: string, pkg: UtopiaPackage | null | undefined = library.get(app)): string | null {
  if (!pkg) return `${app} isn't installed.`;
  if (isToolApp(pkg) || toolIds(pkg.utopia.uses).includes(tool)) return null;
  return `${pkg.name} didn't say it uses ${tool}: add it to "uses".`;
}

/** Families every app needs: its listed tools, and a built-in tool app's own. */
export function needed(apps: readonly UtopiaPackage[]): Set<string> {
  const ids = new Set(apps.flatMap((a) => toolIds(a.utopia.uses))), info = toolInfo();
  toolApps().forEach((t, i) => apps.some((a) => a.utopia.id === t.utopia.id) && info[i] && ids.add(info[i].id));
  return new Set([...ids].map(familyOf).filter((f): f is string => !!f));
}

const KEY = "utopia:tools-held";
/** Fetch what the installed apps need (offline: the kept copy), free the families an earlier sync fetched that no app needs now. Quiet when offline. */
export async function syncTools(apps: readonly UtopiaPackage[] = library.all()): Promise<{ held: string[]; freed: string[] }> {
  const want = needed(apps), held: string[] = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "[]"), freed = held.filter((f) => !want.has(f));
  await Promise.all(freed.map(dropFamily));
  const got = (await Promise.all([...want].map((f) => checkFamily(f).then(() => f, () => null)))).filter((f): f is string => !!f);
  const now = [...new Set([...held.filter((f) => want.has(f)), ...got])];
  globalThis.localStorage?.setItem(KEY, JSON.stringify(now));
  return { held: now, freed };
}

let wired = false;
/** Keep tools in step with installs and removals (call once, with the app). */
export const watchTools = () => { if (!wired) wired = true, onLibrary(() => void syncTools().catch(() => undefined)); };
