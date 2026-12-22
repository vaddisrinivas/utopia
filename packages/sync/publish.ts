// Publish a list's data, read-only, through your relay (docs/design/publish.md, task N10). Each list you publish gets a random,
// revocable public id and a write key kept only on this device. We push the current rows as a Published payload (feed.ts); the relay
// serves them as a web page, an RSS feed, an ICS calendar (event lists) and a JSON link. The data only ever goes outward: anyone with
// the link can read it, nobody can write back, and revoking removes it from the relay.
import { bytesToHex, randomBytes } from "@noble/ciphers/utils.js";
import { myRelay } from "@utopia/runtime/connectors";
import { library } from "@utopia/util/libraryPort";
import type { Format, Formats, Published } from "./feed";
import { lockOf } from "@utopia/net/hookbox";
import { shapeOf } from "@utopia/runtime/package";
import { typeOfList } from "@utopia/blocks/types";
import { netFetch } from "@utopia/net/fetch";
import { ls } from "@utopia/util/store";
import { tryParse } from "@utopia/util/json";
const fetch = netFetch("publish");

export type { Format } from "./feed";
/** Per published list, kept on this device: the public id the relay serves, the write key only we hold, and which formats are on. */
type State = { id: string; key: string; formats: Formats };
const slot = (app: string, key: string) => `utopia:publish:${app}/${key}`;
const rand = () => bytesToHex(randomBytes(16)); // 32 hex: the relay's id shape, and far too large to guess

export const stateOf = (app: string, key: string): State | null => { return tryParse(ls().getItem(slot(app, key)), null); };
const setState = (app: string, key: string, s: State | null) => (s ? ls().setItem(slot(app, key), JSON.stringify(s)) : ls().removeItem(slot(app, key)));
/** Any format on means the list is published. */
export const isPublished = (app: string, key: string) => Object.values(stateOf(app, key)?.formats ?? {}).some(Boolean);

/** The public link for a list, or "" if not published or no relay. A format other than the page adds its extension. */
export function link(app: string, key: string, fmt: Format = "page"): string {
  const s = stateOf(app, key), relay = myRelay();
  if (!s || !relay) return "";
  return `${relay}/p/${s.id}${fmt === "page" ? "" : "." + fmt}`;
}

/** The current rows of a list as a Published payload: its name, shared type, fields and items — plain, public data. */
function payloadOf(app: string, key: string, formats: Formats): Published {
  const pkg = library.get(app), data = library.data(app) ?? {}, items = Array.isArray(data[key]) ? (data[key] as Record<string, unknown>[]) : [];
  const shape = pkg ? shapeOf(pkg, key) : undefined;
  const fields = shape ?? Object.fromEntries(Object.keys(items[0] ?? {}).filter((f) => f !== "id" && f !== "at").map((f) => [f, "text"])); // undeclared list: treat its fields as text
  return { title: `${pkg?.name ?? app} — ${key}`, type: pkg ? typeOfList(pkg, key) : undefined, updated: Date.now(), fields, items, formats };
}

/** Push the current data to the relay under this list's id, keeping its formats. Call after the data changes while published. */
export async function push(app: string, key: string, f: typeof fetch = (...a) => fetch(...a)): Promise<boolean> {
  const s = stateOf(app, key), relay = myRelay();
  if (!s || !relay || !isPublished(app, key)) return false;
  const r = await f(`${relay}/p/${s.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ lock: lockOf(s.key), pub: payloadOf(app, key, s.formats) }) });
  if (!r.ok) throw new Error(r.status === 403 ? "Publishing is off on your relay" : `Your relay said ${r.status}`);
  return true;
}

/** Turn one format on or off and push. Turning the last one off revokes the whole link. Needs a relay (Settings → Storage). */
export async function setFormat(app: string, key: string, fmt: Format, on: boolean, f: typeof fetch = (...a) => fetch(...a)): Promise<void> {
  if (on && !myRelay()) throw new Error("Set up a relay first (Settings → Storage) so there's somewhere to publish to");
  const s = stateOf(app, key) ?? { id: rand(), key: rand(), formats: {} };
  const formats = { ...s.formats, [fmt]: on };
  if (!Object.values(formats).some(Boolean)) return revoke(app, key, f); // nothing left on: take it down
  setState(app, key, { ...s, formats });
  await push(app, key, f);
}

/** Take the link down: the relay stops serving it, then this device forgets its id and key. Only a 200 or 404 confirms that; on a network failure or any other answer (a 403 too) the key and the published state stay, it is still public, and this throws so the person can try again. */
export async function revoke(app: string, key: string, f: typeof fetch = (...a) => fetch(...a)): Promise<void> {
  const s = stateOf(app, key), relay = myRelay();
  if (s && relay) {
    const r = await f(`${relay}/p/${s.id}`, { method: "DELETE", headers: { "x-pub-key": s.key } }).catch(() => null);
    if (!r || (!r.ok && r.status !== 404)) throw new Error(`Still public: your relay ${r ? `said ${r.status}` : "couldn't be reached"}, so the link wasn't taken down. Try again`);
  }
  setState(app, key, null);
}
