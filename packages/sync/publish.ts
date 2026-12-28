// Publish a list's data, read-only, through your relay (docs/design/publish.md, task N10). Each list you publish gets a random,
// revocable public id and a write key kept only on this device. We push the current rows as a Published payload (feed.ts); the relay
// serves them as a web page, an RSS feed, an ICS calendar (event lists) and a JSON link. The data only ever goes outward: anyone with
// the link can read it, nobody can write back, and revoking removes it from the relay.
import { withoutDemo } from "@utopia/runtime/demoData";
import { bytesToHex, randomBytes } from "@noble/ciphers/utils.js";
import { myRelay } from "@utopia/runtime/connectors";
import { library } from "@utopia/util/libraryPort";
import { mayShow, showData } from "@utopia/runtime/shut";
import { mayPublish } from "@utopia/net/manage";
import type { Format, Formats, Published } from "./feed";
import { lockOf } from "@utopia/net/hookbox";
import { shapeOf } from "@utopia/runtime/package";
import { typeOfList } from "@utopia/blocks/types";
import { relayAllowed } from "@utopia/net/egress";
import { UserError, w } from "@utopia/util/say";
import { netFetch } from "@utopia/net/fetch";
import { ls, readJson } from "@utopia/util/store";
import { tryParse } from "@utopia/util/json";
const fetch = netFetch("publish");

export type { Format } from "./feed";
/** Per published list, kept on this device: the public id the relay serves, the write key only we hold, which formats are on, and the relay it was put on (none if 2.8.7 published it); `older`: 2.8.7 may have put it on another relay as well, which has not confirmed it is gone. */
type State = { id: string; key: string; formats: Formats; relay?: string; older?: true };
const OLD = "An older page of this list may still be public on a relay you used before. To take it down, set that relay up again in Settings → Storage, then turn this list's formats off in Publish.";
const still = (r: Response | null, then = "Try again") => new Error(`Still public: your relay ${r ? `said ${r.status}` : "couldn't be reached"}, so the link wasn't taken down. ${then}`);
const takeDown = (relay: string, s: Pick<State, "id" | "key">, f: typeof fetch) => f(`${relay}/p/${s.id}`, { method: "DELETE", headers: { "x-pub-key": s.key } }).catch(() => null);
const slot = (app: string, key: string) => `utopia:publish:${app}/${key}`;
const rand = () => bytesToHex(randomBytes(16)); // 32 hex: the relay's id shape, and far too large to guess

export const stateOf = (app: string, key: string): State | null => { return tryParse(ls().getItem(slot(app, key)), null); };
const setState = (app: string, key: string, s: State | null) => (s ? ls().setItem(slot(app, key), JSON.stringify(s)) : ls().removeItem(slot(app, key)));
/** The relay a page is on, wherever sync is now; "" for none, or one this device may not use. */
const relayOf = (s: Pick<State, "relay"> | null) => (s?.relay ? (relayAllowed(s.relay) ? s.relay : "") : myRelay());
/** Every published list here, also of an app that is gone. */
export const published = () => Array.from({ length: ls().length }, (_, i) => /^utopia:publish:([^/]+)\/(.+)$/.exec(ls().key(i) ?? "")).flatMap((m) => (m && isPublished(m[1], m[2]) ? [{ app: m[1], key: m[2] }] : []));
/** Any format on means the list is published. */
export const isPublished = (app: string, key: string) => Object.values(stateOf(app, key)?.formats ?? {}).some(Boolean);

/** The public link for a list, or "" if not published or no relay. A format other than the page adds its extension. */
export function link(app: string, key: string, fmt: Format = "page"): string {
  const s = stateOf(app, key), relay = relayOf(s);
  if (!s || !relay) return "";
  return `${relay}/p/${s.id}${fmt === "page" ? "" : "." + fmt}`;
}

/** The current rows of a list as a Published payload: its name, shared type, fields and items — plain, public data. */
function payloadOf(app: string, key: string, formats: Formats): Published {
  const pkg = library.get(app), data = withoutDemo(showData(app, "sent", library.data(app)) ?? {}), items = Array.isArray(data[key]) ? (data[key] as Record<string, unknown>[]) : [];
  const shape = pkg ? shapeOf(pkg, key) : undefined;
  const fields = shape ?? Object.fromEntries(Object.keys(items[0] ?? {}).filter((f) => f !== "id" && f !== "at").map((f) => [f, "text"])); // undeclared list: treat its fields as text
  return { title: `${pkg?.name ?? app} — ${key}`, type: pkg ? typeOfList(pkg, key) : undefined, updated: Date.now(), fields, items, formats };
}

/** A list of an app that is locked or closed here isn't sent anywhere; what is public can still be taken down. */
const openHere = (app: string) => { if (!mayShow(app, "sent")) throw new UserError("{name} is closed on this device", { name: library.get(app)?.name ?? app }); if (!mayPublish(app)) throw new UserError("{name} belongs to a workspace that doesn't allow public pages", { name: library.get(app)?.name ?? app }); };
/** Push the current data to the relay under this list's id, keeping its formats. Call after the data changes while published. */
export async function push(app: string, key: string, f: typeof fetch = (...a) => fetch(...a), s = stateOf(app, key)): Promise<boolean> {
  const relay = relayOf(s);
  if (!s || !relay || !isPublished(app, key)) return false;
  openHere(app);
  const r = await f(`${relay}/p/${s.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ lock: lockOf(s.key), pub: payloadOf(app, key, s.formats) }) });
  if (!r.ok) throw new Error(r.status === 403 ? "Publishing is off on your relay" : `Your relay said ${r.status}`);
  return true;
}

/** One turned off is noted only once the relay has said so: until then it still serves it. */
async function sendAs(app: string, key: string, s: State, on: boolean, f: typeof fetch) {
  if (on) setState(app, key, s);
  if (!(await push(app, key, f, s)) && !on) throw still(null, "Set up the relay you published it on in Settings → Storage, then try again");
  if (!on) setState(app, key, s);
}
/** Turn one format on or off and push. Turning the last one off revokes the whole link. Needs a relay (Settings → Storage). */
export async function setFormat(app: string, key: string, fmt: Format, on: boolean, f: typeof fetch = (...a) => fetch(...a)): Promise<void> {
  const had = stateOf(app, key), here = myRelay();
  if (on && !relayOf(had)) throw new Error("Set up a relay first (Settings → Storage) so there's somewhere to publish to");
  let s: State = had ?? { id: rand(), key: rand(), formats: {}, relay: here };
  if (had && here && here !== had.relay && (!had.relay || had.older)) { // only the relay that had the page answers that it took it down
    const r = await takeDown(here, had, f);
    if (!had.relay && !r?.ok && r?.status !== 404) throw still(r);
    s = { ...had, relay: had.relay ?? here, older: r?.ok ? undefined : true };
    setState(app, key, s);
    if (s.older && !had.older) library.note({ app: "utopia", title: w("A published list may still be public"), body: `${library.get(app)?.name ?? app} — ${key}. ${w(OLD)}` });
  }
  const formats = { ...s.formats, [fmt]: on };
  if (!Object.values(formats).some(Boolean) || !library.get(app)) return revoke(app, key, f); // nothing left on, or its app is gone (a push would empty the page): take it down
  openHere(app);
  await sendAs(app, key, { ...s, formats }, on, f);
}

/**
 * Pages of erased apps that no relay has confirmed as gone yet. Kept: only what taking one down needs (its relay, random id and write key) and the random id of the
 * workspace it counts for; no name of an app or list, nothing of the rows. Tried again at every start and sync (native/erase.ts `goOnErasing`), under the same proof as `revoke`.
 */
const DOWN = "utopia:pagesDown";
type Down = Pick<State, "id" | "key" | "relay" | "older"> & { ws: string };
const waiting = (): Down[] => { const l = readJson<unknown>(DOWN, null); return Array.isArray(l) ? l : []; }; // also read after the store is gone
const setWaiting = (l: Down[]) => (l.length ? ls().setItem(DOWN, JSON.stringify(l)) : ls().removeItem(DOWN));
async function tryDown(x: Down) {
  const relay = relayOf(x), r = relay ? await Promise.race([takeDown(relay, x, fetch), new Promise<null>((ok) => setTimeout(() => ok(null), 5000))]) : null;
  if (r?.ok || (r?.status === 404 && x.relay)) setWaiting(waiting().flatMap((y) => (y.id !== x.id ? [y] : x.older ? [{ id: y.id, key: y.key, ws: y.ws }] : []))); // `older`: it may be on another relay too
}
let trying: Promise<unknown> = Promise.resolve();
/** Tries each of them once; whoever calls doesn't have to wait. */
export const takePagesDown = () => (trying = trying.then(() => Promise.all(waiting().map((x) => tryDown(x).catch(() => undefined)))));
/** For an erase, before these apps' keys go: what it takes to take their pages down is set aside first. Never stops or holds up the erase. */
export function erasePages(ws: string, apps: Set<string>) {
  const rows = published().filter((x) => apps.has(x.app)).map(({ app, key }): Down => { const { id, key: k, relay, older } = stateOf(app, key)!; return { id, key: k, ws, ...(relay && { relay }), ...(older && { older }) }; });
  const had = waiting(), fresh = rows.filter((x) => !had.some((y) => y.id === x.id));
  if (fresh.length) try { setWaiting([...had, ...fresh]); } catch { return; } // no room even for this: the erase goes on
  void takePagesDown();
}
/** How many pages of this workspace may still be public, after the try under way: also in an erase that goes on after a restart. */
export const pagesLeft = async (ws: string) => (await trying, waiting().filter((x) => x.ws === ws).length);
/** Take the link down: the relay stops serving it, then this device forgets its id and key. Only a 200 confirms that, or a 404 from the relay it was put on; with no relay, on a network failure or any other answer (a 403 too) the key and the published state stay, it is still public, and this throws so the person can try again. */
export async function revoke(app: string, key: string, f: typeof fetch = (...a) => fetch(...a)): Promise<void> {
  const s = stateOf(app, key), relay = relayOf(s);
  if (s) {
    const r = !relay ? null : await takeDown(relay, s, f);
    if (!r || (!r.ok && !(r.status === 404 && s.relay))) throw still(r, s.relay ? undefined : "Set up the relay you published it on in Settings → Storage, then try again");
    if (s.older) { setState(app, key, { id: s.id, key: s.key, formats: s.formats }); throw new UserError(OLD); }
  }
  setState(app, key, null);
}
