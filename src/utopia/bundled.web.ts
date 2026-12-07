import type { Listing } from "./device";
export { STARTERS } from "./starters";
import { toolApps } from "./tools/app";

/** The web build serves the catalog as static files (public/catalog, made by `npm run catalog`); apps download on Get. */
const BASE = process.env.EXPO_BASE_URL ?? ""; // GitHub Pages serves under /<repo>
let list: Promise<Listing[]> | undefined;
export const catalog = () =>
  (list ??= fetch(`${BASE}/catalog/index.json`)
    .then((r) => r.json())
    .then((j: { apps: Listing[] }) => j.apps.map((p) => ({ ...p, url: `${BASE}/catalog/${p.url}` })))
    .catch(() => [] as Listing[])
    .then((l) => [...l, ...toolApps()])); // plus one app per built-in tool
