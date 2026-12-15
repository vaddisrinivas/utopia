import type { Listing } from "./device";
export { STARTERS } from "./starters";
import { extraMirrors, fetchFirst } from "../sync/mirrors";
import { toolApps } from "../ai/toolhost";
import { catalogDenied } from "../ai/toolload";

/** The web build serves the catalog as static files (public/catalog, made by `npm run catalog`); apps download on Get. The games index sits beside it (public/catalog-games, the `games` branch). */
const BASE = process.env.EXPO_BASE_URL ?? ""; // GitHub Pages serves under /<repo>
let list: Promise<Listing[]> | undefined;
const index = (dir: string) =>
  fetchFirst([BASE, ...extraMirrors()], `/${dir}/index.json`) // the home site, then mirrors
    .then(({ res, base }) => res.json().then((j: { apps: Listing[] }) => j.apps.map((p) => ({ ...p, url: `${base}/${dir}/${p.url}` }))))
    .catch(() => [] as Listing[]); // a games branch not published yet is an empty list
export const catalog = () =>
  (list ??= Promise.all([index("catalog"), index("catalog-games")]).then((l) => l.flat())
    .then(async (l) => { const off = await catalogDenied(); return [...l, ...toolApps()].filter((p) => !off.has(p.utopia.id)); })); // plus one app per built-in tool; minus any the publisher switched off
