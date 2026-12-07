import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { requireOptionalNativeModule } from "expo";
import * as LocalAuth from "expo-local-authentication";
import { Platform } from "react-native";

/**
 * One app only: Utopia opens straight into it and shows nothing else; Settings changes it.
 * With an exit code, Settings opens only after Face ID / fingerprint / the phone's passcode or the code,
 * and on Android the screen is pinned too (modules/utopia-pin), so the phone stays in Utopia.
 */
const KEY = "utopia:lock";
type Lock = { app: string; pin?: string };
const pinning = requireOptionalNativeModule<{ start(): boolean; stop(): boolean }>("UtopiaPin");
const hash = (pin: string) => bytesToHex(sha256(utf8ToBytes(`utopia-lock:${pin}`)));
const read = (): Lock | null => {
  try {
    return JSON.parse(globalThis.localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
};
let passed = false; // the exit check was passed: Settings stays open until you're back in the app

/** The one app Utopia shows, if any. */
export const lockedApp = () => read()?.app ?? null;
export const hasCode = () => !!read()?.pin;
/** Settings may open: there's no exit code, or it was just passed. */
export const settingsOpen = () => passed || !hasCode();
export const relock = () => void (passed = false);

/** Shows only this app. An exit code is optional; with none given, the one already set stays. */
export function lockTo(app: string, pin = "") {
  if (pin && !/^\d{4,12}$/.test(pin)) throw new Error("Pick an exit code of 4 to 12 digits");
  const code = pin ? hash(pin) : read()?.pin;
  globalThis.localStorage.setItem(KEY, JSON.stringify({ app, ...(code && { pin: code }) } satisfies Lock));
  if (code) pinning?.start();
}

/** Face ID / fingerprint is set up here (with the phone's passcode as its fallback). */
export const canUseFace = async () => Platform.OS !== "web" && (await LocalAuth.hasHardwareAsync()) && (await LocalAuth.isEnrolledAsync());

/** The exit check: the code, or with none given Face ID / fingerprint / passcode. True when Settings may open. */
export async function pass(pin?: string) {
  const l = read();
  if (!l?.pin) return true;
  const ok = pin !== undefined ? hash(pin) === l.pin : (await canUseFace()) && (await LocalAuth.authenticateAsync({ promptMessage: "Change the app" })).success;
  if (ok) passed = true;
  return ok;
}

/** Back to every app. */
export function showAll() {
  globalThis.localStorage.removeItem(KEY);
  passed = false;
  pinning?.stop();
}

/** Pinning ends when the phone restarts: pin again when Utopia opens still locked with a code. */
export const repin = () => void (hasCode() && pinning?.start());
