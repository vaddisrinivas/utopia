// Incoming webhooks (docs/design/connectors.md): an outside service posts JSON to `<your relay>/hook/<id>`; the relay seals it
// to this device's key (hookbox.ts) and queues it a short while; Workflows drains the queue on each check and fires `when: "webhook"` rules.
import { myRelay } from "@utopia/runtime/connectors";
import { hookIdOf, lockOf, newHook, openBox } from "@utopia/net/hookbox";
import { secret, setSecret } from "@utopia/net/secrets";
import { randomBytes } from "@noble/ciphers/utils.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { shaHex } from "@utopia/util/hash";
import { tryParse } from "@utopia/util/json";
import { log } from "@utopia/net/log";
import { MAX_HOOK, verifyHook } from "@utopia/net/guard";
import { netFetch } from "@utopia/net/fetch";
import { UserError } from "@utopia/util/say";
import { ls } from "@utopia/util/store";
const hookFetch = netFetch("hooks", { gate: "relays" });

type Hook = { priv: string; k: string; s?: string }; // `s`: the secret a poster signs with (new hooks have one; older ones accept unsigned posts)
const mine = (): Hook | null => {
  try {
    return JSON.parse(secret("hook")) as Hook;
  } catch {
    return null;
  }
};
const told = new Set<string>(); // addresses registered on their relay this run
const register = (relay: string, h: Hook, f: typeof fetch) =>
  f(`${relay}/hook/${hookIdOf(h.priv)}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ lock: lockOf(h.k) }) }).then((r) => {
    if (!r.ok) throw new Error(`Your relay said ${r.status}`);
    told.add(`${relay}/hook/${hookIdOf(h.priv)}`);
  });

/** This device's webhook address on your relay (made the first time), or "" without a relay. Shown in the Workflows editor. */
export function hookAddress(f: typeof fetch = (...a) => hookFetch(...a)) {
  const relay = myRelay();
  if (!relay) return "";
  let h = mine();
  if (!h) setSecret("hook", JSON.stringify((h = { ...newHook(), s: bytesToHex(randomBytes(32)) })));
  const at = `${relay}/hook/${hookIdOf(h.priv)}`;
  if (!told.has(at)) {
    told.add(at); // once per run; a failed one tries again at the next drain
    void register(relay, h, f).catch(() => told.delete(at));
  }
  return at;
}

/** The secret a service signs its posts with (see guard.ts `signHook`); "" for an older address that takes unsigned posts. */
export const hookSecret = () => mine()?.s ?? "";

// The relay keeps each post until it is acknowledged, and it is acknowledged once its runs are recorded. `utopia:hookSeen` is what this
// device took in, by id: [id, finished]. A post is never run twice; one cut off before it finished is reported, not run again.
const SEEN = "utopia:hookSeen";
const taken = (): [string, boolean][] => tryParse(ls().getItem(SEEN), []);
const note = (ids: string[], done: boolean) => ls().setItem(SEEN, JSON.stringify([...taken().filter(([id]) => !ids.includes(id)), ...ids.map((id) => [id, done])].slice(-200)));
const running = new Set<string>(); // handed out this run, not yet recorded
type Batch = { ids: string[]; cut: number; ack?: string; key: string };
const batches = new WeakMap<unknown[], Batch>();
/** How many posts in this drain were cut off before (the app stopped mid-run): the caller records that. */
export const hooksCut = (posts: unknown[]) => batches.get(posts)?.cut ?? 0;
/** The runs of one drain are recorded: mark them, and let the relay drop them. A lost acknowledgement is sent again by the next drain. */
export async function hooksDone(posts: unknown[], f: typeof fetch = (...a) => hookFetch(...a)) {
  const b = batches.get(posts);
  if (!b?.ids.length) return;
  note(b.ids, true);
  b.ids.forEach((id) => running.delete(id));
  if (b.ack) await f(b.ack, { method: "DELETE", headers: { "content-type": "application/json", "x-hook-key": b.key }, body: JSON.stringify({ ids: b.ids }) })
    .then((r) => { if (!r.ok) throw new UserError("Your relay said {status}", { status: r.status }); })
    .catch((e: Error) => log("workflows", "workflow", `couldn't clear taken posts: ${e.message}`));
}

/**
 * What was posted since the last drain, oldest first (JSON, or `{text}` when it wasn't). Call `hooksDone` with the answer once its runs are recorded.
 * A relay from before acknowledgements drops them as it answers, as it did. null: no relay or no address yet.
 */
export async function drainHooks(f: typeof fetch = (...a) => hookFetch(...a)): Promise<unknown[] | null> {
  const relay = myRelay(), h = mine();
  if (!relay || !h) return null;
  const at = `${relay}/hook/${hookIdOf(h.priv)}`, r = await f(`${at}?keep=1`, { headers: { "x-hook-key": h.k } });
  if (r.status === 404) return register(relay, h, f).then(() => []); // a new relay, or it forgot: the address works again from now
  if (!r.ok) throw new Error(`Your relay said ${r.status}`);
  const { items, at: arrived, keep } = (await r.json()) as { items?: string[]; at?: number[]; keep?: boolean };
  const seen = new Map(taken()), ids: string[] = [], fresh: string[] = [];
  let cut = 0;
  const posts = (items ?? []).flatMap((box, i): unknown[] => {
    const id = shaHex(utf8ToBytes(box));
    if (running.has(id)) return []; // handed out already: its own batch acknowledges it
    ids.push(id);
    if (seen.has(id)) return (seen.get(id) || cut++, []);
    try {
      const text = openBox(h.priv, box);
      if (text.length > MAX_HOOK) return (log("workflows", "workflow", "refused a post: too big"), []);
      if (h.s) { // a signed address: unsigned, stale, forged and replayed posts are refused and logged
        const v = verifyHook(h.s, text, Date.now(), arrived?.[i]); // fresh when the relay got it (a relay that doesn't say: now)
        if (!v.ok) return (log("workflows", "workflow", `refused a post: ${v.why}`), []);
        fresh.push(id);
        return [{ ...v.body, ts: (JSON.parse(text) as { ts: number }).ts }]; // when it was sent: two equal events are two
      }
      fresh.push(id);
      try {
        return [JSON.parse(text) as unknown];
      } catch {
        return [{ text }];
      }
    } catch {
      return []; // sealed to another key: not ours
    }
  });
  if (fresh.length) note(fresh, false); // before anything runs
  ids.forEach((id) => running.add(id));
  batches.set(posts, { ids, cut, key: h.k, ...(keep && { ack: at }) });
  return posts;
}
