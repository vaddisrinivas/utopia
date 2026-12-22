import { secret, setSecret } from "@utopia/net/secrets";
import { approve, enable, ownCheck, requests, retire, revoke, round, addRecovery, recover, devices as listed, descriptors, publish, roots as ringRoots, signer as ringSigner, hasRecovery, status, type Keep, type Rooms, type State, contentKeys } from "./devicekeys";
import { thisDevice } from "@utopia/runtime/descriptor";
import { isNostr, nostrIo } from "./nostrRoute";
import { codeSpace, httpIo, keySpace, setRoot, space, space2 } from "@utopia/runtime/session/sync";
import { UserError } from "@utopia/util/say";
import { ls } from "@utopia/util/store";

/** Device keys wired to this device's secrets and the relay in use (devicekeys.ts has the rules). Nothing here runs for a device that never turned them on. */
const keep: Keep = {
  get: () => { try { return JSON.parse(secret("devices")) as State | null; } catch { return null; } },
  set: (s) => setSecret("devices", s ? JSON.stringify(s) : ""),
};
type Cfg = { relay: string; code: string };
/** Where the device list lives: the relay or Nostr. Your Google account and folders carry one blob each, so they stay on the code alone. */
export const rooms = (relay: string, log = false): Rooms | null => (relay === "google" || !relay ? null : (s) => (isNostr(relay) ? nostrIo(relay, s) : httpIo(relay, s.id, log))); // the device list is plain blobs; the library's own spaces keep their delta log
const need = (c: Cfg | null) => { const r = c && rooms(c.relay); if (!c || !r) throw new UserError("Device keys need sync through a relay or Nostr"); return r; };
/** A copy of this device's library store before any key change: nothing below touches it, but a key change never goes ahead without one. */
function snapshot() {
  try { const v = ls()?.getItem("utopia:crdt"); if (v) ls().setItem("utopia:crdt:beforeKeys", v); } catch { /* a full disk: the store itself is untouched */ }
}
const ASKED = "utopia:deviceKeysAt";

/** Puts this device's content key to work for `code` (sync.ts setRoot), or takes it away if the state is for another code or the device was removed. */
export function apply(code: string): boolean {
  const st = keep.get(), on = !!st && st.code === code && !!st.key && !st.revoked;
  setRoot(code, on ? Uint8Array.from(st!.key!.match(/../g)!.map((x) => parseInt(x, 16))) : undefined);
  return on;
}
/**
 * The keys your own files (folder, cloud, encrypted backups) may be sealed under, the one to write with first. Turning device keys on or
 * removing a device changes the key; what was sealed before stays openable. New writes go under the current one.
 */
export function fileSpaces(code: string): Uint8Array[] {
  apply(code); // after a restart, before any relay round, the content key still applies
  const st = keep.get();
  return [space2(code).key, ...contentKeys(st, code).map((k) => keySpace(k)), codeSpace(code)];
}
/** Before a relay round: follow the device list. A device that never turned the keys on asks the relay at most every 10 minutes whether the group did. */
export async function follow(c: Cfg, name: string): Promise<void> {
  const r = rooms(c.relay);
  if (!r) return;
  const st = keep.get(), at = Number(ls()?.getItem(ASKED) ?? 0);
  if (!st && Date.now() - at < 6e5) return;
  const s = await round(keep, c.code, r, name);
  if (!st) ls()?.setItem(ASKED, String(Date.now()));
  apply(c.code);
  if (s === "on") await publish(keep, r, thisDevice()).catch(() => false); // say what this device is (a no-op unless its facts changed)
  if (s === "waiting") throw new UserError("Waiting for one of your devices to approve this one: open Settings › Devices there");
  if (s === "revoked") throw new UserError("This device was removed from your devices. Your data stays here; to sync again, join with the recovery key or ask for a new approval");
}
/** Turns device keys on: sync once (so nothing is behind), make the ring, sync into the new space, then overwrite the old code-derived copy. */
export async function turnOn(c: Cfg | null, name: string, sync: () => Promise<unknown>) {
  const r = need(c), old = [space2(c!.code), space(c!.code)];
  snapshot();
  await sync();
  await enable(keep, c!.code, r, name);
  apply(c!.code);
  await sync();
  const now = space2(c!.code), lr = rooms(c!.relay, true)!;
  for (const s of old) await retire(lr(s), s, lr(now), now).catch(() => false); // only when the new space provably holds all of it
}
export const info = (c: Cfg | null) => { const st = keep.get(), mine = st && c && st.code === c.code ? st : null; return { status: status(mine), devices: listed(mine), recovery: hasRecovery(mine), me: mine?.id ?? "", check: mine ? ownCheck(mine) : "" }; };
export const asks = (c: Cfg | null) => { const st = keep.get(); return st && c && st.code === c.code && st.key ? requests(st, need(c)) : Promise.resolve([]); };
export const approveDevice = (c: Cfg | null, id: string) => approve(keep, need(c), id);
export const removeDevice = (c: Cfg | null, id: string) => (snapshot(), revoke(keep, need(c), id).then(() => apply(c!.code)));
export const recovery = (c: Cfg | null) => addRecovery(keep, need(c));
export const recoverWith = async (relay: string, text: string, name: string) => {
  const r = rooms(relay);
  if (!r) throw new UserError("Device keys need sync through a relay or Nostr");
  snapshot();
  const code = await recover(keep, text, r, name);
  apply(code);
  return code;
};
/** My devices' descriptors, verified by signature (an unsigned or foreign one is left out), by device id. */
export const devices = (c: Cfg | null) => { const st = keep.get(); return descriptors(st && c && st.code === c.code ? st : null); };
/** ADR 0047: the keys whose passes this person's devices accept, and the one this device signs with (null until device keys are on). */
export const passRoots = () => ringRoots(keep.get());
export const passSigner = () => ringSigner(keep.get());
