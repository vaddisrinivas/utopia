import type { Listing } from "./package";
export { loadStarters, startersNow } from "@utopia/runtime/startersLoad";
import { extraMirrors, fetchFirst } from "@utopia/runtime/mirrors";
import { toolApps } from "@utopia/runtime/toolhost";
import { catalogDenied } from "@utopia/runtime/toolload";

/** The web build serves the catalog as static files (public/catalog, made by `npm run catalog`); apps download on Get. The games index sits beside it (public/catalog-games, the `games` branch). */
const BASE = process.env.EXPO_BASE_URL ?? ""; // GitHub Pages serves under /<repo>
let list: Promise<Listing[]> | undefined;
const index = (dir: string) =>
  fetchFirst([BASE, ...extraMirrors()], `/${dir}/index.json`, undefined, true) // the home site, then mirrors; revalidated: Pages caches 10 min, and an index older than the app file it lists fails the rev check (ADR 0075)
    .then(({ res, base }) => res.json().then((j: { apps: Listing[] }) => j.apps.map((p) => ({ ...p, url: `${base}/${dir}/${p.url}` }))))
    .catch(() => [] as Listing[]); // a games branch not published yet is an empty list
const fetched = () =>
  (list ??= Promise.all([index("catalog"), index("catalog-games")]).then(([apps, games]) => {
      if (!apps.length) list = undefined; // the site's index never is empty: the fetch failed (offline), so the next ask tries again
      return [...apps, ...games];
    }));
/** Plus one app per built-in tool, read on each call (their chunk may register after the index arrived); minus any the publisher switched off. */
export const catalog = async (): Promise<Listing[]> => { const l = await fetched(), off = await catalogDenied(); return [...l, ...toolApps()].filter((p) => !off.has(p.utopia.id)); };
/** The web build bundles no presets (bundled.ts reads them with require.context): an empty map, so Create and Ways rank the same on web without a guard (ADR 0064: a missing export froze the screen). */
export const PRESET_BASE: Record<string, string> = {};
/** A retired app (apps/retired, RT) is published beside the others but not listed: its file is where a listed app's would be, so an installed copy can be fetched again. */
export const retiredApp = (id: string): Listing | undefined => (/^[a-z0-9-]+$/.test(id) ? ({ name: id, description: "", utopia: { v: 1, id }, url: `${BASE}/catalog/apps/${id}.utopia.json` } as unknown as Listing) : undefined);
