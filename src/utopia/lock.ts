import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { requireOptionalNativeModule } from "expo";
import * as LocalAuth from "expo-local-authentication";
import { Platform } from "react-native";

/**
 * Lock to one app: Utopia opens straight into it and hides the way home until someone passes
 * Face ID / fingerprint / the phone's passcode, or types the PIN. On Android the screen is pinned
 * too (modules/utopia-pin), so the phone stays in Utopia.
 */
const KEY = "utopia:lock";
type Lock = { app: string; pin: string };
const pinning = requireOptionalNativeModule<{ start(): boolean; stop(): boolean }>("UtopiaPin");
const hash = (pin: string) => bytesToHex(sha256(utf8ToBytes(`utopia-lock:${pin}`)));
const read = (): Lock | null => {
  try {
    return JSON.parse(globalThis.localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
};

/** The app Utopia is locked to, if any. */
export const lockedApp = () => read()?.app ?? null;

export function lockTo(app: string, pin: string) {
  if (!/^\d{4,12}$/.test(pin)) throw new Error("Pick an exit code of 4 to 12 digits");
  globalThis.localStorage.setItem(KEY, JSON.stringify({ app, pin: hash(pin) } satisfies Lock));
  pinning?.start();
}

/** Face ID / fingerprint is set up here (with the phone's passcode as its fallback). */
export const canUseFace = async () => Platform.OS !== "web" && (await LocalAuth.hasHardwareAsync()) && (await LocalAuth.isEnrolledAsync());

/** Ends the lock with the PIN, or with no PIN by Face ID / fingerprint / passcode. True when unlocked. */
export async function unlock(pin?: string) {
  const l = read();
  if (!l) return true;
  const ok = pin !== undefined ? hash(pin) === l.pin : (await canUseFace()) && (await LocalAuth.authenticateAsync({ promptMessage: "Leave this app" })).success;
  if (ok) {
    globalThis.localStorage.removeItem(KEY);
    pinning?.stop();
  }
  return ok;
}

/** Pinning ends when the phone restarts: pin again when Utopia opens still locked. */
export const repin = () => void (read() && pinning?.start());
