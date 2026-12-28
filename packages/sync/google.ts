// Your Google account as where your devices meet (docs/guide/storage.md): the sealed snapshot in Drive's hidden app folder,
// sealed with your sync code as everywhere else. A passkey (opt-in) unlocks that code on a new device: the code sealed under
// the passkey's PRF key sits next to it in Google, the key itself never does.
import { appData, storeIo } from "@utopia/runtime/session/drive";
import { open, openFor, Retryable, seal, space2, type Io } from "@utopia/runtime/session/sync";
import { Newer } from "@utopia/runtime/session/crdt";
import { secret } from "@utopia/net/secrets";
import { tryParse } from "@utopia/util/json";
import { UserError } from "@utopia/util/say";
import { readJson } from "@utopia/util/store";
import { codeMark, stopped } from "./devicesync";
import { passkeyPrf } from "./webPasskey";
import type { Store } from "./folder";

const SYNC = "utopia-sync.json", KEYS = "utopia-keys.json", OVER = "over";
/** `none` is for a file that isn't there or holds nothing usable; one that couldn't be read throws, as writing over it would lose what it holds. */
const json = async <T,>(s: Store, n: string, none: T): Promise<T> => tryParse<T | null>(await s.read(n), null) ?? none;
const need = async (ask = true) => (await appData(ask)) ?? Promise.reject(new Error("Sign in with Google first"));

const opens = (code: string, f: { rev?: number; blob?: string }) => { try { return openFor(space2(code), f.blob!, f.rev ?? 0) !== undefined; } catch (e) { return e instanceof Newer; } };
const names = new Map<string, string>(), fine = new Map<string, string>();
/** The file of a code, named after it, so that a new code's lies beside the old one's (ADR 0168). The one from before 2.8.8 has a fixed name and stays in use for the code that opens it. */
async function fileFor(s: Store, code: string) {
  const own = `utopia-sync-${codeMark(code)}.json`, had = names.get(code);
  if (had) return had;
  const t = (await s.list()).includes(own) ? null : await s.read(SYNC), f = t ? tryParse<{ rev?: number; blob?: string } | null>(t, null) : null, at = f?.blob && opens(code, f) ? SYNC : own;
  names.set(code, at);
  return at;
}
const mine = () => tryParse<{ code?: string }>(secret("sync") || null, {}).code ?? "";
const HARMED = "Your sync file in your Google account is gone, older or damaged. Nothing here was lost, and your changes stay on this device. Someone who is signed in to that account may have done it. To go on, start over with a new sync code";
const harmed = new Set<string>(), harm = (code: string) => (harmed.add(code), new UserError(HARMED));
/** What the last round found wrong with the file of `code`: gone, older or damaged. Empty when it was fine. For the screens; it only reads. */
export const googleHarm = (code: string) => (harmed.has(code) ? HARMED : "");
/** The sync mailbox for relay "google": null until a token is at hand (a background round waits for a tap). Throws while this device came over to a new code and hasn't started from its file. */
export const googleIo = async (ask = false) => { stopped(mine()); return googleFile(ask, mine()); };
/** The file of `code`. Whoever is signed in to the account can delete or replace it: that stops the round and is said, and nothing here changes. */
export async function googleFile(ask: boolean, code: string): Promise<Io | null> {
  const s = await appData(ask);
  if (!s) return null;
  const io = storeIo(s, await fileFor(s, code));
  return { ...io, get: async () => {
    const f = await io.get().catch((e) => { throw e instanceof Retryable ? harm(code) : e; });
    if (f.rev < readJson<number>(`utopia:syncRev:${space2(code).id}@google`, 0) || (f.blob && fine.get(code) !== f.blob && !opens(code, f))) throw harm(code);
    harmed.delete(code);
    if (f.blob) fine.set(code, f.blob);
    return f;
  } };
}

/** Can this code open what's in your Google account? Yes when nothing is there yet (this is your first device). */
export async function googleOpens(code: string) {
  const s = await need(), n = await fileFor(s, code), all = (await s.list()).filter((x) => x.startsWith("utopia-sync"));
  return !all.length || (all.includes(n) && opens(code, await json<{ rev?: number; blob?: string }>(s, n, {})));
}

/** Passkeys that can unlock your code (their ids), from your Google account. */
export const googleKeys = async () => Object.keys(await json<Record<string, string>>(await need(), KEYS, {})).filter((k) => k !== OVER);
/** After starting over: the old code under its passkeys goes, and no new one is put there, as a synced passkey is on the lost device too. */
export const endPasskeys = async () => (await need()).write(KEYS, JSON.stringify({ [OVER]: "1" }));
/** Makes a passkey and keeps your code sealed under it in Google. False where passkeys have no PRF here: keep using the code. */
export async function lockWithPasskey(code: string) {
  const s = await need();
  if ((await json<Record<string, string>>(s, KEYS, {}))[OVER]) throw new UserError("You started over with a new sync code. A passkey may also be on the lost device, so write the code down instead");
  const p = await passkeyPrf();
  if (!p) return false;
  await s.write(KEYS, JSON.stringify({ ...(await json<Record<string, string>>(s, KEYS, {})), [p.id]: seal(p.key, code) }));
  return true;
}
/** Your code, unlocked with a passkey this device has (synced from your others). Null: cancelled, or no PRF here. */
export async function unlockWithPasskey(): Promise<string | null> {
  const keys = await json<Record<string, string>>(await need(), KEYS, {}), p = Object.keys(keys).length ? await passkeyPrf(Object.keys(keys)) : null;
  try { return p && keys[p.id] ? (open(p.key, keys[p.id]) as string) : null; } catch { return null; }
}
