/**
 * Face ID / Touch ID / Windows Hello on the web: a platform passkey made on first use (WebAuthn, no server).
 * It proves someone passed the device's own check just now, and nothing more. Only the credential id is kept.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { b64, unb64 } from "../../src/utopia/base64";
const KEY = "utopia:passkey", ON = "utopia:passkey:on";
const bytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
let failed = false; // the last check failed with a kept id: it may be gone from the device

/** Off until turned on in Settings: making a passkey asks to save it in the device's passwords (iCloud Keychain, Windows Hello). */
export const passkeyOn = () => globalThis.localStorage?.getItem(ON) === "1";
/** Turning it off forgets our id; the passkey itself stays in the device's passwords until removed there. */
export const setPasskeyOn = (on: boolean) => (on ? globalThis.localStorage.setItem(ON, "1") : (globalThis.localStorage.removeItem(ON), globalThis.localStorage.removeItem(KEY)));

/** Turned on, and a platform authenticator is set up here. */
export const webPasskeyAvailable = async () => passkeyOn() && (await webPasskeySupported());

/** A platform authenticator is set up here (false in the Mac app's web view and older browsers). */
export async function webPasskeySupported() {
  try {
    return !!(globalThis.navigator?.credentials && globalThis.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()));
  } catch {
    return false;
  }
}

/** `kept`: the id we hold. If the device still has it, create refuses (InvalidStateError) and that id stays, so a cancelled check doesn't pile up passkeys. */
async function make(kept?: string) {
  const c = (await navigator.credentials.create({
    publicKey: {
      challenge: bytes(32),
      rp: { name: "Utopia", id: location.hostname },
      user: { id: bytes(16), name: "Utopia", displayName: "Utopia" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
      excludeCredentials: kept ? [{ type: "public-key", id: unb64(kept) }] : [],
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;
  if (!c) return false;
  globalThis.localStorage.setItem(KEY, b64(c.rawId));
  failed = false;
  return true;
}

/**
 * "ok": the person passed the device check. "none": no platform authenticator, use the code.
 * "failed": cancelled or refused, use the code. Never throws.
 */
export async function webPasskey(): Promise<"ok" | "none" | "failed"> {
  if (!(await webPasskeyAvailable())) return "none";
  try {
    const id = globalThis.localStorage.getItem(KEY);
    if (!id) return (await make()) ? "ok" : "failed"; // making it asks for the device check itself
    const got = await navigator.credentials.get({
      publicKey: { challenge: bytes(32), rpId: location.hostname, allowCredentials: [{ type: "public-key", id: unb64(id) }], userVerification: "required", timeout: 60000 },
    });
    failed = !got;
    return got ? "ok" : "failed";
  } catch {
    failed = !!globalThis.localStorage.getItem(KEY);
    return "failed";
  }
}

/** After the code was right: if the passkey went missing from the device, make a new one. */
export async function renewPasskey() {
  if (!failed || !(await webPasskeyAvailable())) return;
  failed = false;
  await make(globalThis.localStorage.getItem(KEY) ?? undefined).catch(() => undefined); // a cancel and a removed passkey look the same; the device tells them apart
}

// --- A synced passkey as your sync key (WebAuthn PRF): opt-in, docs/guide/storage.md ---
const SALT = new TextEncoder().encode("utopia-sync-key-v1");
type Prf = { prf?: { enabled?: boolean; results?: { first?: BufferSource } } };
/** The 32-byte key from a passkey's PRF output: the same on every device the passkey reaches (iCloud Keychain, Google Password Manager). */
export const prfKey = (out: BufferSource) => sha256(new Uint8Array([...(ArrayBuffer.isView(out) ? new Uint8Array(out.buffer, out.byteOffset, out.byteLength) : new Uint8Array(out)), ...SALT]));
const first = (c: Credential | null) => ((c as PublicKeyCredential | null)?.getClientExtensionResults() as Prf | undefined)?.prf?.results?.first;

/**
 * `ids` given: unlock with one of those passkeys. None: make a new one (discoverable, so it syncs and is offered on your
 * other devices). Null where the browser or the passkey has no PRF, or it was cancelled: use the sync code. Never throws.
 */
export async function passkeyPrf(ids?: string[]): Promise<{ id: string; key: Uint8Array } | null> {
  if (!(await webPasskeySupported())) return null;
  const prf = { prf: { eval: { first: SALT } } } as AuthenticationExtensionsClientInputs;
  try {
    const made = ids ? null : ((await navigator.credentials.create({
      publicKey: {
        challenge: bytes(32), rp: { name: "Utopia", id: location.hostname }, user: { id: bytes(16), name: "Utopia sync", displayName: "Utopia sync" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        authenticatorSelection: { residentKey: "required", userVerification: "required" }, extensions: prf, timeout: 60000,
      },
    })) as PublicKeyCredential | null);
    if (!ids && !(made?.getClientExtensionResults() as Prf | undefined)?.prf?.enabled) return null;
    let id = made ? b64(made.rawId) : "", out = first(made);
    if (!out) { // most authenticators give PRF output only when asked to sign in
      const got = (await navigator.credentials.get({
        publicKey: { challenge: bytes(32), rpId: location.hostname, allowCredentials: (id ? [id] : ids!).map((x) => ({ type: "public-key" as const, id: unb64(x) })), userVerification: "required", extensions: prf, timeout: 60000 },
      })) as PublicKeyCredential | null;
      [id, out] = [got ? b64(got.rawId) : "", first(got)];
    }
    return out ? { id, key: prfKey(out) } : null;
  } catch {
    return null;
  }
}
