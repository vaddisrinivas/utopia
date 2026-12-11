// Incoming webhooks (docs/design/connectors.md): an outside service posts JSON to `<your relay>/hook/<id>`; the relay seals it
// to this device's key (hookbox.ts) and queues it a short while; Workflows drains the queue on each check and fires `when: "webhook"` rules.
import { myRelay } from "../../src/utopia/connectors";
import { hookIdOf, lockOf, newHook, openBox } from "./hookbox";
import { secret, setSecret } from "../native/secrets";

type Hook = { priv: string; k: string };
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
  if (!h) setSecret("hook", JSON.stringify((h = newHook())));
  const at = `${relay}/hook/${hookIdOf(h.priv)}`;
  if (!told.has(at)) {
    told.add(at); // once per run; a failed one tries again at the next drain
    void register(relay, h, f).catch(() => told.delete(at));
  }
  return at;
}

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
