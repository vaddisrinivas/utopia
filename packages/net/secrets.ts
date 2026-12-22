import * as SecureStore from "expo-secure-store";
import { saveFailed } from "./failed";
import { ls } from "@utopia/util/store";

/**
 * The AI key, the sync settings (relay and code), shared apps' share codes (shared.ts), the WebDAV login, the Drime token, connected accounts (connectors.ts) and the webhook key (webhooks.ts). Phones: the Keychain (iOS) or the Keystore (Android),
 * on this device only, so none of them sits in localStorage, the sync folder or a phone backup in the clear. Web: secrets.web.ts. Your own devices get them through the
 * snapshot's vault (removed): secrets stay on this device since commit 8d577fb5d. `google`: your Google OAuth client (drive.ts googleClient); `googleRefresh`: phones' Google refresh token (googleNative.ts), this device only.
 * Phones also keep each locked app's key here (`lock.<app id>`, applock.ts): read fresh each time, so it leaves memory on relock.
 */
export type Secret = "key" | "sync" | "dav" | "drime" | "conn" | "share" | "hook" | "google" | "googleRefresh" | "clouds" | "devices" | "watch" | `lock.${string}`;
const ALL: Secret[] = ["key", "sync", "dav", "drime", "conn", "share", "hook", "google", "clouds", "devices"];
const opts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }; // never restored onto another phone
const id = (n: Secret) => `utopia.${n}`; // Secure Store keys take letters, digits, . - _
const old = (n: Secret) => `utopia:${n}`; // where earlier versions kept it
const mem = new Map<Secret, string>(); // the home screen reads the key on every render: one Keychain call each is enough
const lock = (n: Secret) => n.startsWith("lock."); // never cached, never in localStorage
let moved = false;

/** Once per start: copies an earlier version left in localStorage move over, each deleted only once the Keychain gives it back. */
function move() {
  moved = true;
  for (const n of ALL) {
    const was = ls()?.getItem(old(n));
    if (was == null) continue;
    try {
      SecureStore.setItem(id(n), was, opts);
      if (SecureStore.getItem(id(n), opts) !== was) throw new Error("The Keychain gave back something else");
      ls().removeItem(old(n));
      mem.set(n, was);
    } catch (e) {
      console.warn(`Couldn't move ${n} to the Keychain: it stays where it was until the next start`, e);
    }
  }
}

/** "" when there is none. */
export function secret(n: Secret): string {
  if (lock(n)) {
    try {
      return SecureStore.getItem(id(n), opts) ?? "";
    } catch {
      return "";
    }
  }
  if (!moved) move();
  const was = ls()?.getItem(old(n));
  if (was != null) return was; // a move that failed: the old copy serves until one works
  if (!mem.has(n)) {
    try {
      mem.set(n, SecureStore.getItem(id(n), opts) ?? "");
    } catch {
      return ""; // a locked phone: try again next time
    }
  }
  return mem.get(n)!;
}

/** "" removes it. */
export function setSecret(n: Secret, v: string) {
  if (!moved) move();
  try {
    SecureStore.setItem(id(n), v, opts); // a blank rather than deleteItemAsync, which could land after the next write
    if (lock(n)) return;
    mem.set(n, v);
    ls()?.removeItem(old(n)); // a copy a failed move left behind is stale now
  } catch (e) {
    saveFailed(e);
  }
}
