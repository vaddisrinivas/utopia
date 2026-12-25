// Parts of a map kept for use without a network (natives mapRegionAdd, mapRegions, mapRegionRemove; the Map component's `region`): the picture tiles of a server the app names, fetched through the app's
// own gate. openstreetmap.org's tile servers don't allow this, so they are refused. Each app's regions are its own.
import { UserError } from "@utopia/util/say";
import { isWeb } from "@utopia/util/platform";
import { netFetch } from "@utopia/net/fetch";
import type { Call } from "./registry";
import { keep, kept } from "./deviceModule";
import { appMistake } from "./appMistake";

type Bounds = [west: number, south: number, east: number, north: number];
export type Region = { name: string; bounds: Bounds; minZoom: number; maxZoom: number; tiles: number; bytes: number; attribution: string; dir: string };
const KEY = (app: string) => `utopia:maps:${app}`, CACHE = "utopia.maps", MOST = 6000, ROOM = 300 * 2 ** 20;
export const regionsOf = (app: string) => kept<Region[]>(KEY(app), []);

const at = (lat: number, lng: number, z: number) => { const n = 2 ** z, r = (Math.min(85.0511, Math.max(-85.0511, lat)) * Math.PI) / 180, in_ = (v: number) => Math.min(n - 1, Math.max(0, Math.floor(v * n))); return [in_((lng + 180) / 360), in_((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2)]; };
const box = ([w, s, e, n]: Bounds, z: number) => { const [x0, y0] = at(n, w, z), [x1, y1] = at(s, e, z); return { x0, x1, y0, y1 }; };
export const tileCount = (b: Bounds, from: number, to: number) => { let n = 0; for (let z = from; z <= to; z++) { const { x0, x1, y0, y1 } = box(b, z); n += (x1 - x0 + 1) * (y1 - y0 + 1); } return n; };
function* tilesIn(b: Bounds, from: number, to: number) { for (let z = from; z <= to; z++) { const { x0, x1, y0, y1 } = box(b, z); for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) yield `${z}/${x}/${y}`; } }

/** The region a call asks for, checked before anything is fetched. */
export function regionOf(a: Record<string, unknown>): Omit<Region, "dir" | "bytes"> & { template: string } {
  const b = a.bounds as Bounds, name = String(a.name ?? "").trim(), template = String(a.tiles ?? ""), attribution = String(a.attribution ?? "").trim();
  if (!name || !attribution) throw appMistake("mapRegionAdd needs a name and the map's attribution");
  if (!/^https:\/\/[^{}]+\{z\}.*\{[xy]\}.*\{[xy]\}/.test(template)) throw appMistake("mapRegionAdd needs tiles: an address like https://maps.example.com/{z}/{x}/{y}.png");
  if (/^https:\/\/([\w-]+\.)*openstreetmap\.org\//i.test(template)) throw appMistake("openstreetmap.org's tile servers don't allow saving a region: use your own tile server, or one that does");
  if (!Array.isArray(b) || b.length !== 4 || !b.every(Number.isFinite) || b[0] >= b[2] || b[1] >= b[3] || b[0] < -180 || b[2] > 180 || b[1] < -90 || b[3] > 90) throw appMistake("mapRegionAdd needs bounds: [west, south, east, north] in degrees");
  const zoom = (v: unknown, or: number) => Math.min(18, Math.max(0, Math.floor(Number(v ?? or)) || 0)), minZoom = zoom(a.minZoom, 10), maxZoom = Math.max(minZoom, zoom(a.maxZoom, 14)), tiles = tileCount(b, minZoom, maxZoom);
  if (tiles > MOST) throw new UserError("That area is {tiles} map pictures and {most} is the most: make it smaller, or keep less detail", { tiles, most: MOST });
  return { name, bounds: b, minZoom, maxZoom, tiles, attribution, template };
}

type Store = { put(key: string, r: Response): Promise<number>; url(key: string): Promise<string | null>; drop(): Promise<void> };
const store = async (dir: string): Promise<Store> => {
  if (isWeb()) {
    const c = await caches.open(CACHE), key = (k: string) => new URL(`/__maps/${dir}/${k}`, location.origin).href;
    return {
      put: async (k, r) => { const b = await r.blob(); await c.put(key(k), new Response(b)); return b.size; },
      url: async (k) => { const r = await c.match(key(k)); return r ? URL.createObjectURL(await r.blob()) : null; },
      drop: async () => { for (const q of await c.keys()) if (q.url.startsWith(key(""))) await c.delete(q); },
    };
  }
  const { Directory, File, Paths } = await import("expo-file-system"), root = new Directory(Paths.document, "maps", dir), file = (k: string) => new File(root, k.replaceAll("/", "-"));
  return {
    put: async (k, r) => { root.create({ intermediates: true, idempotent: true }); const b = new Uint8Array(await r.arrayBuffer()); file(k).write(b); return b.length; },
    url: async (k) => (file(k).exists ? file(k).uri : null),
    drop: async () => { if (root.exists) root.delete(); },
  };
};
/** The kept pictures of these tiles ("z/x/y") as addresses an Image can show; a tile that isn't kept is missing. */
export async function tileUrls(dir: string, keys: string[]): Promise<Record<string, string>> {
  const s = await store(dir), out: Record<string, string> = {};
  await Promise.all(keys.map(async (k) => { const u = await s.url(k); if (u) out[k] = u; }));
  return out;
}

export const ops = {
  /** Fetches the region, 6 tiles at a time; with `event`, how far it is comes as that event ({name, percentage}). All of it or nothing is kept. */
  mapRegionAdd: async ({ a, app }: Call) => {
    const { template, ...r } = regionOf(a), get = netFetch(app), dir = `${app.replace(/[^\w-]/g, "_")}-${Date.now().toString(36)}`, s = await store(dir), keys = [...tilesIn(r.bounds, r.minZoom, r.maxZoom)];
    if (regionsOf(app).some((x) => x.name === r.name)) throw new UserError("There is already a map called {name}: remove it first", { name: r.name });
    const event = a.event ? String(a.event) : "", channel = event ? (await import("@utopia/sync/channel")).open(app) : null;
    let bytes = 0, done = 0, next = 0, told = 0, failed: unknown;
    const work = async () => {
      while (next < keys.length && failed === undefined) {
        const k = keys[next++], [z, x, y] = k.split("/");
        try {
          const res = await get(template.replace("{z}", z).replace("{x}", x).replace("{y}", y));
          if (!res.ok) throw new UserError("The map server answered {status}, so the map wasn't saved", { status: res.status });
          const size = await s.put(k, res); // six at once: added after the wait
          if ((bytes += size) > ROOM) throw new UserError("That map is over {mb} MB: make the area smaller, or keep less detail", { mb: ROOM / 2 ** 20 });
        } catch (e) { failed ??= e; return; }
        const pc = Math.floor((++done / keys.length) * 100);
        if (channel && pc >= told + 5) channel.publish(event, { name: r.name, percentage: (told = pc) });
      }
    };
    await Promise.all(Array.from({ length: 6 }, work));
    if (failed !== undefined) { await s.drop(); throw failed; }
    const region: Region = { ...r, bytes, dir };
    keep(KEY(app), [...regionsOf(app).filter((x) => x.name !== r.name), region]);
    return region;
  },
  mapRegions: ({ app }: Call) => regionsOf(app),
  mapRegionRemove: async ({ a, app }: Call) => {
    const hit = regionsOf(app).find((x) => x.name === String(a.name ?? ""));
    if (hit) { await (await store(hit.dir)).drop(); keep(KEY(app), regionsOf(app).filter((x) => x.dir !== hit.dir)); }
    return !!hit;
  },
};
export async function forget(app: string) {
  for (const r of regionsOf(app)) await (await store(r.dir)).drop();
  keep(KEY(app), null);
}
