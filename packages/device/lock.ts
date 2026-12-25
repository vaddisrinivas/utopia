import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { shaHex } from "@utopia/util/hash";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { requireOptionalNativeModule } from "expo";
import * as LocalAuth from "expo-local-authentication";
import { isWeb } from "@utopia/util/platform";
import { isMe } from "./proof";
import { heldBy, ruledApp } from "@utopia/net/rules";
import { LOCK_KEY, lockedApp, readLock } from "@utopia/runtime/soloLock";
import { renewPasskey, webPasskey, webPasskeyAvailable } from "@utopia/sync/webPasskey";
export { lockedApp };

/**
 * One app only: Utopia opens straight into it and shows nothing else; Settings changes it.
 * With an exit code, Settings opens only after Face ID / fingerprint / the phone's passcode or the code,
 * and on Android the screen is pinned too (modules/utopia-pin), so the phone stays in Utopia.
 */
const KEY = LOCK_KEY;
// pin: the old unsalted sha256 hex, or the salted form (alg names the scheme so a later change can upgrade again)
type Salted = { alg: "pbkdf2-sha256"; i: number; s: string; h: string };
type Lock = { app: string; pin?: string | Salted };
const ROUNDS = 20000; // ~17 ms in Node, so roughly 100 ms on a phone (Hermes has no JIT)
const pinning = requireOptionalNativeModule<{ start(): boolean; stop(): boolean }>("UtopiaPin");
const legacy = (pin: string) => shaHex(utf8ToBytes(`utopia-lock:${pin}`));
const derive = (pin: string, salt: Uint8Array, i: number) => bytesToHex(pbkdf2(sha256, utf8ToBytes(pin), salt, { c: i, dkLen: 32 }));
const salted = (pin: string): Salted => {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return { alg: "pbkdf2-sha256", i: ROUNDS, s: bytesToHex(salt), h: derive(pin, salt, ROUNDS) };
};
const same = (a: string, b: string) => a.length === b.length && [...a].reduce((d, c, k) => d | (c.charCodeAt(0) ^ b.charCodeAt(k)), 0) === 0;
/** Whether the code matches; false for a scheme this build doesn't know. */
const matches = (pin: string, stored: string | Salted) =>
  typeof stored === "string" ? same(legacy(pin), stored) : stored.alg === "pbkdf2-sha256" && same(derive(pin, hexToBytes(stored.s), stored.i), stored.h);
const read = (): Lock | null => readLock() as Lock | null;
let passed = false; // the exit check was passed: Settings stays open until you're back in the app

/** Leaving the one app takes a check: an exit code, or a manager's rule (then this device's own check). */
export const hasCode = () => !!read()?.pin || !!ruledApp();
/** Settings may open: there's no exit code, or it was just passed. */
export const settingsOpen = () => !heldBy() && (passed || !hasCode());
export const relock = () => void (passed = false);

/** Shows only this app. An exit code is optional; with none given, the one already set stays. */
export function lockTo(app: string, pin = "") {
  if (pin && !/^\d{4,12}$/.test(pin)) throw new Error("Pick an exit code of 4 to 12 digits");
  const code = pin ? salted(pin) : read()?.pin;
  globalThis.localStorage.setItem(KEY, JSON.stringify({ app, ...(code && { pin: code }) } satisfies Lock));
  if (code) pinning?.start();
}

/** Face ID / fingerprint is set up here (with the phone's passcode as its fallback). */
export const canUseFace = async () => (isWeb() ? webPasskeyAvailable() : (await LocalAuth.hasHardwareAsync()) && (await LocalAuth.isEnrolledAsync()));

/** The exit check: the code, or with none given Face ID / fingerprint / passcode. True when Settings may open. */
export async function pass(pin?: string) {
  if (heldBy()) return false; // locked as lost: only another of the person's devices opens it
  const l = read();
  if (!l?.pin) {
    return (passed = !ruledApp() || (await isMe("Change the app")));
  }
  const ok = pin !== undefined ? (await Promise.resolve(), matches(pin, l.pin)) : isWeb() ? (await webPasskey()) === "ok" : (await canUseFace()) && (await LocalAuth.authenticateAsync({ promptMessage: "Change the app" })).success;
  if (ok) {
    if (pin !== undefined && isWeb()) void renewPasskey(); // a passkey removed from the device is made again after the code
    passed = true;
    // old unsalted entry: rewrite it in the new form now the code is known
    if (pin !== undefined && typeof l.pin === "string") globalThis.localStorage.setItem(KEY, JSON.stringify({ ...l, pin: salted(pin) } satisfies Lock));
  }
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
