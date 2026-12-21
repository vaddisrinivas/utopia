// Incoming webhooks (docs/design/connectors.md): an outside service posts JSON to `<your relay>/hook/<id>`; the relay seals it
// to this device's key (hookbox.ts) and queues it a short while; Workflows drains the queue on each check and fires `when: "webhook"` rules.
import { myRelay } from "@utopia/runtime/connectors";
import { hookIdOf, lockOf, newHook, openBox } from "@utopia/net/hookbox";
import { secret, setSecret } from "@utopia/net/secrets";
import { randomBytes } from "@noble/ciphers/utils.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { log } from "@utopia/net/log";
import { MAX_HOOK, verifyHook } from "@utopia/net/guard";
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("hooks", { gate: "relays" });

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
export function hookAddress(f: typeof fetch = (...a) => fetch(...a)) {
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

/** What was posted since the last drain, oldest first (JSON, or `{text}` when it wasn't), and gone from the relay. null: no relay or no address yet. */
export async function drainHooks(f: typeof fetch = (...a) => fetch(...a)): Promise<unknown[] | null> {
  const relay = myRelay(), h = mine();
  if (!relay || !h) return null;
  const r = await f(`${relay}/hook/${hookIdOf(h.priv)}`, { headers: { "x-hook-key": h.k } });
  if (r.status === 404) return register(relay, h, f).then(() => []); // a new relay, or it forgot: the address works again from now
  if (!r.ok) throw new Error(`Your relay said ${r.status}`);
  const { items } = (await r.json()) as { items?: string[] };
  return (items ?? []).flatMap((box) => {
    try {
      const text = openBox(h.priv, box);
      if (text.length > MAX_HOOK) return (log("workflows", "workflow", "refused a post: too big"), []);
      if (h.s) { // a signed address: unsigned, stale, forged and replayed posts are refused and logged
        const v = verifyHook(h.s, text);
        return v.ok ? [v.body] : (log("workflows", "workflow", `refused a post: ${v.why}`), []);
      }
      try {
        return [JSON.parse(text) as unknown];
      } catch {
        return [{ text }];
      }
    } catch {
      return []; // sealed to another key: not ours
    }
  });
}
