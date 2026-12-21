// Your secrets and connector settings on every device of yours (docs/design/everywhere.md). Each travels in the
// snapshot's `vault` as { at, blob }: sealed on its own with a key from your sync code, so a relay, a folder, Drive or a
// backup holding the snapshot sees only ciphertext. Per entry the newer `at` wins; a removed one travels as "".
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { open, seal, type Vault } from "@utopia/runtime/session/sync";
import { secret, setSecret, type Secret } from "@utopia/net/secrets";

type Seen = Record<string, { m: string; at: number; blob: string }>;
/** What travels: secrets ("s:") and settings ("l:"). Never the sync code itself, nor a locked app's key (sealed to one device on purpose). */
const SECRETS: Secret[] = ["key", "conn", "dav", "drime", "hook", "share", "google", "clouds"];
const SETTINGS = ["utopia:ai-url", "utopia:model", "utopia:connApps", "utopia:mcpServers", "utopia:modes"];
const NAMES = [...SECRETS.map((n) => `s:${n}`), ...SETTINGS.map((k) => `l:${k}`)];
const SEEN = "utopia:vaultSeen", ls = () => globalThis.localStorage;
const enc = new TextEncoder();

const get = (n: string) => (n.startsWith("s:") ? secret(n.slice(2) as Secret) : (ls().getItem(n.slice(2)) ?? ""));
const set = (n: string, v: string) => (n.startsWith("s:") ? setSecret(n.slice(2) as Secret, v) : v ? ls().setItem(n.slice(2), v) : ls().removeItem(n.slice(2)));
const sub = (key: Uint8Array) => sha256(new Uint8Array([...key, 3]));
const mac = (k: Uint8Array, v: string) => bytesToHex(sha256(new Uint8Array([...k, ...enc.encode(v)]))).slice(0, 32); // a keyed hash: a weak password can't be guessed from it
/** What this device last sent or took, per entry, under which code (`k`). Another code (you joined your other devices) makes every entry here
 * as old as can be (at 0), so what your devices already hold wins, and what only this device had still travels. */
const seen = (k: Uint8Array): Seen => {
  try {
    const s = JSON.parse(ls().getItem(SEEN) ?? "{}") as { k?: string; e?: Seen };
    if (s.k === mac(k, "")) return s.e ?? {};
    return Object.fromEntries(Object.entries(s.e ?? {}).map(([n, e]) => [n, { ...e, m: "", at: 0 }]));
  } catch {
    return {};
  }
};
const keep = (k: Uint8Array, e: Seen) => ls().setItem(SEEN, JSON.stringify({ k: mac(k, ""), e }));

/** This device's vault for a snapshot. An entry changes (new `at`, new blob) only when its value did, so an unchanged library isn't pushed again. */
export function vaultOut(key: Uint8Array): Vault {
  const k = sub(key), was = seen(k), now: Seen = {}, out: Vault = {};
  for (const n of NAMES) {
    const v = get(n), m = mac(k, v), w = was[n];
    if (!w && !v) continue; // never had it, here or from another device
    now[n] = w && w.m === m ? w : { m, at: w && !w.m ? 0 : Date.now(), blob: seal(k, v) }; // !w.m: re-sealed under a new code, not changed
    out[n] = { at: now[n].at, blob: now[n].blob };
  }
  keep(k, now);
  return out;
}

/** Takes in what's newer than what this device has. One that doesn't open (another sync code's, damaged) is skipped: returns how many were. */
export function vaultIn(v: unknown, key: Uint8Array) {
  if (!v || typeof v !== "object") return 0;
  const k = sub(key), was = seen(k);
  let shut = 0;
  for (const [n, e] of Object.entries(v as Vault)) {
    if (!NAMES.includes(n) || !e || typeof e.at !== "number" || typeof e.blob !== "string" || e.at <= (was[n]?.at ?? 0)) continue;
    try {
      const val = open(k, e.blob);
      if (typeof val !== "string") continue;
      set(n, val);
      was[n] = { m: mac(k, val), at: e.at, blob: e.blob };
    } catch {
      shut++; // not ours to open
    }
  }
  keep(k, was);
  return shut;
}
