// Your Google account as where your devices meet (docs/guide/storage.md): the sealed snapshot in Drive's hidden app folder,
// sealed with your sync code as everywhere else. A passkey (opt-in) unlocks that code on a new device: the code sealed under
// the passkey's PRF key sits next to it in Google, the key itself never does.
import { appData, storeIo } from "@utopia/runtime/session/drive";
import { open, openFor, seal, space2 } from "@utopia/runtime/session/sync";
import { passkeyPrf } from "./webPasskey";
import type { Store } from "./folder";

const SYNC = "utopia-sync.json", KEYS = "utopia-keys.json";
const json = async <T,>(s: Store, n: string, none: T): Promise<T> => { try { return JSON.parse((await s.read(n)) ?? "null") ?? none; } catch { return none; } };
const need = async (ask = true) => (await appData(ask)) ?? Promise.reject(new Error("Sign in with Google first"));

/** The sync mailbox for relay "google": null until a token is at hand (a background round waits for a tap). */
export const googleIo = async (ask = false) => { const s = await appData(ask); return s ? storeIo(s, SYNC) : null; };

/** Can this code open what's in your Google account? Yes when nothing is there yet (this is your first device). */
export async function googleOpens(code: string) {
  const f = await json<{ rev?: number; blob?: string } | null>(await need(), SYNC, null);
  if (!f?.blob) return true;
  try { return openFor(space2(code), f.blob, f.rev ?? 0) !== undefined; } catch { return false; }
}

/** Passkeys that can unlock your code (their ids), from your Google account. */
export const googleKeys = async () => Object.keys(await json<Record<string, string>>(await need(), KEYS, {}));
/** Makes a passkey and keeps your code sealed under it in Google. False where passkeys have no PRF here: keep using the code. */
export async function lockWithPasskey(code: string) {
  const s = await need(), p = await passkeyPrf();
  if (!p) return false;
  await s.write(KEYS, JSON.stringify({ ...(await json<Record<string, string>>(s, KEYS, {})), [p.id]: seal(p.key, code) }));
  return true;
}
/** Your code, unlocked with a passkey this device has (synced from your others). Null: cancelled, or no PRF here. */
export async function unlockWithPasskey(): Promise<string | null> {
  const keys = await json<Record<string, string>>(await need(), KEYS, {}), p = Object.keys(keys).length ? await passkeyPrf(Object.keys(keys)) : null;
  try { return p && keys[p.id] ? (open(p.key, keys[p.id]) as string) : null; } catch { return null; }
}
