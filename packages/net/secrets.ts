import * as SecureStore from "expo-secure-store";
import { AppState } from "react-native";
import { saveFailed } from "./failed";
import { ls } from "@utopia/util/store";
import { UserError } from "@utopia/util/say";

/**
 * The AI key, the sync settings (relay and code), shared apps' share codes (shared.ts), the WebDAV login, the Drime token, connected accounts (connectors.ts) and the webhook key (webhooks.ts). Phones: the Keychain (iOS) or the Keystore (Android),
 * on this device only, so none of them sits in localStorage, the sync folder or a phone backup in the clear. Web: secrets.web.ts. Your own devices get them through the
 * snapshot's vault (removed): secrets stay on this device since commit 8d577fb5d. `google`: your Google OAuth client (drive.ts googleClient); `googleRefresh`: phones' Google refresh token (googleNative.ts), this device only.
 * Phones also keep each locked app's key here (`lock.<app id>`, applock.ts): read fresh each time, so it leaves memory on relock. `asked`: this phone's own number (native/asked.ts).
 */
export type Secret = "key" | "sync" | "dav" | "drime" | "conn" | "share" | "hook" | "google" | "googleRefresh" | "clouds" | "devices" | "fileKeys" | "watch" | "asked" | `lock.${string}`;
const ALL: Secret[] = ["key", "sync", "dav", "drime", "conn", "share", "hook", "google", "clouds", "devices", "fileKeys"];
const opts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }; // never restored onto another phone
/** This phone's number is read in the background too, before the person is back: from the first unlock on. */
const optsOf = (n: Secret) => (n === "asked" ? { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY } : opts);
const id = (n: Secret) => `utopia.${n}`; // Secure Store keys take letters, digits, . - _
const old = (n: Secret) => `utopia:${n}`; // where earlier versions kept it
const mem = new Map<Secret, string>(); // the home screen reads the key on every render: one Keychain call each is enough
const lock = (n: Secret) => n.startsWith("lock."); // never cached, never in localStorage
let moved = false, waiting = false, front = false; // moved: nothing left to move; waiting: a move failed, the next try is when the app comes to the front
const half = (n: Secret) => `utopia:${n}:half`; // the protected store holds something a move wrote there and didn't get back: not to be believed
const aside = (n: Secret) => `${id(n)}.other`; // what a newer value replaced, kept in the protected store rather than dropped

/** Writes and reads back: whatever was there before may only be deleted after this. */
function write(at: string, v: string, n: Secret) {
  SecureStore.setItem(at, v, opts);
  const got = SecureStore.getItem(at, opts);
  if (got === v) return;
  if (got !== null) ls().setItem(half(n), "1");
  throw new Error("The Keychain gave back something else");
}

/** Copies still in localStorage move over, each deleted only once the protected store gives it back. A value written there since stays: it is the newer one. */
function move() {
  let failed = false;
  for (const n of ALL) {
    const was = ls()?.getItem(old(n));
    if (was == null) continue;
    try {
      const there = SecureStore.getItem(id(n), opts);
      if (there !== null && there !== was && ls().getItem(half(n)) == null) {
        if (there) write(aside(n), was, n); // "": the key was being removed
        mem.set(n, there);
      } else {
        write(id(n), was, n);
        mem.set(n, was);
      }
      ls().removeItem(old(n));
      ls().removeItem(half(n));
    } catch (e) {
      failed = true;
      console.warn(`Couldn't move ${n} to the Keychain: it stays where it was until it can`, e);
    }
  }
  moved = !(waiting = failed);
  if (failed && !front) front = !!AppState?.addEventListener?.("change", (s) => void (s === "active" && waiting && move()));
}

/** "" when there is none; with `must`, a Keychain that can't be read (a locked phone) throws instead, so no key gets made up in its place. */
export function secret(n: Secret, must = false): string {
  if (lock(n)) {
    try {
      return SecureStore.getItem(id(n), opts) ?? "";
    } catch {
      return "";
    }
  }
  if (!moved && !waiting) move();
  const was = ls()?.getItem(old(n));
  if (was != null) return was; // a move that failed: the old copy serves until one works
  if (!mem.has(n)) {
    try {
      mem.set(n, SecureStore.getItem(id(n), opts) ?? "");
    } catch {
      if (must) throw new UserError("The keys can't be read while the phone is locked");
      return ""; // a locked phone: try again next time
    }
  }
  return mem.get(n)!;
}

/** "" removes it. */
export function setSecret(n: Secret, v: string) {
  if (!moved && !waiting) move();
  try {
    // a blank rather than deleteItemAsync, which could land after the next write
    if (lock(n) || ls()?.getItem(old(n)) == null) {
      SecureStore.setItem(id(n), v, optsOf(n));
      if (!lock(n)) mem.set(n, v);
      return;
    }
    write(id(n), v, n); // the copy a failed move left, and the mark on a bad read-back, stay until this comes back right
    mem.set(n, v);
    ls().removeItem(old(n));
    ls().removeItem(half(n));
  } catch (e) {
    saveFailed(e);
  }
}

/** Reads the store itself, past what is held in memory: true when something is still under `n`, also when it can't be read (a locked phone). */
export async function secretStays(n: Secret): Promise<boolean> {
  try { return SecureStore.getItem(id(n), opts) !== null || SecureStore.getItem(aside(n), opts) !== null || !!ls()?.getItem(old(n)); } catch { return true; }
}
/** Deletes the entry itself, so its name is gone too. For erasing only: nothing may write `n` right after (setSecret blanks for that reason). */
export async function dropSecret(n: Secret) {
  mem.delete(n);
  ls()?.removeItem(old(n));
  ls()?.removeItem(half(n));
  await SecureStore.deleteItemAsync(id(n), opts);
  await SecureStore.deleteItemAsync(aside(n), opts);
}
