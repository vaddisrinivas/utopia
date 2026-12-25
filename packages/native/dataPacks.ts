// Data an app needs that is too big or changes too often to ship in it (natives packInstall, packList, packRead, packRemove): a food table, a phrasebook, a map's places. One JSON file
// {id, version, name?, data}, signed by its publisher the way apps are (packages/spec/sign.ts), fetched from a host the app lists and kept on this device for that app only.
import { UserError } from "@utopia/util/say";
import { isWeb } from "@utopia/util/platform";
import { netFetch } from "@utopia/net/fetch";
import { follows, stolen, verify, type Signature } from "@utopia/spec/sign";
import type { Call } from "./registry";
import { keep, kept } from "./deviceModule";
import { parseJson, tryParse } from "@utopia/util/json";
import { appMistake } from "./appMistake";

export type Pack = { id: string; version: string; name?: string; data: unknown; signature?: Signature };
export type Held = { id: string; version: string; key: string; bytes: number; at: number; name?: string };
const MAX = 25 * 2 ** 20, KEY = (app: string) => `utopia:packs:${app}`;
export const held = (app: string) => kept<Held[]>(KEY(app), []);
/** Which dotted version is newer: above 0 when `a` is ("1.10.0" is above "1.9"). */
export const cmpVersion = (a: string, b: string) => { const [x, y] = [a, b].map((v) => v.split(".").map(Number)); return [0, 1, 2].map((i) => (x[i] ?? 0) - (y[i] ?? 0)).find(Boolean) ?? 0; };
/** The signer's key, or a refusal: not a pack, not signed, changed since, signed by someone else than the pinned (or first) publisher or a key they moved to, or not newer than what is here. */
export function admitPack(p: Pack, have: Held | undefined, pinned = "", id = ""): string {
  if (!p || typeof p !== "object" || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(String(p.id)) || !/^\d+(\.\d+){0,2}$/.test(String(p.version)) || p.data === undefined) throw new UserError("That address didn't give a data pack");
  if (id && p.id !== id) throw new UserError("That is the data pack {got}, not {want}", { got: p.id, want: id });
  const key = verify(p), want = pinned || have?.key;
  if (key === null) throw new UserError("That data pack isn't signed, so it wasn't installed");
  if (key === false) throw new UserError("That data pack was changed after it was signed, so it wasn't installed");
  if (stolen(key) || (want && key !== want && !follows(want, key))) throw new UserError("That data pack isn't signed by its publisher, so it wasn't installed");
  if (have && cmpVersion(p.version, have.version) < 0) throw new UserError("That data pack is older than the one here, so it wasn't installed");
  return key;
}
const store = async (app: string, id: string) => {
  if (isWeb()) { const c = await caches.open("utopia.packs"), key = new URL(`/__packs/${encodeURIComponent(app)}/${id}`, location.origin).href; return { put: (s: string) => c.put(key, new Response(s)), get: async () => (await c.match(key))?.text(), drop: async () => void (await c.delete(key)) }; }
  const { Directory, File, Paths } = await import("expo-file-system"), dir = new Directory(Paths.document, "packs", encodeURIComponent(app)), f = new File(dir, `${id}.json`);
  return { put: async (s: string) => { dir.create({ intermediates: true, idempotent: true }); f.write(s); }, get: async () => (f.exists ? f.text() : undefined), drop: async () => { if (f.exists) f.delete(); } };
};
const drop = async (app: string, id: string) => { await (await store(app, id)).drop(); keep(KEY(app), held(app).filter((h) => h.id !== id)); };

export const ops = {
  /** `url`, and the publisher's `key` to pin (without it, whoever signed the first one is trusted from then on) and the `id` expected → {id, version, key, updated}. The version already here is left as it is. */
  packInstall: async ({ a, app }: Call) => {
    const url = String(a.url ?? "");
    if (!url.startsWith("https://")) throw appMistake("packInstall needs an https url");
    const res = await netFetch(app)(url), big = () => new UserError("That data pack is over {mb} MB, too big to keep", { mb: MAX / 2 ** 20 });
    if (!res.ok) throw new UserError("That data pack's address answered {status}", { status: res.status });
    if (Number(res.headers.get("content-length")) > MAX) throw big();
    const text = await res.text();
    if (text.length > MAX) throw big();
    const p = tryParse<Pack | undefined>(text, undefined);
    if (!p) throw new UserError("That address didn't give a data pack");
    const have = held(app).find((h) => h.id === p.id), key = admitPack(p, have, String(a.key ?? ""), String(a.id ?? "")), same = have && !cmpVersion(p.version, have.version);
    if (!same) {
      await (await store(app, p.id)).put(JSON.stringify(p.data));
      keep(KEY(app), [...held(app).filter((h) => h.id !== p.id), { id: p.id, version: p.version, key, bytes: text.length, at: Date.now(), ...(p.name && { name: String(p.name) }) }]);
    }
    return { id: p.id, version: p.version, key, updated: !!have && !same };
  },
  packList: ({ app }: Call) => held(app),
  /** The pack's data, or the part at `path` ("foods.0.name"); null when there is none. */
  packRead: async ({ a, app }: Call) => {
    const h = held(app).find((x) => x.id === String(a.id)), text = h && (await (await store(app, h.id)).get());
    if (!text) return null;
    return String(a.path ?? "").split(".").filter(Boolean).reduce<unknown>((v, k) => (v && typeof v === "object" && Object.hasOwn(v, k) ? (v as Record<string, unknown>)[k] : null), parseJson(text)) ?? null;
  },
  packRemove: async ({ a, app }: Call) => { const h = held(app).find((x) => x.id === String(a.id)); if (h) await drop(app, h.id); return !!h; },
};
export async function forget(app: string) { for (const h of held(app)) await drop(app, h.id); keep(KEY(app), null); }
